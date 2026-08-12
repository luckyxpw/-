# HBG 人生副本视频 Skill

HBG Life Simulation 是一个可安装的 Agent Skill，用于把中文人物故事制作成统一漫画 IP 的旁白短片或长片。它将剧本确认、人物一致性、真实语音时间轴、密集分镜、HyperFrames 动效和最终 MP4 质检组织成一套可重复执行的流程。

这是独立维护的非官方工作流包，不包含第三方 Logo、创作者原始素材、示例人物故事、音乐、模型权重或 HyperFrames 二进制文件。

> 本仓库不捆绑 HyperFrames，也不会因为安装本 Skill 而覆盖你已有的 HyperFrames。安装器会先检测、再复用；只有缺少必需依赖时才列出安装计划，并在得到明确确认后执行。

## 核心能力

- 原样保存用户故事，只记录必要的错字或转写修正。
- 先展示完整定稿剧本，收到明确“剧本通过”后才制作素材。
- 用 SHA-256 把批准记录绑定到当前 `SCRIPT.md`；改一个字也会失效。
- 先确认主角锚点，再批量生成场景，降低换脸和服装漂移。
- 通过连续 Edge TTS 与 VTT 对齐字幕、章节和分镜，而不是平均分配画面。
- 使用 HBG 快闪开头、交替 zoom/pan、固定 BGM 和 HyperFrames Studio 预览。
- 在最终渲染前等待用户回复“预览通过”，渲染后检查编码、音轨、黑帧、静音、响度和关键画面。

## 安装原则

安装分为三个阶段：

1. **只读检测。** `doctor` 检查操作系统、Node.js、Python、FFmpeg/FFprobe、`edge-tts`、HyperFrames 和 Agent skills 目录，不写入文件、不运行遥测，也不发起网络版本更新检查。默认输出会脱敏，只报告依赖状态和版本，不打印绝对本机路径或私有环境变量。
2. **展示计划。** `install --dry-run` 标明 `[复用]`、`[缺少必需]`、`[可选未安装]` 和目标路径，不安装软件。
3. **明确确认。** 只有传入 `--yes` / `-Yes` 后才允许下载或写入。依赖检测在每次运行时都会复用兼容项；Skill 本身则从当前仓库检出版本进行带备份的原子安装或更新。

也可以把下面整段话发给支持 `SKILL.md` 的 Agent：

```text
请从 https://github.com/luckyxpw/-.git 安装 hbg-life-simulation，并把仓库克隆到
hbg-life-simulation 目录。
先运行仓库提供的只读 doctor，列出已兼容可复用、缺少的必需依赖、
不兼容依赖和可选依赖，不要直接安装。兼容的 HyperFrames、Node、Python、
FFmpeg 和 edge-tts 必须复用；Docker、Whisper、Kokoro TTS 和 MusicGen 默认跳过。
把安装计划、下载来源、预计占用和目标路径发给我，只有得到我的确认后才执行。
不要读取、打印、复制或上传 API Key、会话日志、用户故事或任何生成媒体。
Windows 上优先把本项目管理的运行环境、缓存、临时文件和渲染结果放在我指定的数据盘。
安装完成后重新运行 doctor，并告诉我如何调用 $hbg-life-simulation。
```

### Windows PowerShell

```powershell
git clone --branch v1.0.0 --depth 1 https://github.com/luckyxpw/-.git hbg-life-simulation
Set-Location hbg-life-simulation
.\doctor.ps1
.\install.ps1 -DryRun
.\install.ps1 -Yes
```

### macOS / Linux / Git Bash

```bash
git clone --branch v1.0.0 --depth 1 https://github.com/luckyxpw/-.git hbg-life-simulation
cd hbg-life-simulation
./doctor.sh
./install.sh --dry-run
./install.sh --yes
```

兼容的 HyperFrames、Node.js、Python、FFmpeg 和 `edge-tts` 会直接复用。Docker、Whisper、Kokoro TTS、MusicGen 属于可选重依赖，默认不安装。完整参数与升级、卸载说明见 [安装指南](docs/INSTALLATION.md)。

标签发布还会提供 `hbg-life-simulation-<tag>.zip`、`hbg-life-simulation-<tag>.tar.gz` 和 `SHA256SUMS.txt` 三个附件。校验文件只覆盖这两个具名附件，不覆盖 GitHub 自动显示的“Source code”下载。使用具名压缩包前应先核验 SHA-256；直接克隆不可变标签仍是最简单的安装方式。

## 降低 C 盘占用

