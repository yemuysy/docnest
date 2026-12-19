//! Local GGUF inventory. This is initialized only by the Models page.
//! Q&A keeps its own model.json. The catalog owns only the test selection.
use crate::{
    inference,
    model::{self, ensure_dir, present, read_json},
    Result,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use crate::model::NAME;
const DIGEST: &str = "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5";
const URL: &str = "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";
const BYTES: u64 = 2_497_280_256;
const MAX_ITEMS: usize = 4096;
const LEGACY: &str = "legacyCatalog";
const BROKEN: &str = "catalogError";

fn check(stop: &AtomicBool) -> Result<()> {
    if stop.load(Ordering::Acquire) {
        Err("cancelled")
    } else {
        Ok(())
    }
}

fn command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c
}

fn digest(path: &Path, stop: &AtomicBool) -> Result<String> {
    use sha2::{Digest, Sha256};
    check(stop)?;
    let mut file = fs::File::open(path).map_err(|_| "badModel")?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 1024 * 1024];
    loop {
        check(stop)?;
        let n = file.read(&mut buf).map_err(|_| "badModel")?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    check(stop)?;
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn download(folder: &Path, stop: &AtomicBool) -> Result<PathBuf> {
    check(stop)?;
    let dir = folder.join("models");
    ensure_dir(&dir)?;
    let dest = dir.join(NAME);
    match dest.symlink_metadata() {
        Ok(m) => {
            // A previous verified download may have been removed from the list.
            if crate::linked(&m)
                || !m.is_file()
                || m.len() > BYTES
                || digest(&dest, stop)? != DIGEST
            {
                return Err("mismatch");
            }
        }
        Err(e) if e.kind() == ErrorKind::NotFound => {
            let tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "config")?;
            let mut child = inference::Running::spawn(
                command("curl")
                    .args([
                        "-q",
                        "--proto",
                        "=https",
                        "--proto-redir",
                        "=https",
                        "--max-time",
                        "1800",
                        "--max-filesize",
                        &BYTES.to_string(),
                        "-fsSL",
                        "-o",
                    ])
                    .arg(tmp.path())
                    .arg(URL)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null()),
                "network",
            )?;
            if !child
                .wait(stop, Duration::from_secs(1800), "network")?
                .success()
            {
                return Err("network");
            }
            if tmp.as_file().metadata().map_err(|_| "config")?.len() > BYTES
                || digest(tmp.path(), stop)? != DIGEST
            {
                return Err("mismatch");
            }
            check(stop)?;
            tmp.persist_noclobber(&dest).map_err(|_| "config")?;
        }
        Err(_) => return Err("config"),
    }
    Ok(dest)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Catalog {
    version: u32,
    items: Vec<PathBuf>,
    trial: Option<PathBuf>,
}
// Windows may spell the executable directory differently from the saved path.
// Case folding finds candidates only. Distinct files in case-sensitive directories
// must remain distinct, and untrusted or unavailable paths are never dereferenced.
#[cfg(windows)]
fn candidate_key(path: &Path) -> String {
    path.to_string_lossy().replace('/', "\\").to_lowercase()
}
fn same_model(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    #[cfg(windows)]
    {
        candidate_key(a) == candidate_key(b)
            && model::local_model_path(a)
            && model::local_model_path(b)
            && present(a, "badModel") == Ok(true)
            && present(b, "badModel") == Ok(true)
            && same_file::is_same_file(a, b).unwrap_or(false)
    }
    #[cfg(not(windows))]
    false
}
fn dedup(items: &mut Vec<PathBuf>) {
    let mut exact = HashSet::new();
    items.retain(|p| exact.insert(p.clone()));
    #[cfg(windows)]
    {
        let mut groups = std::collections::HashMap::<String, Vec<PathBuf>>::new();
        items.retain(|p| {
            let paths = groups.entry(candidate_key(p)).or_default();
            if paths.iter().any(|other| same_model(other, p)) {
                return false;
            }
            paths.push(p.clone());
            true
        });
    }
}
fn append(items: &mut Vec<PathBuf>, path: &Path) {
    if !items.iter().any(|p| same_model(p, path)) {
        items.push(path.to_owned())
    }
}

