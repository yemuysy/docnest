# DocNest

English · [简体中文](README.zh-CN.md) · MIT

A Rust and Tauri desktop assistant for offline document search, text recognition and answers with sources. No cloud API or local HTTP server is needed. Interface language follows the system on first use, then remembers your choice.

<!-- gallery -->

[Download](https://github.com/yemuysy/docnest/releases/latest) · [All releases](https://github.com/yemuysy/docnest/releases)

[![CI](https://github.com/yemuysy/docnest/actions/workflows/check.yml/badge.svg)](https://github.com/yemuysy/docnest/actions) [![Release](https://img.shields.io/github/v/release/yemuysy/docnest)](https://github.com/yemuysy/docnest/releases) [![MIT](https://img.shields.io/badge/license-MIT-25805f)](LICENSE)

![Answers with document sources](docs/screenshots/en/overview.png)

App interface shown with sample data.

## Read the highlighted source passage

![Read the highlighted source passage](docs/screenshots/en/detail.png)

<!-- /gallery -->

## Documents and models in one window

![Local model library and test run with sample data](docs/screenshots/en/models.png)

On Windows, different spellings of a path are shown once when they identify the same local file. Unavailable paths are preserved for review.

Open **Models** to add trusted GGUF files, reveal the file location, compute a SHA-256 digest, view available NVIDIA metrics or run a prompt. Removing an entry keeps its file. A confirmed Qwen3 4B download uses about 2.5 GB and checks the pinned digest. Check third-party licenses before use. The runtime and model weights are separate from the app release. There is no background model server.

On the first visit, DocNest imports the previous ModelHub list and test selection into its own local catalog. Original files and the Q&A selection stay in place. Keep referenced weights available, even if they are under the old data directory. If an import fails, back up both data folders and repair the named file before retrying. **Settings** lets you choose the default device for tests separately from document answers. Check this preference after switching apps. You can override it for one run. Sending a model to Q&A requires confirmation. See [storage and recovery](docs/inference.md).

Press Ctrl (Command on macOS) with 1 or 2 to switch views. In Models use F to search, O to add, R to refresh and Enter to run a test, each with the same modifier. Documents retain their search and selection.

## Settings and keyboard access

![Settings window](docs/screenshots/en/settings.png)

On Windows and Linux choose **Settings…** in the sidebar or press Ctrl + comma. On macOS use the app menu or Command + comma. Follow the system language or select English or Simplified Chinese. Changes are saved immediately. Press Esc to return to your work. Under **Local answers**, choose a trusted GGUF model, confirm a path reset, choose CPU mode or enable query expansion. Search returns up to 50 results per page. You still choose the folder, recursion, OCR and plaintext storage when indexing.

[Offline inference and maintenance](docs/inference.md)

**Optional local index** stores extracted document text in plaintext under DocNest/index-v1.json. Reauthorize the folder and enable the option again to reuse matching files by SHA-256. Rebuilding with the option off, removing the folder or clearing the saved index deletes this cache. Keep it off for sensitive documents. The last two exchanges can inform follow-ups. New chat clears the in-memory conversation. Under Settings → Local answers you can opt into an extra model pass to expand terms with synonyms before retrieval. This is keyword expansion, not vector search.

## Getting started

1. Extract the entire portable build. Start DocNest.exe on Windows with WebView2 installed. The full offline package includes a local model and runtime. The source tree and CI builds omit those files.
2. **Choose folder** opens the native picker. The default scope is the top level only. Enable subfolders and image/PDF reading separately. Confirm **Build index**. Choosing another folder replaces the current index after a successful scan.
3. Use **Search** for exact phrases or keywords. Choose a result to read the matching passage. **Show folder** opens the parent directory. **Reindex** refreshes a snapshot after changes.
4. Enter a question containing words from the files and choose **Ask**. The app selects up to five matching documents, takes the highest-scoring passage plus nearby text from each and submits those excerpts to the local model through standard input. Retrieval uses word and Chinese character-pair matching. By default, no matching text means no model call. Click a source below the answer to inspect the text. Always verify OCR, answers and reference numbers.
5. **Settings… → Local answers** lets you choose a compatible GGUF chat model, restore the default or enable CPU mode. This keeps the current index. For split models keep all parts together and choose the first. The runtime must support the architecture and chat template. File header validation alone does not establish compatibility.
6. **Remove folder** clears the session without changing the originals. Reopen the folder after restarting. Ctrl (Command on macOS) with O opens the picker, F focuses search, Enter with Ctrl or Command asks a question, R opens reindex options and B toggles the sidebar. Escape cancels the active dialog or stops processing.

## Scope and privacy

Only use trusted local documents and models. By default the index and conversation live in memory. There is no automatic scan on startup. The app stores the model path under the local app data directory in DocNest/model.json, and language and CPU preferences in webview local storage. Operating system file pickers may keep recent locations. Stop may wait for the current file or page to finish.

- Supports UTF-8 TXT, Markdown, CSV, TSV, RST and LOG files and main-body text in DOCX. Windows uses Windows OCR for PNG, BMP, JPEG, TIFF and rendered PDF pages. Install the Simplified Chinese OCR language pack for Chinese. Other platforms use optional Tesseract with chi_sim and eng data for images, and pdftotext from Poppler for text PDFs.
- Links, hidden entries and some sensitive names are skipped. These filters are incomplete. Use a dedicated folder. Limits include 30,000 entries, 5,000 candidate files, 2,000 documents, about 48 MiB of indexed passages, 32 MiB per input, 1 MiB of text or 3,000 passages per document, 8 MiB of DOCX body XML and the first 30 PDF pages. Unreadable, empty, oversized or unsupported items may be skipped.
- A query can be up to 240 characters. Generation runs in a new process for each question with an 8,192-token context, a 480-token output limit and a 180-second timeout. This is single-turn retrieval. Try shorter questions, a smaller model or CPU mode if loading fails.

## Build

Use stable Rust, Tauri 2 platform prerequisites and Node.js for tests. Linux requires GTK 3 and WebKitGTK 4.1 development libraries. See [.github/workflows/check.yml](.github/workflows/check.yml).

    node scripts/check.cjs
    cargo test --locked --no-default-features
    node tests/messages.cjs
    node tests/ui.cjs "/path/to/chrome"
    cargo build --locked --release

The UI test uses a mock bridge. Real OCR and model tests require additional fixtures and are ignored by default. Run target/release/DocNest (.exe on Windows). The Windows portable build is unsigned. Keep WebView2Loader.dll beside the executable when present.

### Maintaining the shared OCR module

DocNest owns `src/ocr.rs`. AutoFlow carries its own copy so either app builds and runs alone. The normal check validates only the local SHA-256 in `docs/ocr.sha256` after normalizing CRLF to LF. It never downloads or updates source.

From DocNest, review edits to the module, then run these commands **before committing**. The sync compares against the current DocNest HEAD and uses Git to apply only the source and digest changes to a matching AutoFlow checkout.

    node scripts/sync-ocr.cjs --record
    node scripts/sync-ocr.cjs --sync ../autoflow
    node scripts/ocr.cjs --compare ../autoflow
    node tests/ocr-sync.cjs

Review both diffs and test both products independently. A different base, local changes to the destination files or a failed check require manual review. Keep local work and reconcile in DocNest before retrying. If you need to revert, restore the reviewed source and its digest together in each repository. Indexing and workflow actions stay in their respective apps.

## Offline model setup

Next to the executable place [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) under runtime/ with llama-completion and its native libraries. Put [Qwen3-4B-Q4_K_M.gguf](https://huggingface.co/Qwen/Qwen3-4B-GGUF) in models/ or use the model picker. For Windows x64 the tested Vulkan runtime archive has SHA-256 3944d9c22ea564b768eff65086dd701686912b9d4c4f88306dff6fe9c35fffc4. The tested Qwen model has SHA-256 7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5.

DocNest source is MIT licensed. Runtime libraries, models and system components retain their own licenses, including llama.cpp (MIT), LLVM OpenMP and the Qwen3 weights (Apache-2.0). Keep their notices with any distributed copies.

## Updates and recovery

Open **Settings… → Version & updates** to check stable releases on demand. The Windows x64 portable updater checks the archive against the SHA-256 digest published by GitHub. The digest is not a code signature. Finish active tasks, close the app, check the destination and type YES to replace the executable. Extract a full release separately when dependencies change.

The previous executable is kept under Versions. Select Restore previous in the version dialog. If startup fails, exit all instances, save the current executable separately and copy the desired version back under its original filename. Rollback covers the main binary only. User files and settings are separate. No rollback exists on a fresh install.

Main branch builds produce test packages. Push a matching vX.Y.Z tag to publish after required checks pass. Windows packages are unsigned. macOS packages use ad hoc signing without notarization.

GitHub packages exclude model weights and the runtime. On Windows x64 run Setup-AI.ps1 from the app folder for a verified Vulkan runtime. Pass -Model to also download Qwen3 4B (about 2.5 GB), or choose existing weights.
