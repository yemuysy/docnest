use super::*;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
#[derive(serde::Serialize, serde::Deserialize)]
pub struct Cache<T = Doc> {
    root: PathBuf,
    media: bool,
    docs: HashMap<String, T>,
}
impl<T> Default for Cache<T> {
    fn default() -> Self {
        Self {
            root: PathBuf::new(),
            media: false,
            docs: HashMap::new(),
        }
    }
}
fn fingerprint(root: &Path, path: &Path, stop: &AtomicBool) -> Option<String> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > 32 * 1024 * 1024 || !clean_path(path) {
        return None;
    }
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "markdown"
            | "csv"
            | "tsv"
            | "rst"
            | "log"
            | "docx"
            | "png"
            | "bmp"
            | "jpg"
            | "jpeg"
            | "tif"
            | "tiff"
            | "pdf"
    ) {
        return None;
    }
    let mut hash = Sha256::new();
    hash.update(path.strip_prefix(root).ok()?.to_str()?.as_bytes());
    hash.update([0]);
    let mut file = fs::File::open(path).ok()?.take(32 * 1024 * 1024 + 1);
    let mut buf = [0; 32768];
    let mut total = 0;
    loop {
        if stop.load(Ordering::Acquire) {
            return None;
        }
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        total += n
    }
    if total as u64 != meta.len() {
        return None;
    }
    Some(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
pub fn location() -> Result<PathBuf> {
    Ok(dirs::data_local_dir()
        .ok_or("config")?
        .join("DocNest/index-v1.json"))
}
pub fn purge(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        _ => Err("cacheError"),
    }
}
impl Cache {
    pub fn read(path: &Path, root: &Path, media: bool) -> Self {
        let old = fs::symlink_metadata(path)
            .ok()
            .filter(|m| m.is_file() && m.len() < 96 * 1024 * 1024 && !linked(m))
            .and_then(|_| fs::File::open(path).ok())
            .and_then(|f| serde_json::from_reader::<_, Self>(std::io::BufReader::new(f)).ok());
        old.filter(|c| c.root == root && c.media == media)
            .unwrap_or_else(|| Self {
                root: root.into(),
                media,
                docs: HashMap::new(),
            })
    }
}
impl<T: serde::Serialize> Cache<T> {
    pub fn save(&self, p: &Path) -> Result<()> {
        self.save_until(p, &AtomicBool::new(false))
    }
    fn save_until(&self, p: &Path, stop: &AtomicBool) -> Result<()> {
        if stop.load(Ordering::Acquire) {
            return Err("cancelled");
        }
        let d = p.parent().ok_or("config")?;
        fs::create_dir_all(d).map_err(|_| "cacheError")?;
        let mut f = tempfile::NamedTempFile::new_in(d).map_err(|_| "cacheError")?;
        {
            use std::io::Write;
            let mut writer = std::io::BufWriter::new(CheckedWriter {
                target: &mut f,
                stop,
            });
            // Keep the old snapshot until all borrowed documents have serialized.
            // Check cancellation between records without flushing each passage.
            serde_json::to_writer(&mut writer, self).map_err(|_| {
                if stop.load(Ordering::Acquire) {
                    "cancelled"
                } else {
                    "cacheError"
                }
            })?;
            writer.flush().map_err(|_| {
                if stop.load(Ordering::Acquire) {
                    "cancelled"
                } else {
                    "cacheError"
                }
            })?;
            if stop.load(Ordering::Acquire) {
                return Err("cancelled");
            }
        }
        f.persist(p).map_err(|_| "cacheError")?;
        Ok(())
    }
}
struct CheckedWriter<'a, W> {
    target: W,
    stop: &'a AtomicBool,
}
impl<W: std::io::Write> std::io::Write for CheckedWriter<'_, W> {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if self.stop.load(Ordering::Acquire) {
            return Err(std::io::Error::other("cancelled"));
        }
        self.target.write(bytes)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.target.flush()
    }
}
pub fn scan_cached(
    input: &Path,
    recursive: bool,
    media: bool,
    stop: &AtomicBool,
    progress: impl Fn(usize, usize),
    cache: Option<&Path>,
) -> Result<Library> {
    let dir = root(input)?;
    let mut prior = cache
        .map(|p| Cache::read(p, &dir, media))
        .unwrap_or_default();
    let mut next = Cache {
        root: dir.clone(),
        media,
        docs: HashMap::new(),
    };
    let mut keys = HashMap::new();
    let lib = scan_inner(&dir, recursive, stop, progress, |p| {
        let key = cache.and_then(|_| fingerprint(&dir, p, stop));
        if stop.load(Ordering::Acquire) {
            return None;
        }
        let cached = key
            .as_ref()
            .and_then(|key| prior.docs.remove(key))
            .filter(|doc| {
                !doc.passages.is_empty()
                    && matches!(doc.kind.as_str(), "word" | "text" | "pdf" | "image")
                    && doc
                        .passages
                        .iter()
                        .enumerate()
                        .all(|(i, v)| v.number == i + 1)
            });
        let doc = cached.or_else(|| extract(p, media, stop))?;
        if let Some(k) = key {
            keys.insert(p.to_owned(), k);
        }
        Some(doc)
    })?;
    drop(prior);
    if let Some(path) = cache {
        for doc in &lib.docs {
            if let Some(key) = keys.remove(&dir.join(&doc.name)) {
                next.docs.insert(key, doc);
            }
        }
        next.save_until(path, stop)?;
    }
    Ok(lib)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_scope_and_revocation() {
        let tmp = tempfile::tempdir().unwrap();
        // macOS may expose the temporary directory through a symlink.
        // Resolve the fixture only. User-selected links must still be rejected.
        let base = dunce::canonicalize(tmp.path()).unwrap();
        let dir = base.join("library");
        let path = base.join("cache.json");
        fs::create_dir_all(&dir).unwrap();
        #[cfg(unix)]
        {
            let alias = base.join("linked-library");
            std::os::unix::fs::symlink(&dir, &alias).unwrap();
            assert_eq!(root(&alias), Err("unsafeDir"));
        }
        let file = dir.join("笔记.md");
        fs::write(&file, "original").unwrap();
        let load = || {
            scan_cached(
                &dir,
                false,
                false,
                &AtomicBool::new(false),
                |_, _| {},
                Some(&path),
            )
            .unwrap()
        };
        assert_eq!(load().docs.len(), 1);
        assert_eq!(load().docs[0].passages[0].text, "original");
        let intact = fs::read(&path).unwrap();
        fs::write(&file, "modified").unwrap();
        let stop = AtomicBool::new(false);
        let result = scan_cached(
            &dir,
            false,
            false,
            &stop,
            |_, _| stop.store(true, Ordering::Release),
            Some(&path),
        );
        assert!(matches!(result, Err("cancelled")));
        assert_eq!(fs::read(&path).unwrap(), intact);
        assert_eq!(load().docs[0].passages[0].text, "modified");
        fs::remove_file(file).unwrap();
        assert!(load().docs.is_empty());
        assert!(!fs::read_to_string(&path).unwrap().contains("modified"));
        purge(&path).unwrap();
        assert!(!path.exists());
    }
}