impl Catalog {
    fn validate(&self, err: &'static str) -> Result<()> {
        if self.version != 1
            || self.items.len() > MAX_ITEMS
            || self
                .items
                .iter()
                .chain(self.trial.iter())
                .any(|p| !model::local_model_path(p))
        {
            return Err(err);
        }
        Ok(())
    }
    fn read(file: &Path) -> Result<Option<Self>> {
        let data = read_json::<Self>(file, BROKEN)?;
        if let Some(c) = &data {
            c.validate(BROKEN)?
        }
        Ok(data)
    }
    fn load(root: &Path, stop: &AtomicBool) -> Result<Self> {
        check(stop)?;
        let dir = root.join("DocNest");
        let file = dir.join("catalog.json");
        if let Some(data) = Self::read(&file)? {
            return Ok(data);
        }
        let old = root.join("ModelHub");
        let mut data = Self {
            version: 1,
            items: read_json(&old.join("settings.json"), LEGACY)?.unwrap_or_default(),
            trial: read_json(&old.join("model.json"), LEGACY)?.flatten(),
        };
        data.validate(LEGACY)?;
        dedup(&mut data.items);
        if let Some(p) = &data.trial {
            append(&mut data.items, p)
        }
        let legacy_download = old.join("models").join(NAME);
        if present(&legacy_download, LEGACY)? && model::valid(&legacy_download) {
            append(&mut data.items, &legacy_download);
        }
        // The new file is the migration marker. Never rewrite either source file.
        ensure_dir(&dir)?;
        let staged = data.stage(&dir)?;
        check(stop)?;
        match staged.persist_noclobber(&file) {
            Ok(_) => Ok(data),
            Err(e) if e.error.kind() == ErrorKind::AlreadyExists => {
                Self::read(&file)?.ok_or("config")
            }
            Err(_) => Err("config"),
        }
    }
    fn stage(&self, dir: &Path) -> Result<tempfile::NamedTempFile> {
        self.validate("config")?;
        let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "config")?;
        serde_json::to_writer(&mut temp, self).map_err(|_| "config")?;
        if temp.as_file().metadata().map_err(|_| "config")?.len() > model::LIMIT {
            return Err("config");
        }
        temp.as_file().sync_all().map_err(|_| "config")?;
        Ok(temp)
    }
    fn save(&self, dir: &Path, previous: &Self, stop: &AtomicBool) -> Result<()> {
        check(stop)?;
        ensure_dir(dir)?;
        let file = dir.join("catalog.json");
        let temp = self.stage(dir)?;
        if Self::read(&file)?.as_ref() != Some(previous) {
            return Err("missing");
        }
        check(stop)?;
        temp.persist(file).map_err(|_| "config")?;
        Ok(())
    }
}

