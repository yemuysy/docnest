use crate::Result;
use std::{
    fs,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};
pub(crate) const NAME: &str = "Qwen3-4B-Q4_K_M.gguf";
pub(crate) const LIMIT: u64 = 4 * 1024 * 1024;

// Walk ancestors before the file. Refuse links, junctions and offline placeholders.
pub(crate) fn present(path: &Path, err: &'static str) -> Result<bool> {
    if !path.is_absolute() {
        return Err(err);
    }
    for p in path.ancestors().collect::<Vec<_>>().into_iter().rev() {
        match p.symlink_metadata() {
            Ok(m) if crate::linked(&m) => return Err(err),
            Ok(_) => (),
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
            Err(_) => return Err(err),
        }
    }
    Ok(true)
}
pub(crate) fn ensure_dir(path: &Path) -> Result<()> {
    if !present(path, "config")? {
        fs::create_dir_all(path).map_err(|_| "config")?
    }
    if !present(path, "config")? || !path.is_dir() {
        return Err("config");
    }
    Ok(())
}
pub(crate) fn read_json<T: serde::de::DeserializeOwned>(
    file: &Path,
    err: &'static str,
) -> Result<Option<T>> {
    if !present(file, err)? {
        return Ok(None);
    }
    if !file.is_file() {
        return Err(err);
    }
    let mut data = Vec::new();
    fs::File::open(file)
        .map_err(|_| err)?
        .take(LIMIT + 1)
        .read_to_end(&mut data)
        .map_err(|_| err)?;
    if data.len() as u64 > LIMIT {
        return Err(err);
    }
    serde_json::from_slice(&data).map(Some).map_err(|_| err)
}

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
/// Don't probe relative paths, UNC shares, alternate streams or symlinks
/// from imported model settings.
pub(crate) fn local_model_path(path: &Path) -> bool {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("gguf"))
        || path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        if !matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
            || path
                .components()
                .any(|c| matches!(c,Component::Normal(s) if s.to_string_lossy().contains(':')))
        {
            return false;
        }
    }
    true
}
pub(crate) fn valid(path: &Path) -> bool {
    if !local_model_path(path) || present(path, "badModel") != Ok(true) || !path.is_file() {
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
pub(crate) fn save_to(cfg: &Path, path: Option<PathBuf>) -> Result<()> {
    if path.as_ref().is_some_and(|p| !valid(p)) {
        return Err("badModel");
    }
    let dir = cfg.parent().ok_or("config")?;
    ensure_dir(dir)?;
    present(cfg, "config")?;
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
    settings_at(&dir, &config()?)
}
pub(crate) fn settings_at(dir: &Path, cfg: &Path) -> Result<Info> {
    let engine = dir.join("runtime").join(if cfg!(windows) {
        "llama-completion.exe"
    } else {
        "llama-completion"
    });
    let saved: Option<PathBuf> = read_json(cfg, "config")?.flatten();
    if saved.as_ref().is_some_and(|p| !local_model_path(p)) {
        return Err("badModel");
    }
    let custom = saved.is_some();
    let path = saved.unwrap_or_else(|| dir.join("models").join(NAME));
    Ok(Info {
        ready: engine.is_file() && valid(&path),
        path,
        engine,
        custom,
    })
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
        let default = settings_at(&dir, &cfg).unwrap();
        assert!(!default.custom);
        save_to(&cfg, Some(model.clone())).unwrap();
        assert_eq!(settings_at(&dir, &cfg).unwrap().path, model);
        assert!(save_to(&cfg, Some(dir.join("missing.gguf"))).is_err());
        assert_eq!(settings_at(&dir, &cfg).unwrap().path, model);
        save_to(&cfg, None).unwrap();
        assert_eq!(settings_at(&dir, &cfg).unwrap().path, default.path);
    }
    #[test]
    fn invalid_weights() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("model.gguf");
        fs::write(&p, b"test").unwrap();
        assert!(!valid(&p))
    }
}
