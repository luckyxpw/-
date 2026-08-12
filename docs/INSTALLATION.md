# 安装、更新与卸载

## 设计目标

安装器遵循四条规则：先检测、优先复用、缺少才询问、只删除自己安装的文件。它不会因为安装本 Skill 就强制重装 HyperFrames，也不会默认安装 Docker、Whisper、Kokoro TTS 或 MusicGen。

## 安装前检查

先检出不可变版本标签，避免在审阅和执行之间拉取到变化的安装器：

```bash
git clone --branch v1.0.0 --depth 1 https://github.com/luckyxpw/-.git hbg-life-simulation
cd hbg-life-simulation
```

`doctor` 是只读命令：不创建或修改文件、不安装依赖、不运行遥测，也不发起网络版本更新检查。默认的人类可读输出和 JSON 输出都会脱敏，只报告依赖状态、版本和非敏感来源类别，不打印用户主目录、私有环境变量、凭据或完整本机路径。建议先执行：

```powershell
# Windows PowerShell
.\doctor.ps1
.\doctor.ps1 -Json
```

```bash
# macOS / Linux / Git Bash
./doctor.sh
./doctor.sh --json
```

只有在本机排障且不会分享输出时，才使用 `--show-paths` / `-ShowPaths` 查看未脱敏路径。

检测结果分为：

| 状态 | 含义 | 安装器行为 |
|---|---|---|
| `reuse` | 已有兼容版本 | 记录路径并复用，不下载、不覆盖 |
| `missing-required` | 制作流程必需但不存在 | 列入安装或人工修复计划 |
| `incompatible` | 存在但版本不兼容 | 保留原安装，提示选择兼容版本 |
| `optional-missing` | 可选能力不存在 | 默认跳过，不影响基础安装 |
| `warning` | 内存、磁盘或网络风险 | 解释影响，由用户决定是否继续 |

`doctor` 的总体状态不应因为 Docker、Whisper、Kokoro TTS 或 MusicGen 未安装而失败。ImageGen 属于 Agent 或服务能力，无法通过普通本地软件包完整验证时，检测器只给出配置提示。

退出码约定：`0` 表示所有必需依赖可用，`1` 表示检测成功但仍有必需依赖缺失或不兼容，`2` 表示参数或检测过程本身出错。使用 `--json` 时，即使退出码为 `1`，标准输出仍是可解析的检测报告；自动化脚本应读取 `requiredMissing`，不要把它误判为 doctor 崩溃。

## 预演与确认

```powershell
.\install.ps1 -DryRun
.\install.ps1 -Yes
```

```bash
./install.sh --dry-run
./install.sh --yes
```

`--dry-run` / `-DryRun` 必须零写入、零下载。没有 `--yes` / `-Yes` 时，安装器只打印计划，不进行联网下载或文件修改。无人值守环境只能在已经审阅计划后显式使用确认参数。当前命令行采用“两步确认”：先运行计划命令，再由用户决定是否重新运行 `--yes`；它不会弹出交互式确认框。

## 安装位置

Skill 目标目录优先级：

1. 显式 `--target` / `-Target`。
2. Codex：`CODEX_HOME/skills`，否则 `~/.codex/skills`。
3. Claude Code：`~/.claude/skills`。

安装器自身的状态目录优先级：

1. 显式 `--install-root` / `-InstallRoot`。
2. `HBG_HOME`。
3. Windows：`%LOCALAPPDATA%\hbg-life-simulation`。
4. Unix：`${XDG_DATA_HOME:-~/.local/share}/hbg-life-simulation`。

可使用 `--agent codex|claude` 选择 Agent。安装清单保存在 `<installRoot>/install-manifest.json`，区分复用依赖与本项目管理的文件。

### Windows 放到非系统盘

```powershell
$env:HBG_HOME = 'E:\HBG'
New-Item -ItemType Directory -Force 'E:\HBG\temp', 'E:\HBG\cache\npm' | Out-Null
$env:TEMP = 'E:\HBG\temp'
$env:TMP = 'E:\HBG\temp'
$env:NPM_CONFIG_CACHE = 'E:\HBG\cache\npm'
.\install.ps1 -InstallRoot 'E:\HBG' -Yes
```

视频项目和渲染结果不属于 Skill 安装目录，应在发起制作时指定到 `E:\HBG\projects`、`E:\HBG\renders` 或其他数据盘。外部 HyperFrames 的浏览器和帧缓存也要按照它自己的文档单独配置。

## HyperFrames 复用规则

- 先检测 `HYPERFRAMES_BIN`、安装清单记录的路径和 `PATH`。
- 运行版本检查；满足兼容范围时直接使用。
- 已存在但不兼容时，不覆盖、不降级，也不删除。安装器应显示冲突原因和可选修复方案。
- 只有完全缺少且用户明确确认后，才允许创建由本项目管理的本地安装。
- 卸载本 Skill 时，复用的 HyperFrames 必须保留。

## 幂等、更新和回滚

安装器安装的是**当前本地仓库检出版本**，没有 `--version` 或 `--tag` 参数，也不会自行下载本仓库的 GitHub Release。正式使用时应先检出一个不可变的发布标签，再从该目录运行 installer：

```bash
git clone --branch <release-tag> --depth 1 https://github.com/luckyxpw/-.git hbg-life-simulation
cd hbg-life-simulation
./install.sh --dry-run
./install.sh --yes
```

安装时先把 Skill 文件复制到 skills 根目录下的 staging 目录，通过脚本语法检查后再替换目标目录；已有 Skill 会被保留为带时间戳的备份，替换失败时恢复。兼容依赖不会重复安装，但当前实现会重新安装或更新 Skill 本身，而不是返回 `unchanged`。用户项目和外部依赖不参与替换。

更新时先获取并检出目标发布标签，再运行：

```bash
./doctor.sh
./install.sh --dry-run
```

正式更新仍需显式确认。不要在生产环境长期固定到可变的 `main` 分支。推荐从 Git 仓库克隆带注释标签并在本地运行 installer。标签发布工作流还会生成 `hbg-life-simulation-<tag>.zip`、`hbg-life-simulation-<tag>.tar.gz` 和 `SHA256SUMS.txt` 三个附件；校验文件只覆盖这两个具名附件，不覆盖 GitHub 自动生成的 “Source code” 下载。通过压缩包安装时，应先按照校验文件验证 SHA-256。installer 不会替你下载或验证这些发布压缩包。

## 卸载

```powershell
.\uninstall.ps1 -DryRun
.\uninstall.ps1 -Yes
```

```bash
./uninstall.sh --dry-run
./uninstall.sh --yes
```

普通卸载删除当前 Skill，存在更新前备份时会恢复该备份，然后删除安装清单。它保留：

- 复用的 HyperFrames、Node.js、Python、FFmpeg 和 `edge-tts`；
- 用户项目、素材、缓存策略和渲染结果；
- 无法确认为本安装器创建的文件。

只有 `--purge-runtime` / `-PurgeRuntime` 才请求删除清单记录的整个 `installRoot`。执行前必须用 dry-run 检查准确路径。不要把用户项目、素材或成片放入 `installRoot`，否则 purge 会一并删除；复用依赖位于该目录之外，不会被删除。

## 手动安装

不使用安装器时，可只复制 Skill 所需文件：

```bash
mkdir -p ~/.codex/skills/hbg-life-simulation
cp SKILL.md ~/.codex/skills/hbg-life-simulation/
cp -R agents assets references scripts ~/.codex/skills/hbg-life-simulation/
```

手动安装不会配置依赖，也没有清单、自动更新或安全卸载能力。复制后应自行运行语法检查和 HyperFrames doctor。
