use crate::Result;
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};
#[derive(serde::Serialize)]
pub struct Info {
    pub path: PathBuf,
    pub engine: PathBuf,
    pub ready: bool,
    pub custom: bool,
}
fn config() -> Result<PathBuf> {
    Ok(dirs::data_local_dir()
        .ok_or("config")?
        .join("DocNest")
        .join("model.json"))
}
fn valid(path: &Path) -> bool {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("gguf"))
        || !crate::clean_path(path)
        || !path.is_file()
    {
        return false;
    }
    #[cfg(windows)]
    if path.to_string_lossy().starts_with(r"\\") {
        return false;
    }
    let mut magic = [0u8; 4];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut magic))
        .is_ok()
        && magic == *b"GGUF"
}
pub fn save(path: Option<PathBuf>) -> Result<()> {
    save_to(&config()?, path)
}
fn save_to(cfg: &Path, path: Option<PathBuf>) -> Result<()> {
    if path.as_ref().is_some_and(|p| !valid(p)) {
        return Err("badModel");
    }
    let dir = cfg.parent().ok_or("config")?;
    fs::create_dir_all(dir).map_err(|_| "config")?;
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "config")?;
    serde_json::to_writer(&mut temp, &path).map_err(|_| "config")?;
    temp.persist(cfg).map_err(|_| "config")?;
    Ok(())
}
pub fn settings() -> Result<Info> {
    let dir = std::env::current_exe()
        .map_err(|_| "config")?
        .parent()
        .ok_or("config")?
        .to_owned();
    Ok(settings_at(&dir, &config()?))
}
fn settings_at(dir: &Path, cfg: &Path) -> Info {
    let engine = dir.join("runtime").join(if cfg!(windows) {
        "llama-completion.exe"
    } else {
        "llama-completion"
    });
    let saved: Option<PathBuf> = fs::read(cfg)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok());
    let custom = saved.is_some();
    let path = saved.unwrap_or_else(|| dir.join("models").join("Qwen3-4B-Q4_K_M.gguf"));
    Info {
        ready: engine.is_file() && valid(&path),
        path,
        engine,
        custom,
    }
}
pub fn generate(
    engine: &Path,
    model: &Path,
    prompt: &str,
    cpu: bool,
    stop: &AtomicBool,
) -> Result<String> {
    if !engine.is_file() {
        return Err("engine");
    }
    if !valid(model) {
        return Err("badModel");
    }
    Ok(crate::inference::generate(engine, model, prompt, cpu, stop, 480)?.answer)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remember_and_restore_model() {
        let temp = tempfile::tempdir().unwrap();
        let dir = dunce::canonicalize(temp.path()).unwrap();
        let cfg = dir.join("preferences/model.json");
        let model = dir.join("替代模型.gguf");
        fs::write(&model, b"GGUFfixture").unwrap();
        let default = settings_at(&dir, &cfg);
        assert!(!default.custom);
        save_to(&cfg, Some(model.clone())).unwrap();
        assert_eq!(settings_at(&dir, &cfg).path, model);
        assert!(save_to(&cfg, Some(dir.join("missing.gguf"))).is_err());
        assert_eq!(settings_at(&dir, &cfg).path, model);
        save_to(&cfg, None).unwrap();
        assert_eq!(settings_at(&dir, &cfg).path, default.path);
    }
    #[test]
    fn invalid_weights() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("model.gguf");
        fs::write(&p, b"test").unwrap();
        assert!(!valid(&p))
    }
}
