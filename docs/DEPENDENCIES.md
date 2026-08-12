# 依赖检测、复用与许可

## 分级原则

安装器必须区分“基础流程必需”和“某项可选能力才需要”。检测到兼容安装时直接复用；缺失时先解释用途、安装来源、磁盘占用和目标路径，再等待确认。

## 必需依赖

| 依赖 | 用途 | 检测方式 | 处理规则 |
|---|---|---|---|
| Node.js 22+ | 运行 `.mjs` 构建器和 HyperFrames CLI | `node --version` | 兼容则复用；不兼容时保留旧版本并提示 |
| HyperFrames | 时间线、检查、Studio 预览和标准渲染 | `hyperframes --version`、`hyperframes doctor --json` | 作为外部依赖复用；缺少时才提出安装 |
| FFmpeg + FFprobe | 拆图、音频、编码和最终媒体 QA | `ffmpeg -version`、`ffprobe -version` | 两者都可用才算通过 |
| Python 3 | 运行 Edge TTS 模块 | Windows 依次检查 `py -3`、`python`、`python3`；Unix 检查 `python3`、`python` | 记录实际解释器和启动参数 |
| `edge-tts` | 中文连续旁白和 VTT | `<python> -m edge_tts --help` | 优先复用；缺少时可在经确认的托管 venv 安装 |
| 平台包装器 | 启动安装、检测与卸载 | Unix 使用 Bash；Windows 使用 PowerShell | 视频制作助手统一为跨平台 Node `.mjs`，Windows 不要求 Git Bash |
| ImageGen 能力 | 人物锚点和漫画场景 | Agent 工具或用户明确配置的兼容 Images API | 只提供配置提示，不假装本地包即可完成 |

HyperFrames 自带 doctor 可能把某些可选项标为未安装。HBG doctor 应重新按本表分类，不能因为 Docker 或本地模型缺失就把基础流程判为不可安装。

## 可选重依赖

以下组件默认全部跳过：

| 依赖 | 何时才需要 | 默认行为 |
|---|---|---|
| Docker | 云渲染、容器化服务或用户指定工作流 | 不安装、不启动 |
| Whisper / whisper.cpp | 本地转写已有音频 | 不安装模型或编译工具链 |
| Kokoro TTS | 本地语音回退 | 不安装 Python 包或模型 |
| MusicGen | 本地生成 BGM | 不安装 PyTorch、Transformers 或模型权重 |

用户明确选择 `--with-optional NAME` 或等效参数后，当前安装器会把它列为需要人工处理的步骤，不会自动安装这些重依赖。用户应自行审查预计下载量、磁盘位置、GPU/内存需求和许可证，安装完成后再运行 doctor。可选能力失败不应破坏已安装的基础 Skill。

## HyperFrames 兼容与复用

本项目不复制或重新许可 HyperFrames。解析顺序建议为：

1. `HYPERFRAMES_BIN` 指定的可执行文件；
2. 安装清单中已经验证的复用路径；
3. 当前 `PATH` 中的 `hyperframes`；
4. 用户确认后创建的本项目托管安装。

兼容范围由仓库的 `compatibility.json` 定义。发现多个版本时应显示选中的路径和版本，不得静默修改全局 PATH。项目自己的 `package.json` 可以固定经测试版本用于 CI，但安装器不应因此强制替换用户的兼容版本。

如果 HyperFrames 或带有 `edge-tts` 的 Python 位于独立环境且不在 `PATH`，可在运行 doctor 前设置 `HYPERFRAMES_BIN` 或 `HBG_PYTHON_BIN` 为实际可执行文件。FFmpeg/FFprobe 同理可使用 `FFMPEG_BIN` 和 `FFPROBE_BIN`。检测器只复用能够实际执行且满足版本/能力检查的路径。

## Windows 和低 C 盘占用

建议把托管目录、npm 缓存、临时文件、浏览器和帧缓存指向数据盘：

```powershell
$env:HBG_HOME = 'E:\HBG'
$env:TEMP = 'E:\HBG\temp'
$env:TMP = 'E:\HBG\temp'
$env:NPM_CONFIG_CACHE = 'E:\HBG\cache\npm'
$env:HYPERFRAMES_EXTRACT_CACHE_DIR = 'E:\HBG\cache\frames'
$env:HYPERFRAMES_FONT_CACHE_DIR = 'E:\HBG\cache\fonts'
```

浏览器路径和其他 HyperFrames 专用变量应按当前 HyperFrames 官方文档设置。不要把全局工具从 C 盘移动到 E 盘后删除原目录；先验证新路径完整可用，再由用户自行管理旧安装。

## 网络依赖

- 首次克隆、Release 更新和经确认的缺失依赖下载需要网络；渲染入口不会用 `npx --yes` 临时获取另一份 HyperFrames。
- Edge TTS 生成每段语音时需要网络。
- ImageGen 或兼容 Images API 需要网络和相应账户能力。
- 本地 HyperFrames 预览通常可离线，但组合若引用 CDN 或远程媒体仍会联网；交付项目应尽量冻结为本地资产。

## 许可证边界

- HBG Life Simulation 原创代码和文档：MIT。
- HyperFrames：外部 Apache-2.0 项目；本仓库只调用其 CLI。
- FFmpeg：以用户安装的构建和启用组件为准，可能适用 LGPL/GPL。
- Edge TTS 客户端、GSAP、Node.js、Python 和图像服务：各自保留许可证和服务条款。

详见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
