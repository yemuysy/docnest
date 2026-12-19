//! Local generation shared by ModelHub and DocNest. Keep both standalone
//! distributions buildable offline. See docs/inference.md for the sync check.
use crate::Result;
use std::{
    io::{Read, Write},
    path::Path,
    process::{Child, Command, ExitStatus, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

/// Own exactly the direct child we launched. Reap on every early return.
pub struct Running(Child);
impl Running {
    pub fn spawn(command: &mut Command, error: &'static str) -> Result<Self> {
        command.spawn().map(Self).map_err(|_| error)
    }
    pub fn stdout(&mut self) -> Option<std::process::ChildStdout> {
        self.0.stdout.take()
    }
    pub fn wait(
        &mut self,
        stop: &AtomicBool,
        limit: Duration,
        error: &'static str,
    ) -> Result<ExitStatus> {
        let start = Instant::now();
        loop {
            if stop.load(Ordering::Acquire) {
                return Err("cancelled");
            }
            if let Some(status) = self.0.try_wait().map_err(|_| error)? {
                return Ok(status);
            }
            let left = limit.saturating_sub(start.elapsed());
            if left.is_zero() {
                return Err("timeout");
            }
            thread::sleep(left.min(Duration::from_millis(50)))
        }
    }
}
impl Drop for Running {
    fn drop(&mut self) {
        if !matches!(self.0.try_wait(), Ok(Some(_))) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}

fn answer(output: &str) -> Result<String> {
    let mut s = output.trim().trim_start_matches('>').trim();
    if let Some((_, tail)) = s.rsplit_once("</think>") {
        s = tail
    }
    let s = s.trim().trim_end_matches("[end of text]").trim();
    if s.is_empty() || s.contains("<think>") {
        return Err("generation");
    }
    Ok(s.to_owned())
}

fn drain(
    mut reader: impl Read,
    limit: usize,
    start: Instant,
    strict: bool,
) -> Result<(String, Option<u64>)> {
    let mut bytes = Vec::new();
    let mut first = None;
    let mut buf = [0; 8192];
    let mut overflow = false;
    loop {
        let n = reader.read(&mut buf).map_err(|_| "generation")?;
        if n == 0 {
            break;
        }
        if first.is_none()
            && buf[..n]
                .iter()
                .any(|b| !b.is_ascii_whitespace() && *b != b'>')
        {
            first = Some(start.elapsed().as_millis() as u64);
        }
        let take = n.min(limit - bytes.len());
        overflow |= take < n;
        bytes.extend_from_slice(&buf[..take]);
    }
    if strict && overflow {
        return Err("generation");
    }
    Ok((String::from_utf8_lossy(&bytes).into_owned(), first))
}

#[derive(serde::Serialize)]
pub struct Completion {
    pub answer: String,
    pub first: Option<u64>,
    pub elapsed: u64,
    pub rate: Option<f64>,
}

pub fn generate(
    engine: &Path,
    model: &Path,
    prompt: &str,
    cpu: bool,
    stop: &AtomicBool,
    tokens: u16,
) -> Result<Completion> {
    if stop.load(Ordering::Acquire) {
        return Err("cancelled");
    }
    let mut cmd = Command::new(engine);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.current_dir(engine.parent().ok_or("engine")?)
        .arg("-m")
        .arg(model)
        .args([
            "-c",
            "8192",
            "-n",
            &tokens.to_string(),
            "--no-warmup",
            "-ngl",
            if cpu { "0" } else { "auto" },
            "--offline",
            "--no-display-prompt",
            "--simple-io",
            "--conversation",
            "--single-turn",
            "--jinja",
            "--reasoning",
            "off",
            "--no-escape",
            "--temp",
            "0.2",
        ]);
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("LLAMA_ARG_") {
            cmd.env_remove(key);
        }
    }
    let mut line = prompt.replace(['\r', '\n', '\0'], " ");
    if model
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase()
        .contains("qwen3")
    {
        line.push_str(" /no_think")
    }
    run(&mut cmd, line, stop, Duration::from_secs(180))
}

fn run(cmd: &mut Command, line: String, stop: &AtomicBool, limit: Duration) -> Result<Completion> {
    let start = Instant::now();
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = Running::spawn(cmd, "engine")?;
    let mut writer = child.0.stdin.take().ok_or("engine")?;
    let stdout = child.stdout().ok_or("engine")?;
    let stderr = child.0.stderr.take().ok_or("engine")?;
    thread::scope(move |s| {
        let input = s.spawn(move || writeln!(writer, "{line}"));
        let output = s.spawn(move || drain(stdout, 256 * 1024, start, true));
        let metrics = s.spawn(move || drain(stderr, 2 * 1024 * 1024, start, false));
        let status = child.wait(stop, limit, "generation");
        // Kill/reap before joining pipe readers, including cancellation and timeout.
        drop(child);
        let code = status?;
        if !code.success() || !matches!(input.join(), Ok(Ok(()))) {
            return Err("generation");
        }
        let (text, first) = output.join().map_err(|_| "generation")??;
        let (log, _) = metrics.join().map_err(|_| "generation")??;
        let rate = log
            .lines()
            .rev()
            .filter(|s| s.contains("eval time") && !s.contains("prompt"))
            .find_map(|s| {
                s.split(" tokens per second")
                    .next()?
                    .split_whitespace()
                    .last()?
                    .parse::<f64>()
                    .ok()
            });
        Ok(Completion {
            answer: answer(&text)?,
            first,
            elapsed: start.elapsed().as_millis() as u64,
            rate,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clean_answer() {
        assert_eq!(
            answer("> <think>unused</think> Answer [1] [end of text]").unwrap(),
            "Answer [1]"
        );
        assert!(answer("> <think>").is_err());
    }
    #[test]
    fn output_bounds_and_pipe_drain() {
        let mut src = &b"> answer plus more"[..];
        assert_eq!(drain(&mut src, 6, Instant::now(), true), Err("generation"));
        assert!(src.is_empty());
        assert_eq!(
            drain(&b"abcde"[..], 2, Instant::now(), false).unwrap().0,
            "ab"
        );
    }
    #[test]
    fn helper() {
        if let Some(mode) = std::env::var_os("TEST_QA_GENERATE") {
            if mode == "slow" {
                thread::sleep(Duration::from_secs(12));
            }
            let mut line = String::new();
            std::io::stdin().read_line(&mut line).unwrap();
            println!("fixture {}", line.trim());
            eprintln!("eval time = x 12.3 tokens per second");
        }
    }
    fn mock(mode: &str) -> Command {
        let mut child = Command::new(std::env::current_exe().unwrap());
        child
            .args(["--exact", "inference::tests::helper", "--nocapture"])
            .env("TEST_QA_GENERATE", mode);
        child
    }
    #[test]
    fn finish_and_collect_metrics() {
        let result = run(
            &mut mock("finish"),
            "测试 / Test".into(),
            &AtomicBool::new(false),
            Duration::from_secs(6),
        )
        .unwrap();
        assert!(result.answer.contains("fixture 测试 / Test"));
        assert_eq!(result.rate, Some(12.3));
    }
    #[test]
    fn timeout_and_cancel_release_all_pipes() {
        for cancel in [true, false] {
            let stop = AtomicBool::new(false);
            let start = Instant::now();
            let result = thread::scope(|s| {
                if cancel {
                    s.spawn(|| {
                        thread::sleep(Duration::from_millis(50));
                        stop.store(true, Ordering::Release);
                    });
                }
                run(
                    &mut mock("slow"),
                    "x".repeat(1024 * 1024),
                    &stop,
                    if cancel {
                        Duration::from_secs(5)
                    } else {
                        Duration::from_millis(100)
                    },
                )
            });
            assert_eq!(
                result.err(),
                Some(if cancel { "cancelled" } else { "timeout" })
            );
            assert!(start.elapsed() < Duration::from_secs(4));
        }
    }
}