struct Inventory<'a> {
    dir: PathBuf,
    catalog: Catalog,
    qa: &'a model::Info,
    bundled: PathBuf,
    entries: Vec<PathBuf>,
}
impl<'a> Inventory<'a> {
    fn new(root: &Path, qa: &'a model::Info, stop: &AtomicBool) -> Result<Self> {
        let catalog = Catalog::load(root, stop)?;
        Self::with_catalog(root.join("DocNest"), qa, catalog)
    }
    fn with_catalog(dir: PathBuf, qa: &'a model::Info, catalog: Catalog) -> Result<Self> {
        let base = qa.engine.parent().and_then(Path::parent).ok_or("config")?;
        let bundled = base.join("models").join(NAME);
        let mut entries = catalog.items.clone();
        dedup(&mut entries);
        if model::valid(&bundled) {
            append(&mut entries, &bundled)
        }
        if let Some(trial) = &catalog.trial {
            append(&mut entries, trial)
        }
        if qa.custom || model::valid(&qa.path) {
            append(&mut entries, &qa.path)
        }
        Ok(Self {
            dir,
            catalog,
            qa,
            bundled,
            entries,
        })
    }
    fn selected(&self) -> &Path {
        self.catalog.trial.as_deref().unwrap_or(&self.bundled)
    }
    fn pinned(&self, path: &Path) -> bool {
        same_model(path, self.selected())
            || same_model(path, &self.qa.path)
            || (same_model(path, &self.bundled) && model::valid(path))
    }
    fn list(&self, stop: &AtomicBool) -> Result<Value> {
        let mut rows = Vec::with_capacity(self.entries.len());
        for (id, p) in self.entries.iter().enumerate() {
            check(stop)?;
            let usable = model::valid(p);
            let size = if usable {
                fs::metadata(p).map(|m| m.len()).unwrap_or(0)
            } else {
                0
            };
            rows.push(json!({
                "id":id,"name":p.file_name().unwrap_or_default().to_string_lossy(),
                "path":p,"current":same_model(p,self.selected()),"qa":same_model(p,&self.qa.path),
                "preset":self.pinned(p),"size":size,"valid":usable
            }));
        }
        Ok(
            json!({"ready":self.qa.engine.is_file(),"custom":self.catalog.trial.is_some(),
            "qaCustom":self.qa.custom,"items":rows}),
        )
    }
    fn entry(&self, data: &Value) -> Result<&Path> {
        let id = data["id"]
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .ok_or("missing")?;
        let p = self.entries.get(id).ok_or("missing")?;
        if data["path"].as_str().ok_or("missing")? != p.to_str().ok_or("missing")? {
            return Err("missing");
        }
        Ok(p)
    }
    fn apply(
        mut self,
        op: &str,
        data: &Value,
        stop: &AtomicBool,
        pick: impl FnOnce() -> Option<PathBuf>,
        save_qa: impl FnOnce(Option<PathBuf>) -> Result<()>,
    ) -> Result<Value> {
        check(stop)?;
        let previous = self.catalog.clone();
        match op {
            "list" => return self.list(stop),
            "add" => {
                let Some(p) = pick() else {
                    return Ok(Value::Null);
                };
                check(stop)?;
                if !model::valid(&p) {
                    return Err("badModel");
                }
                let path = dunce::canonicalize(p).map_err(|_| "badModel")?;
                if !model::valid(&path) {
                    return Err("badModel");
                }
                append(&mut self.catalog.items, &path);
            }
            "download" => {
                for p in &self.entries {
                    check(stop)?;
                    if p.file_name().is_some_and(|s| s == NAME) && model::valid(p) {
                        return Err("exists");
                    }
                }
                let dest = download(&self.dir, stop)?;
                append(&mut self.catalog.items, &dest);
            }
            "resetDocNest" => {
                save_qa(None)?;
                return Ok(Value::Null);
            }
            "resetLocal" => self.catalog.trial = None,
            _ => {
                let p = self.entry(data)?.to_owned();
                if op == "forget" {
                    if self.pinned(&p) {
                        return Err("preset");
                    }
                    self.catalog.items.retain(|v| !same_model(v, &p));
                } else {
                    if !model::valid(&p) {
                        return Err("badModel");
                    }
                    check(stop)?;
                    match op {
                        "verify" => {
                            let sha = digest(&p, stop)?;
                            if p.file_name().is_some_and(|s| s == NAME) && sha != DIGEST {
                                return Err("mismatch");
                            }
                            return Ok(json!({"known":sha==DIGEST,"sha":sha}));
                        }
                        "test" => {
                            let prompt = data["prompt"]
                                .as_str()
                                .filter(|s| !s.trim().is_empty() && s.chars().count() <= 2000)
                                .ok_or("promptError")?;
                            if !self.qa.engine.is_file() {
                                return Err("engine");
                            }
                            let out = inference::generate(
                                &self.qa.engine,
                                &p,
                                prompt,
                                data["cpu"].as_bool().unwrap_or(false),
                                stop,
                                128,
                            )?;
                            return serde_json::to_value(out).map_err(|_| "generation");
                        }
                        "exportDocNest" => {
                            save_qa(Some(p))?;
                            return Ok(Value::Null);
                        }
                        "setLocal" => {
                            append(&mut self.catalog.items, &p);
                            self.catalog.trial = Some(p);
                        }
                        "open" => {
                            #[cfg(windows)]
                            let tool = "explorer.exe";
                            #[cfg(target_os = "macos")]
                            let tool = "open";
                            #[cfg(not(any(windows, target_os = "macos")))]
                            let tool = "xdg-open";
                            let mut child = command(tool)
                                .arg(p.parent().ok_or("missing")?)
                                .spawn()
                                .map_err(|_| "openError")?;
                            std::thread::spawn(move || {
                                let _ = child.wait();
                            });
                            return Ok(Value::Null);
                        }
                        _ => return Err("failed"),
                    }
                }
            }
        }
        self.catalog.save(&self.dir, &previous, stop)?;
        if matches!(op, "setLocal" | "resetLocal") {
            return Ok(Value::Null);
        }
        Self::with_catalog(self.dir, self.qa, self.catalog)?.list(stop)
    }
}

