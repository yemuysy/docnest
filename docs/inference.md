# Local inference / 本地推理

ModelHub maintains the canonical runner in `src/inference.rs`. DocNest carries a byte-identical copy for independent, offline builds. Each executable starts its own local engine on request. No companion installation, background service or model selection is implied. Confirm a path export in ModelHub to change DocNest's preference.

1. Edit and test the ModelHub source first. Review the diff, then run `node scripts/inference.cjs --record`.
2. Copy the reviewed source and `docs/inference.sha256` together into DocNest. Run `node scripts/inference.cjs --compare ../docnest` in ModelHub. Each repository independently verifies the normalized source in `node scripts/check.cjs`.
3. Run `cargo test --locked --no-default-features` in both repositories. Cover prompt handling, bounded pipe reads, cancellation, timeout and cleanup. Verify with a trusted real runtime separately on the target device. Revert both source and digest together when rolling back.

ModelHub requests 128 tokens per test and DocNest requests 480 per generation. Each engine call times out at 180 seconds. Output retains up to 256 KiB of answer text and 2 MiB of diagnostics. Excess answer text fails the call. The runner drains pipes concurrently and reaps its direct child on every return. These bounds exclude model memory, system caches, GPU allocations and any grandchildren.

## 中文

推理代码的维护原稿在 ModelHub 的 `src/inference.rs`。DocNest 保留相同的离线副本。两款软件各自按需启动本地引擎，独立安装和运行。只有在 ModelHub 确认导出路径后才修改 DocNest 的模型偏好。

1. 先在 ModelHub 修改和测试，审查差异后运行 `node scripts/inference.cjs --record`。
2. 将核对过的源码和 `docs/inference.sha256` 一同复制到 DocNest，在 ModelHub 运行 `node scripts/inference.cjs --compare ../docnest`。每个仓库的 `node scripts/check.cjs` 独立核对统一换行后的源码。
3. 在两个仓库分别运行 `cargo test --locked --no-default-features`，检查输入、管道上限、取消、超时和回收。在目标设备另测可信的真实引擎。回退时一并恢复源码和摘要。

ModelHub 试跑最多生成 128 个词元，DocNest 每次最多生成 480 个词元。每次引擎调用限时 180 秒。最多保留 256 KiB 答案和 2 MiB 诊断，答案超长会报告失败。并发读写管道，返回前回收直接启动的子进程。上述上限不含模型内存、系统缓存、显存和引擎另行派生的进程。
