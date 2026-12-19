# DocNest 本地 AI 助手

简体中文 · [English](README.md) · MIT

用 Rust 和 Tauri 开发的桌面助手，支持离线检索、文字识别和带出处的文档问答。无需云端 API 或本机 HTTP 服务。初次使用跟随系统语言，可在设置中手动切换并记住中英文选择。

<!-- gallery -->

[下载成品](https://github.com/yemuysy/docnest/releases/latest) · [全部版本](https://github.com/yemuysy/docnest/releases)

[![CI](https://github.com/yemuysy/docnest/actions/workflows/check.yml/badge.svg)](https://github.com/yemuysy/docnest/actions) [![Release](https://img.shields.io/github/v/release/yemuysy/docnest)](https://github.com/yemuysy/docnest/releases) [![MIT](https://img.shields.io/badge/license-MIT-25805f)](LICENSE)

![文档问答与来源](docs/screenshots/zh-CN/overview.png)

桌面界面使用示例数据。

## 点击来源查看匹配段落

![点击来源查看匹配段落](docs/screenshots/zh-CN/detail.png)

<!-- /gallery -->

## 同一窗口管理文档和模型

![模型库与本机试跑，使用示例数据](docs/screenshots/zh-CN/models.png)

在 Windows 上，路径大小写不同但确认指向同一文件的模型只显示一次。暂时无法访问的路径保留供核对。

进入「模型」可添加可信 GGUF、打开文件位置、计算 SHA-256、查看可用的 NVIDIA 显卡信息和试跑。移除记录会保留原文件。确认后才从网络下载约 2.5 GB 的 Qwen3 4B 并核验预置摘要。使用前请核对第三方授权。正式安装包另配模型和运行库，不启动常驻模型服务。

首次进入模型页会把旧 ModelHub 的清单和试跑选择导入本机目录，保留原件和已有问答配置。请保留清单引用的模型文件，包括旧数据目录内的文件。导入异常时先备份两边的数据目录，再修复提示中的文件并重试。问答和试跑设备独立，切换软件后请在「设置」核对试跑默认设备。单次试跑可临时更改设备。设为问答模型前需要确认。参见[存储与恢复](docs/inference.md)。

Ctrl（macOS 上用 Command）搭配 1、2 切换文档与模型。模型页用同一修饰键搭配 F 搜索、O 添加、R 刷新、Enter 试跑。切页保留文档查询和选择。

## 设置与快捷键

![设置窗口](docs/screenshots/zh-CN/settings.png)

Windows 和 Linux 在侧栏选择“设置…”或按 Ctrl + ,。macOS 使用应用菜单中的“设置…”或按 ⌘ + ,。语言可跟随系统或指定简体中文、English，修改后自动保存。按 Esc 返回当前工作。在“本地问答”中选择可信的 GGUF、恢复默认路径、选择 CPU 或扩展检索词。恢复路径需再次确认。搜索结果每页最多 50 条。每次索引仍由你决定目录、子目录、文字识别和是否保存明文。

[离线推理与维护](docs/inference.md)

**可选本机索引** 将提取的原文以明文保存在 DocNest/index-v1.json。再次授权目录并勾选保存后，按 SHA-256 复用未改变的文件。关闭选项并成功重建、移除文件夹或点击“清除磁盘索引”会删除缓存。敏感资料请保持关闭。追问可使用最近两轮上下文，“新对话”清空内存对话。在“设置…”的“本地问答”中可启用额外一次本机推理，提问前扩展同义词，底层仍为关键词检索。

## 使用方法

1. 完整解压便携包。在装有 WebView2 的 Windows 上运行 DocNest.exe。完整离线包含本地模型和推理引擎。源码和 CI 构建不附带这些文件。
2. 点击“选择文件夹”，默认只处理第一层。子目录、图片和 PDF 识别可以分别开启。确认“建立索引”。改选其他文件夹后，新索引建立成功才替换原索引。
3. 输入关键词或短语，点击“搜索”。选择结果查看匹配段落。“打开所在文件夹”可定位原文件目录。文件变更后点击“重新索引”刷新。
4. 问题中尽量使用原文关键词。点击“提问”，程序通过单词和中文相邻双字匹配，选取至多五份文档中得分最高的段落及邻近文字，通过标准输入交给本地模型。默认未匹配时不调用模型。点击回答下方的来源可跳转到原文。请核对识别内容、答案和引用编号。
5. 打开“设置…”中的“本地问答”，可以选择兼容的 GGUF 对话模型、恢复默认路径、启用纯 CPU 模式。换模型保留当前索引。分卷权重放在同一目录，选第一卷。引擎需支持模型架构和对话模板。通过文件头检查仍可能不兼容。
6. 点击“移除文件夹”清除本次会话，原文件保留。重启后需要重新选择目录。按 Ctrl（macOS 为 Command）搭配 O 选目录，F 聚焦搜索，Enter 提问，R 打开重新索引选项，B 切换侧栏。Esc 取消对话框或停止处理。

## 范围与隐私

请只使用可信的本地文档和模型。默认仅在内存中保留索引和问答。启动时不会自动扫描。自选模型路径存于本地应用数据目录的 DocNest/model.json，语言和 CPU 偏好保存在 WebView 本地存储。系统的文件选择器可能保留最近访问位置。停止时可能需要等待当前文件或页面处理完毕。

- 支持 UTF-8 编码的 TXT、Markdown、CSV、TSV、RST、LOG 和 DOCX 正文。Windows 使用系统 OCR 识别 PNG、BMP、JPEG、TIFF 和渲染后的 PDF 页。中文识别需要简体中文 OCR 语言包。其他平台可另装 Tesseract 和 chi_sim、eng 语言包来识别图片，使用 Poppler 的 pdftotext 提取文字版 PDF。
- 跳过链接、隐藏项和部分敏感名称，过滤无法覆盖所有隐私文件，建议使用专用目录。单次上限为 30,000 个目录项、5,000 个候选文件、2,000 份文档和约 48 MiB 的索引段落。每个文件不超过 32 MiB，提取最多 1 MiB 文本或 3,000 段。DOCX 正文 XML 限 8 MiB，PDF 最多前 30 页。无法读取、空白、超限或不支持的内容可能会被跳过。
- 最长 240 个字符。每次提问独立启动模型，使用 8,192 个 token 的上下文，最多输出 480 个 token，180 秒超时。当前为单轮问答。如果失败，可尝试简化问题、使用更小的模型或切换至 CPU 模式。

## 构建

使用稳定版 Rust、Tauri 2 的平台依赖和用于测试的 Node.js。Linux 需要 GTK 3、WebKitGTK 4.1 的开发库。参考 [.github/workflows/check.yml](.github/workflows/check.yml)。

    node scripts/check.cjs
    cargo test --locked --no-default-features
    node tests/messages.cjs
    node tests/ui.cjs "/path/to/chrome"
    cargo build --locked --release

界面测试使用模拟接口。真实 OCR 和问答测试需要额外样本，默认跳过。运行 target/release/DocNest（Windows 带 .exe 后缀）。Windows 便携版未签名。如有 WebView2Loader.dll，请和程序放在一起。

### 维护共用 OCR 模块

在 DocNest 的 `src/ocr.rs` 维护原稿。AutoFlow 随源码保留副本，两款应用都能独立构建和运行。常规检查统一 CRLF 与 LF 后，只校验本地 `docs/ocr.sha256` 中的 SHA-256，不下载或改写源码。

修改并审查识别模块后，在 DocNest **提交前**依次执行下列命令。同步以当前 DocNest HEAD 为基准，用 Git 仅将源码和摘要的改动应用到版本匹配的 AutoFlow 工作区。

    node scripts/sync-ocr.cjs --record
    node scripts/sync-ocr.cjs --sync ../autoflow
    node scripts/ocr.cjs --compare ../autoflow
    node tests/ocr-sync.cjs

复核两仓差异并分别测试。基线不同、目标文件已有修改或检查失败时，先保留本地工作，在 DocNest 核对合并后再重试。需要回退时分别在两仓恢复经过审查的同一版源码和摘要。索引与流程动作仍由各自应用处理。

## 离线模型配置

在主程序旁建立 runtime/ 目录，放入 [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) 的 llama-completion 和所需动态库。将 [Qwen3-4B-Q4_K_M.gguf](https://huggingface.co/Qwen/Qwen3-4B-GGUF) 放入 models/，也可用界面选择其他模型。已测试 Windows x64 Vulkan 引擎压缩包 SHA-256 为 3944d9c22ea564b768eff65086dd701686912b9d4c4f88306dff6fe9c35fffc4。已测试的 Qwen 模型 SHA-256 为 7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5。

DocNest 源码采用 MIT 许可证。推理库、系统组件和模型按各自许可证使用，包括 llama.cpp（MIT）、LLVM OpenMP、Qwen3 权重（Apache-2.0）。分发时请保留相应声明。

## 版本、下载与恢复

在“设置…”中点击“版本与更新”，按需访问 GitHub 稳定版。Windows x64 便携版可以启动版本管理窗口。确认路径，完成任务并退出应用，输入 YES 后才更换主程序。下载包使用 GitHub 发布附件提供的 SHA-256 核验。摘要检查不等于代码签名。若第三方依赖变化，请单独解压完整包。

上次的可执行文件会保留在 Versions 目录。可在版本窗口选择回退。如果程序无法启动，先退出所有实例，把当前主程序另存，再将 Versions 下所需的文件复制回应用目录并恢复原文件名。此回退仅覆盖主程序，不迁移或恢复用户数据。首次安装没有旧版本。

主分支运行打包检查。推送与源码版本匹配的 vX.Y.Z 标签，所有必需平台测试、构建成功后自动发布正式附件。Windows 程序未签名，macOS 使用临时签名且未经公证。

GitHub 包不含权重或推理引擎。Windows x64 可在程序所在目录运行 Setup-AI.ps1 安装经过校验的 Vulkan 推理引擎。加 -Model 可选装 Qwen3 4B，约 2.5 GB。已有权重可直接选择。
