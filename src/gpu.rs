//! Coalesce inventory refreshes, including negative results. Never block the model list.
use crate::{inference::Running, Result};
use std::{
    io::Read,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Probe(Mutex<Option<(Instant, Result<String>)>>);
impl Probe {
    pub fn read(&self, stop: &AtomicBool) -> Result<String> {
        self.recent(stop, Duration::from_secs(10), || {
            let mut cmd = Command::new("nvidia-smi");
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            cmd.args([
                "--query-gpu=name,memory.total,memory.free",
                "--format=csv,noheader,nounits",
            ]);
            collect(&mut cmd, stop, Duration::from_secs(2))
        })
    }
    fn recent(
        &self,
        stop: &AtomicBool,
        ttl: Duration,
        read: impl FnOnce() -> Result<String>,
    ) -> Result<String> {
        let mut cache = self.0.lock().map_err(|_| "noGPU")?;
        if stop.load(Ordering::Acquire) {
            return Err("cancelled");
        }
        if let Some((sample, value)) = &*cache {
            if sample.elapsed() < ttl {
                return value.clone();
            }
        }
        let value = read();
        if value != Err("cancelled") {
            *cache = Some((Instant::now(), value.clone()));
        }
        value
    }
}
fn collect(cmd: &mut Command, stop: &AtomicBool, limit: Duration) -> Result<String> {
    let mut child = Running::spawn(
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null()),
        "noGPU",
    )?;
    let reader = child.stdout().ok_or("noGPU")?;
    std::thread::scope(move |s| {
        let bytes = s.spawn(move || {
            let mut data = String::new();
            reader
                .take(16385)
                .read_to_string(&mut data)
                .map_err(|_| "noGPU")?;
            Ok::<_, &'static str>(data)
        });
        let status = child.wait(stop, limit, "noGPU");
        drop(child);
        if !status?.success() {
            return Err("noGPU");
        }
        let data = bytes.join().map_err(|_| "noGPU")??;
        if data.len() > 16384 || data.trim().is_empty() {
            return Err("noGPU");
        }
        Ok(data.trim().to_owned())
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    #[test]
    fn simultaneous_refresh_uses_one_probe() {
        let probe = Probe::default();
        let count = AtomicUsize::new(0);
        let stop = AtomicBool::new(false);
        std::thread::scope(|scope| {
            for _ in 0..20 {
                scope.spawn(|| {
                    let value = probe.recent(&stop, Duration::from_secs(10), || {
                        count.fetch_add(1, Ordering::AcqRel);
                        Ok("synthetic GPU, 100, 50".into())
                    });
                    assert_eq!(value.as_deref(), Ok("synthetic GPU, 100, 50"));
                });
            }
        });
        assert_eq!(count.load(Ordering::Relaxed), 1);
        assert_eq!(
            probe.recent(&stop, Duration::ZERO, || Err("noGPU")),
            Err("noGPU")
        );
        assert_eq!(
            probe.recent(&stop, Duration::from_secs(10), || panic!()),
            Err("noGPU")
        );
        stop.store(true, Ordering::Release);
        assert_eq!(
            probe.recent(&stop, Duration::from_secs(10), || panic!()),
            Err("cancelled")
        );
    }
    #[test]
    fn unavailable_and_slow_gpu() {
        let stop = AtomicBool::new(false);
        assert_eq!(
            collect(
                &mut Command::new("absent-docnest-gpu-test-utility"),
                &stop,
                Duration::from_secs(2)
            ),
            Err("noGPU")
        );
        let mut child = Command::new(std::env::current_exe().unwrap());
        child
            .args(["--exact", "inference::tests::helper", "--nocapture"])
            .env("TEST_QA_GENERATE", "slow");
        assert_eq!(
            collect(&mut child, &stop, Duration::from_millis(80)),
            Err("timeout")
        );
    }
}