pub fn dispatch(
    op: &str,
    data: &Value,
    stop: &AtomicBool,
    pick: impl FnOnce() -> Option<PathBuf>,
) -> Result<Value> {
    let root = dirs::data_local_dir().ok_or("config")?;
    let qa = model::settings()?;
    Inventory::new(&root, &qa, stop)?.apply(op, data, stop, pick, model::save)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        _tmp: tempfile::TempDir,
        root: PathBuf,
        stop: AtomicBool,
    }
    impl Fixture {
        fn new() -> Self {
            let tmp = tempfile::tempdir().unwrap();
            Self {
                root: dunce::canonicalize(tmp.path()).unwrap(),
                _tmp: tmp,
                stop: AtomicBool::new(false),
            }
        }
        fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
            let path = self.root.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, bytes).unwrap();
            path
        }
        fn catalog(&self) -> PathBuf {
            self.root.join("DocNest/catalog.json")
        }
        fn qa(&self) -> PathBuf {
            self.root.join("DocNest/model.json")
        }
        fn act(&self, op: &str, data: &Value, pick: Option<PathBuf>) -> Result<Value> {
            let info = model::settings_at(&self.root.join("app"), &self.qa())?;
            Inventory::new(&self.root, &info, &self.stop)?.apply(
                op,
                data,
                &self.stop,
                || pick,
                |path| model::save_to(&self.qa(), path),
            )
        }
        fn list(&self) -> Value {
            self.act("list", &Value::Null, None).unwrap()
        }
    }

    #[test]
    fn migration_is_lazy_preserves_old_data_and_defaults() {
        let f = Fixture::new();
        let qa = f.file("问答模型.gguf", b"GGUFqa");
        let trial = f.file("试跑.gguf", b"GGUFtest");
        let old = f.file(
            "ModelHub/settings.json",
            json!([trial, trial]).to_string().as_bytes(),
        );
        let sel = f.file("ModelHub/model.json", json!(trial).to_string().as_bytes());
        let prior = f.file(&format!("ModelHub/models/{NAME}"), b"GGUF");
        model::save_to(&f.qa(), Some(qa.clone())).unwrap();
        let original = fs::read(f.qa()).unwrap();
        assert!(!f.catalog().exists());
        let rows = f.list();
        assert_eq!(rows["items"].as_array().unwrap().len(), 3);
        assert_eq!(rows["custom"], true);
        assert_eq!(rows["qaCustom"], true);
        assert_eq!(rows["items"][0]["path"], json!(trial));
        assert_eq!(rows["items"][0]["current"], true);
        assert_eq!(rows["items"][0]["qa"], false);
        assert_eq!(Path::new(rows["items"][1]["path"].as_str().unwrap()), prior);
        assert_eq!(rows["items"][2]["qa"], true);
        assert_eq!(
            fs::read(&old).unwrap(),
            json!([trial, trial]).to_string().as_bytes()
        );
        assert_eq!(fs::read(sel).unwrap(), json!(trial).to_string().as_bytes());
        let migrated = fs::read(f.catalog()).unwrap();
        fs::write(old, b"bad").unwrap();
        assert_eq!(rows, f.list());
        assert_eq!(fs::read(f.catalog()).unwrap(), migrated);
        f.act("resetLocal", &Value::Null, None).unwrap();
        assert_eq!(fs::read(f.qa()).unwrap(), original);
        assert_eq!(f.list()["custom"], false);
        f.act("setLocal", &rows["items"][0], None).unwrap();
        assert_eq!(fs::read(f.qa()).unwrap(), original);
        let saved = fs::read(f.catalog()).unwrap();
        f.act("exportDocNest", &rows["items"][0], None).unwrap();
        assert_eq!(f.list()["items"][0]["qa"], true);
        f.act("resetDocNest", &Value::Null, None).unwrap();
        assert_eq!(f.list()["qaCustom"], false);
        assert_eq!(fs::read(f.catalog()).unwrap(), saved);
        assert!(qa.is_file());
    }

    #[cfg(windows)]
    #[test]
    fn matching_case_alias_is_one_pinned_row_even_with_an_existing_catalog() {
        let f = Fixture::new();
        let path = f.file(&format!("app/models/{NAME}"), b"GGUFdemo");
        let alias = f.root.join("APP").join("Models").join(NAME);
        if !alias.exists() {
            // Case-sensitive volumes have no alias at this spelling.
            assert!(!same_model(&path, &alias));
            return;
        }
        let old = f.file(
            "ModelHub/settings.json",
            json!([alias, path]).to_string().as_bytes(),
        );
        let result = f.list();
        assert_eq!(result["items"].as_array().unwrap().len(), 1);
        let row = &result["items"][0];
        assert_eq!(row["current"], true);
        assert_eq!(row["qa"], true);
        assert_eq!(row["preset"], true);
        assert_eq!(f.act("forget", row, None), Err("preset"));
        assert_eq!(Catalog::read(&f.catalog()).unwrap().unwrap().items.len(), 1);
        let data = json!({"version":1,"items":[alias,path],"trial":alias});
        fs::write(f.catalog(), data.to_string()).unwrap();
        assert_eq!(f.list()["items"].as_array().unwrap().len(), 1);
        assert_eq!(fs::read_to_string(f.catalog()).unwrap(), data.to_string());
        assert!(path.is_file() && old.exists());
    }

    #[test]
    fn distinct_models_and_unavailable_paths_survive_deduplication() {
        let f = Fixture::new();
        let a = f.file("one/model.gguf", b"GGUFa");
        let b = f.file("two/model.gguf", b"GGUFb");
        let mut v = vec![
            a.clone(),
            a,
            b,
            f.root.join("MISSING.gguf"),
            f.root.join("missing.gguf"),
        ];
        dedup(&mut v);
        assert_eq!(v.len(), 4);
    }

    #[test]
    fn malformed_sources_are_preserved_and_retryable() {
        let f = Fixture::new();
        for bad in [b"bad".as_slice(), br#"["../bad.gguf"]"#, br#"["bad.txt"]"#] {
            let path = f.file("ModelHub/settings.json", bad);
            assert_eq!(Catalog::load(&f.root, &f.stop), Err(LEGACY));
            assert_eq!(fs::read(path).unwrap(), bad);
            assert!(!f.catalog().exists());
        }
        f.file("ModelHub/settings.json", b"[]");
        f.file("ModelHub/model.json", b"{}");
        assert_eq!(Catalog::load(&f.root, &f.stop), Err(LEGACY));
        assert!(!f.catalog().exists());
        f.file("ModelHub/model.json", b"null");
        assert!(f.list()["items"].as_array().unwrap().is_empty());
        for bad in [b"broken".as_slice(), br#"{"version":2,"items":[]}"#] {
            fs::write(f.catalog(), bad).unwrap();
            assert_eq!(f.act("resetLocal", &Value::Null, None), Err(BROKEN));
            assert_eq!(fs::read(f.catalog()).unwrap(), bad);
        }
        fs::write(f.qa(), b"{").unwrap();
        assert_eq!(f.act("list", &Value::Null, None), Err("config"));
        assert_eq!(fs::read(f.qa()).unwrap(), b"{");
    }

    #[test]
    fn stale_rows_rejected_and_forget_never_deletes_weights() {
        let f = Fixture::new();
        f.file(&format!("app/models/{NAME}"), b"GGUF");
        let item = f.file("custom.gguf", b"GGUFcustom");
        let rows = f.act("add", &Value::Null, Some(item.clone())).unwrap();
        assert_eq!(rows, f.list());
        assert_eq!(rows["items"][0]["path"], json!(item));
        assert_eq!(rows["items"][1]["current"], true);
        assert_eq!(rows["items"][1]["qa"], true);
        assert_eq!(f.act("forget", &rows["items"][1], None), Err("preset"));
        let stale = json!({"id":1,"path":item});
        assert_eq!(f.act("setLocal", &stale, None), Err("missing"));
        let first = &rows["items"][0];
        let verified = f.act("verify", first, None).unwrap();
        assert_eq!(verified["known"], false);
        assert_eq!(verified["sha"].as_str().unwrap().len(), 64);
        assert_eq!(f.act("verify", &rows["items"][1], None), Err("mismatch"));
        assert_eq!(f.act("test", first, None), Err("promptError"));
        let mut request = first.clone();
        request["prompt"] = json!("test");
        assert_eq!(f.act("test", &request, None), Err("engine"));
        let left = f.act("forget", first, None).unwrap();
        assert_eq!(left, f.list());
        assert_eq!(f.act("forget", first, None), Err("missing"));
        assert_eq!(fs::read(item).unwrap(), b"GGUFcustom");
    }
    #[test]
    fn cancellation_or_conflicting_edit_does_not_overwrite_data() {
        let f = Fixture::new();
        f.stop.store(true, Ordering::Release);
        assert_eq!(f.act("list", &Value::Null, None), Err("cancelled"));
        assert!(!f.catalog().exists());
        assert_eq!(digest(&f.root, &f.stop), Err("cancelled"));
        f.stop.store(false, Ordering::Release);
        let qa = model::settings_at(&f.root, &f.qa()).unwrap();
        let inv = Inventory::new(&f.root, &qa, &f.stop).unwrap();
        let a = f.file("a.gguf", b"GGUF");
        let b = f.file("b.gguf", b"GGUF");
        let updated = f.act("add", &Value::Null, Some(a)).unwrap();
        assert_eq!(
            inv.apply("add", &Value::Null, &f.stop, || Some(b), |_| panic!()),
            Err("missing")
        );
        assert_eq!(updated, f.list());
        assert!(!f.qa().exists());
    }
    #[test]
    fn downloaded_model_never_overwrites_existing_file() {
        let f = Fixture::new();
        let dest = f.file(&format!("DocNest/models/{NAME}"), b"GGUFnot-real");
        assert_eq!(download(&f.root.join("DocNest"), &f.stop), Err("mismatch"));
        assert_eq!(fs::read(dest).unwrap(), b"GGUFnot-real");
    }
    #[cfg(unix)]
    #[test]
    fn no_follow_through_symlinks() {
        use std::os::unix::fs::symlink;
        let f = Fixture::new();
        let p = f.file("other/data.gguf", b"GGUF");
        symlink(p.parent().unwrap(), f.root.join("ModelHub")).unwrap();
        assert_eq!(Catalog::load(&f.root, &f.stop), Err(LEGACY));
        assert!(!model::valid(&f.root.join("ModelHub/data.gguf")));
        assert!(!f.catalog().exists());
    }
    #[cfg(windows)]
    #[test]
    fn remote_and_stream_paths_rejected_without_probing() {
        for s in [
            r"\\server\share\a.gguf",
            r"\\?\C:\x.gguf",
            r"C:\x:stream.gguf",
            r"C:\a\..\x.gguf",
        ] {
            assert!(!model::local_model_path(Path::new(s)));
        }
    }
}