Windows 用户可用 `HBG_HOME` 或 `--install-root` 把本 Skill 管理的运行状态、缓存和可选运行环境放到其他盘；项目、临时文件和渲染结果也应单独指定到数据盘。示例：

```powershell
$env:HBG_HOME = 'E:\HBG'
$env:TEMP = 'E:\HBG\temp'
$env:TMP = 'E:\HBG\temp'
$env:NPM_CONFIG_CACHE = 'E:\HBG\cache\npm'
.\doctor.ps1 -InstallRoot 'E:\HBG'
.\install.ps1 -InstallRoot 'E:\HBG' -Yes
```

本 Skill 不会搬动或删除已有 HyperFrames。若复用外部 HyperFrames，还应按该安装方式配置它自己的浏览器、帧缓存和字体缓存路径。详见 [依赖说明](docs/DEPENDENCIES.md)。

## 推荐使用提示

```text
请使用 $hbg-life-simulation 和 HyperFrames 制作一条人生副本视频。
先完整保存原文，生成定稿剧本并把全文、修正记录、章节和预计时长发给我。
没有收到我的“剧本通过”，不要生成语音、锚点、分镜或图片。
剧本通过后先生成主角锚点并等我确认；锚点通过后再批量生成场景。
完成后运行 HyperFrames check 和抽帧检查并启动 Studio。
没有收到我的“预览通过”，不要最终渲染。
所有项目、缓存、临时文件和渲染结果尽量放到指定数据盘。
```

## 必须经过的确认门

```mermaid
flowchart LR
    A["用户原文"] --> B["完整定稿剧本"]
    B --> C{"用户明确：剧本通过"}
    C --> D["记录 SCRIPT.md SHA-256"]
    D --> E["主角锚点"]
    E --> F{"锚点通过"}
    F --> G["语音、分镜和场景素材"]
    G --> H["开头样片"]
    H --> I{"开头通过"}
    I --> J["HyperFrames check + Studio"]
    J --> K{"预览通过"}
    K --> L["最终 MP4 + 编码后 QA"]
```

剧本批准文件只是对文件完整性的本地标记，不是登录认证、数字签名或对回复者身份的证明。Agent 必须先在对话里实际收到用户的明确批准，才可以执行记录命令。详情见 [剧本确认机制](docs/SCRIPT_APPROVAL.md)。

## 项目核心文件

```text
project/
|-- SCRIPT_SOURCE.md       # 用户原文，保持不变
|-- PROJECT_SPEC.json      # 标题、章节、修正、语音、开头与音频路径
|-- SCRIPT.md              # 展示给用户确认的完整定稿剧本
|-- SCRIPT_APPROVAL.json   # 与当前剧本 SHA-256 绑定的批准记录
|-- CHARACTERS.md          # 主角和配角不可变身份规则
|-- STORYBOARD_BASE.json   # 语义分镜计划
|-- STORYBOARD.json        # 按真实音频对齐的全局时间线
|-- HBG_STYLE.json         # 横竖屏、字幕、开头和音频样式唯一来源
|-- audio_meta.json        # 实际语音时长、字幕和章节时间
|-- assets/                # 项目本地媒体
|-- qa/                    # 抽帧、探测和质检记录
`-- renders/               # 带版本号的最终 MP4
```

## 联网与隐私

- Edge TTS 会把旁白文本发送到语音服务，并下载语音和字幕结果。
- ImageGen 或兼容 Images API 会把生成提示词和所附参考图发送到相应服务。
- HyperFrames 本身是外部依赖；其发布、云渲染或遥测行为由使用者选择和其项目政策决定。
- 不要处理未经授权的个人隐私、商业秘密或高度敏感内容。API Key 只能通过环境变量或安全凭据存储提供，不能提交到仓库。
- 仓库禁止提交用户故事、生成图片、音频、BGM、视频、QA 帧、会话日志、模型权重和本地缓存。

详情见 [安全与隐私](docs/SECURITY_PRIVACY.md)。

## 文档导航

- [安装、更新与卸载](docs/INSTALLATION.md)
- [完整制作流程](docs/WORKFLOW.md)
- [剧本确认机制](docs/SCRIPT_APPROVAL.md)
- [依赖、复用和许可](docs/DEPENDENCIES.md)
- [故障排查](docs/TROUBLESHOOTING.md)
- [安全与隐私](docs/SECURITY_PRIVACY.md)
- [参与贡献](CONTRIBUTING.md)

## 许可证

本 Skill 的原创代码和文档使用 MIT License。HyperFrames 是外部项目，使用 Apache License 2.0；FFmpeg、Edge TTS、GSAP 及其他组件各自保留原许可证和服务条款。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
