use docnest::*;
use std::{fs, io::Write, sync::atomic::AtomicBool};
fn build(root: &std::path::Path, recursive: bool) -> Library {
    scan(
        &dunce::canonicalize(root).unwrap(),
        recursive,
        false,
        &AtomicBool::new(false),
        |_, _| {},
    )
    .unwrap()
}
#[test]
fn scope() {
    let d = tempfile::tempdir().unwrap();
    let r = d.path().join("inbox");
    fs::create_dir_all(r.join("sub")).unwrap();
    fs::write(
        r.join("notes.md"),
        "first\n离线文档测试\n月球基地编号为7829。",
    )
    .unwrap();
    fs::write(d.path().join("outside.txt"), "unrelated").unwrap();
    fs::write(r.join("sub/extra.txt"), "Mercury project 6142").unwrap();
    fs::write(r.join("password.txt"), "excluded").unwrap();
    fs::write(r.join(".secret.md"), "excluded").unwrap();
    fs::write(r.join("binary.txt"), b"text\0tail").unwrap();
    let a = build(&r, false);
    assert_eq!(a.docs.len(), 1);
    let hits = a.search("月球基地编号是什么？", "all");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].number, 3);
    assert!(a.prompt("编号", &hits, true).unwrap().contains("7829"));
    assert!(a.search("unrelated", "all").is_empty());
    assert!(a.search("7829", "image").is_empty());
    assert!(a.prompt("unrelated", &[], false).is_err());
    let b = build(&r, true);
    assert_eq!(b.docs.len(), 2);
    assert_eq!(
        b.search("What is the Mercury project?", "all")[0].snippet,
        "Mercury project 6142"
    );
    assert_eq!(
        fs::read_to_string(r.join("sub/extra.txt")).unwrap(),
        "Mercury project 6142"
    );
}
#[test]
fn docx() {
    let d = tempfile::tempdir().unwrap();
    let mut z = zip::ZipWriter::new(fs::File::create(d.path().join("example.docx")).unwrap());
    z.start_file(
        "word/document.xml",
        zip::write::SimpleFileOptions::default(),
    )
    .unwrap();
    z.write_all(
        "<w:document><w:p><w:r><w:t>文档 &amp; test</w:t></w:r></w:p></w:document>".as_bytes(),
    )
    .unwrap();
    z.finish().unwrap();
    let lib = build(d.path(), false);
    assert_eq!(lib.search("文档", "word")[0].snippet, "文档 & test");
}
#[test]
fn cancelled() {
    let d = tempfile::tempdir().unwrap();
    assert!(matches!(
        scan(
            &dunce::canonicalize(d.path()).unwrap(),
            false,
            false,
            &AtomicBool::new(true),
            |_, _| {}
        ),
        Err("cancelled")
    ));
}
#[cfg(unix)]
#[test]
fn symlink() {
    let d = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(d.path()).unwrap();
    let folder = root.join("folder");
    fs::create_dir(&folder).unwrap();
    fs::write(root.join("x.txt"), "outside").unwrap();
    std::os::unix::fs::symlink(root.join("x.txt"), folder.join("link.txt")).unwrap();
    assert!(build(&folder, true).docs.is_empty());
}
#[test]
fn oversized() {
    let d = tempfile::tempdir().unwrap();
    fs::write(d.path().join("long.txt"), "中".repeat(400_000)).unwrap();
    assert!(build(d.path(), false).docs[0].clipped);
}
#[cfg(windows)]
#[test]
#[ignore = "requires synthetic OCR fixtures and Chinese language pack"]
fn windows_ocr() {
    let root = std::env::var_os("DOCNEST_SAMPLE").unwrap();
    let lib = scan(
        std::path::Path::new(&root),
        false,
        true,
        &AtomicBool::new(false),
        |_, _| {},
    )
    .unwrap();
    for d in &lib.docs {
        println!("{:?}", d.passages)
    }
    assert!(!lib.search("7829", "image").is_empty());
    assert!(!lib.search("6142", "image").is_empty());
    assert!(!lib.search("NEPTUNE", "pdf").is_empty());
}

#[test]
#[ignore = "requires local runtime and weights"]
fn local_qa() {
    let env = std::env::var_os("DOCNEST_RUNTIME").unwrap();
    let dir = std::path::Path::new(&env);
    let d = tempfile::tempdir().unwrap();
    fs::write(
        d.path().join("sample.md"),
        "月球基地编号为7829。The lunar base code is 7829.",
    )
    .unwrap();
    let lib = build(d.path(), false);
    for (zh, q) in [
        (true, "月球基地编号是什么？"),
        (false, "What is the lunar base code?"),
    ] {
        let hits = lib.search(q, "all");
        let prompt = lib.prompt(q, &hits, zh).unwrap();
        let text = model::generate(
            &dir.join("runtime")
                .join(format!("llama-completion{}", std::env::consts::EXE_SUFFIX)),
            &dir.join("models/Qwen3-4B-Q4_K_M.gguf"),
            &prompt,
            false,
            &AtomicBool::new(false),
        )
        .unwrap();
        println!("{text}");
        assert!(text.contains("7829"));
        assert!(!text.contains("<think>"));
    }
}
