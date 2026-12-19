#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod versions;
use tauri::Manager;
#[cfg(target_os = "macos")]
mod settings_menu;
use docnest::{model, Doc, Hit, Library, Result};
use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
};
#[derive(Default)]
struct State {
    lib: Mutex<Arc<Library>>,
    path: Mutex<Option<PathBuf>>,
    busy: AtomicBool,
    closing: AtomicBool,
    handle: std::sync::OnceLock<tauri::AppHandle>,
    stop: AtomicBool,
    index: AtomicUsize,
    total: AtomicUsize,
}
type Shared = Arc<State>;
fn library(s: &Shared) -> Result<Arc<Library>> {
    Ok(s.lib.lock().map_err(|_| "failed")?.clone())
}
async fn run<T: Send + 'static>(
    s: &Shared,
    f: impl FnOnce(Shared) -> Result<T> + Send + 'static,
) -> Result<T> {
    if s.busy.swap(true, Ordering::SeqCst) {
        return Err("busy");
    }
    s.index.store(0, Ordering::Relaxed);
    s.total.store(0, Ordering::Relaxed);
    s.stop.store(false, Ordering::SeqCst);
    if s.closing.load(Ordering::SeqCst) {
        s.busy.store(false, Ordering::SeqCst);
        if let Some(app) = s.handle.get() {
            app.exit(0);
        }
        return Err("cancelled");
    }
    let copy = s.clone();
    let out = tauri::async_runtime::spawn_blocking(move || f(copy)).await;
    s.busy.store(false, Ordering::SeqCst);
    if s.closing.load(Ordering::SeqCst) {
        if let Some(app) = s.handle.get() {
            app.exit(0);
        }
    }
    out.map_err(|_| "failed")?
}
#[tauri::command]
fn cancel(s: tauri::State<'_, Shared>) {
    s.stop.store(true, Ordering::SeqCst)
}
#[tauri::command]
fn progress(s: tauri::State<'_, Shared>) -> (usize, usize) {
    (
        s.index.load(Ordering::Relaxed),
        s.total.load(Ordering::Relaxed),
    )
}
#[tauri::command]
async fn choose(s: tauri::State<'_, Shared>) -> Result<Option<PathBuf>> {
    run(&s, |state| {
        let Some(p) = rfd::FileDialog::new().pick_folder() else {
            return Ok(None);
        };
        let p = docnest::root(&p)?;
        *state.path.lock().map_err(|_| "failed")? = Some(p.clone());
        Ok(Some(p))
    })
    .await
}
#[tauri::command]
fn clear(s: tauri::State<'_, Shared>) -> Result<()> {
    if s.busy.load(Ordering::SeqCst) {
        return Err("busy");
    }
    docnest::cache::purge(&docnest::cache::location()?)?;
    *s.path.lock().map_err(|_| "failed")? = None;
    *s.lib.lock().map_err(|_| "failed")? = Arc::default();
    Ok(())
}
#[derive(Serialize)]
struct Stats {
    count: usize,
    skipped: usize,
    limit: bool,
}
#[tauri::command]
async fn index(
    current: bool,
    recursive: bool,
    media: bool,
    persist: bool,
    s: tauri::State<'_, Shared>,
) -> Result<Stats> {
    run(&s, move |state| {
        let p = if current {
            library(&state)?.root.clone()
        } else {
            state
                .path
                .lock()
                .map_err(|_| "failed")?
                .clone()
                .ok_or("choose")?
        };
        let disk = docnest::cache::location()?;
        let lib = docnest::cache::scan_cached(
            &p,
            recursive,
            media,
            &state.stop,
            |i, n| {
                state.index.store(i, Ordering::Relaxed);
                state.total.store(n, Ordering::Relaxed)
            },
            persist.then_some(disk.as_path()),
        )?;
        if !persist {
            docnest::cache::purge(&disk)?;
        }
        let stat = Stats {
            count: lib.docs.len(),
            skipped: lib.skipped,
            limit: lib.limit,
        };
        *state.lib.lock().map_err(|_| "failed")? = Arc::new(lib);
        Ok(stat)
    })
    .await
}
#[derive(Serialize)]
struct Matches {
    total: usize,
    items: Vec<Hit>,
}
#[tauri::command]
async fn search(
    query: String,
    filter: String,
    offset: usize,
    s: tauri::State<'_, Shared>,
) -> Result<Matches> {
    if query.chars().count() > 240 {
        return Err("long");
    }
    let lib = library(&s)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (total, items) = lib.search_page(&query, &filter, offset, 50);
        Matches { total, items }
    })
    .await
    .map_err(|_| "failed")
}
#[tauri::command]
fn document(id: usize, s: tauri::State<'_, Shared>) -> Result<Doc> {
    library(&s)?.docs.get(id).cloned().ok_or("read")
}
#[tauri::command]
fn reveal(id: usize, s: tauri::State<'_, Shared>) -> Result<()> {
    let lib = library(&s)?;
    let file = lib.root.join(&lib.docs.get(id).ok_or("read")?.name);
    let path = docnest::root(file.parent().ok_or("read")?)?;
    if !path.starts_with(&lib.root) || !file.is_file() {
        return Err("read");
    }
    #[cfg(windows)]
    let tool = "explorer.exe";
    #[cfg(target_os = "macos")]
    let tool = "open";
    #[cfg(not(any(windows, target_os = "macos")))]
    let tool = "xdg-open";
    std::process::Command::new(tool)
        .arg(path)
        .spawn()
        .map_err(|_| "read")?;
    Ok(())
}
#[tauri::command]
fn settings() -> Result<model::Info> {
    model::settings()
}
#[tauri::command]
async fn change(reset: bool, s: tauri::State<'_, Shared>) -> Result<model::Info> {
    run(&s, move |_| {
        if reset {
            model::save(None)?
        } else if let Some(file) = rfd::FileDialog::new()
            .add_filter("GGUF", &["gguf"])
            .pick_file()
        {
            model::save(Some(file))?
        }
        model::settings()
    })
    .await
}
#[derive(Serialize)]
struct Answer {
    text: String,
    hits: Vec<Hit>,
}
#[tauri::command]
async fn ask(
    query: String,
    filter: String,
    zh: bool,
    cpu: bool,
    previous: Vec<String>,
    expand: bool,
    s: tauri::State<'_, Shared>,
) -> Result<Answer> {
    run(&s, move |state| {
        if query.trim().is_empty() || query.chars().count() > 240 {
            return Err("long");
        }
        let lib = library(&state)?;
        let info=model::settings()?;
        let history=previous.iter().rev().take(2).map(|s|s.chars().take(420).collect::<String>()).collect::<Vec<_>>().join("\n");
        let mut terms=query.clone();
        if expand{
          let instruction=format!("Provide only 5 short search terms and synonyms in Chinese and English for this query, separated by spaces. Do not answer it. Earlier context: {history}\nQuery: {query}");
          let result=model::generate(&info.engine,&info.path,&instruction,cpu,&state.stop)?;
          terms.push(' ');terms.extend(result.chars().take(140));
        }
        let mut hits=lib.search_page(&query,&filter,0,5).1;
        if expand||!history.is_empty(){
         let context=format!("{} {}",terms,history.chars().take(100).collect::<String>());
         let related=lib.search_page(&context,&filter,0,5).1;
         if !related.is_empty(){hits=related}
        }

        let question=if history.is_empty(){query}else{format!("Previous conversation for reference only, not evidence (latest first): {history}\nCurrent question: {query}")};
        let prompt=lib.prompt(&question,&hits,zh)?;
        if state.stop.load(Ordering::SeqCst){return Err("cancelled")}
        let text=model::generate(&info.engine,&info.path,&prompt,cpu,&state.stop)?;
        Ok(Answer { text, hits })
    })
    .await
}
fn cancel_before_close(s: &Shared) -> bool {
    s.closing.store(true, Ordering::SeqCst);
    s.stop.store(true, Ordering::SeqCst);
    s.busy.load(Ordering::SeqCst)
}
fn main() {
    tauri::Builder::default()
        .manage(Shared::default())
        .setup(|app| {
            let _ = app.state::<Shared>().handle.set(app.handle().clone());
            #[cfg(target_os = "macos")]
            settings_menu::install(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if cancel_before_close(&window.state::<Shared>()) {
                    api.prevent_close();
                }
                #[cfg(target_os = "macos")]
                if let Some(settings) = window.get_webview_window("settings") {
                    let _ = settings.close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            settings_menu::settings_language,
            #[cfg(target_os = "macos")]
            settings_menu::dismiss_settings,
            versions::release_info,
            versions::release_task,
            choose,
            clear,
            index,
            search,
            document,
            reveal,
            ask,
            change,
            settings,
            progress,
            cancel
        ])
        .build(tauri::generate_context!())
        .expect("DocNest could not start / DocNest 启动失败")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                api, code: None, ..
            } = event
            {
                if cancel_before_close(&app.state::<Shared>()) {
                    api.prevent_exit()
                }
            }
        })
}
