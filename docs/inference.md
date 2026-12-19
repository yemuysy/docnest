# Local inference / 本地推理

DocNest now maintains a single runner in `src/inference.rs`. Both document answers and model tests use it. There is no runtime dependency on ModelHub. Keep the existing DocNest runtime, models and index during upgrades. In local application data, `DocNest/catalog.json` stores paths and a test selection, while `DocNest/model.json` controls Q&A. On first access to Models, an absent catalog can be initialized from `ModelHub/settings.json` and `ModelHub/model.json`. Referenced files are not moved. Back up these files before repairing a damaged catalog. Restoring the previous executable does not merge later edits back into ModelHub.

Run `cargo test --locked --no-default-features` and test with a trusted local runtime. Review runner changes, record the normalized digest with `node scripts/inference.cjs --record` and run `node scripts/check.cjs`. Revert source and digest together.

DocNest requests 128 tokens per test and 480 per generation. Each engine call times out at 180 seconds. Output retains up to 256 KiB of answer text and 2 MiB of diagnostics. Excess answer text fails the call. The runner drains pipes concurrently and reaps its direct child on every return. These bounds exclude model memory, system caches, GPU allocations and any grandchildren.

## 中文

DocNest 的 `src/inference.rs` 同时负责问答和试跑。运行时无需 ModelHub。升级保留引擎、权重、文档索引。用户本地数据目录中的 `DocNest/catalog.json` 保存模型路径和试跑选择，`DocNest/model.json` 单独负责问答。首次访问模型页且无清单时，可以从 `ModelHub/settings.json`、`ModelHub/model.json` 导入。原文件不移动。修复损坏清单前先备份。退回旧版程序时，合并后的变更不会反写旧目录。

运行 `cargo test --locked --no-default-features` 并另测可信的本机引擎。推理实现变更经审查后用 `node scripts/inference.cjs --record` 记录摘要，运行 `node scripts/check.cjs` 核对，回退时同时恢复源码和摘要。

试跑最多生成 128 个词元，问答每次最多生成 480 个词元。每次引擎调用限时 180 秒。最多保留 256 KiB 答案和 2 MiB 诊断，答案超长会报告失败。并发读写管道，返回前回收直接启动的子进程。上述上限不含模型内存、系统缓存、显存和引擎另行派生的进程。
