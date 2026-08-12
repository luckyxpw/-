# 故障排查

## doctor 把可选依赖标为缺失

Docker、Whisper、Kokoro TTS 和 MusicGen 不属于基础人生副本流程的必需项。只要必需依赖通过，可忽略 `optional-missing`。不要为了让列表全绿而安装数 GB 的模型或容器运行时。

## 已安装 HyperFrames，但检测不到

先在同一终端运行：

```bash
hyperframes --version
hyperframes doctor --json
```

如果命令只在特定路径可用，设置 `HYPERFRAMES_BIN` 为实际可执行文件，重新打开终端并运行 HBG doctor。Windows 的 `.cmd` 包装器应使用完整路径。检测到版本不兼容时不要覆盖现有安装，可显式选择另一个兼容路径或创建隔离的托管安装。

## Windows 找不到 `python3`

Windows 常见命令是 `py -3` 或 `python`。doctor 会依次检查 `py -3`、`python`、`python3` 并记录启动参数。确认：

```powershell
py -3 -c "import sys; print(sys.executable)"
py -3 -m edge_tts --help
```

只有 `edge-tts` 缺失时，优先使用本项目的数据盘托管 venv，不要修改系统 Python 环境。

## `.sh` 在 Windows 无法运行

Windows 请使用同名 `.ps1` 安装包装器和 Node `.mjs` 视频助手；制作流程不要求 Git Bash。`.sh` 只用于 macOS/Linux 或用户已选择的 Bash 环境。路径包含空格或中文时必须加引号，不要在 PowerShell 中直接执行 Bash 语法。

## 剧本批准后构建仍失败

检查：

```bash
node scripts/record_script_approval.mjs PROJECT_DIR --user-confirmed
```

该命令只能在用户已经明确批准完整剧本后运行。若报哈希不一致，说明 `SCRIPT.md` 的字节在批准后发生变化，包括 CRLF/LF 转换。重新向用户展示完整当前剧本，重新取得批准，再生成新记录。不要手工改 JSON 哈希。

## Edge TTS 失败或无字幕

1. 确认 Python 解释器和 `python -m edge_tts --help` 可用。
2. 检查网络、代理、系统时间和服务可用性。
3. 检查语音名称、速率和音高格式。
4. 删除的只能是本次失败产生的空文件；不要删除已有有效旁白。
5. 重试后用 FFprobe 检查实际时长，并保留 VTT 作为时间轴来源。

不要把故事全文或 API 凭据贴到公共 Issue。

## ImageGen 不可用

ImageGen 是 Agent/服务能力，而不是简单的 npm 或 pip 依赖。确认当前 Agent 是否提供图像生成工具，或用户是否明确选择了兼容 Images API。不得未经同意安装代理、读取浏览器会话或复用其他账户令牌。

## C 盘空间仍在增长

检查以下位置是否仍使用默认路径：

- `TEMP`、`TMP`；
- `NPM_CONFIG_CACHE`；
- Python venv 和 pip 缓存；
- HyperFrames 浏览器、帧缓存和字体缓存；
- 项目 `assets/`、`qa/`、`renders/`；
- 未完成渲染的 `work-*` 或 `ffmpeg-work-*`。

只删除已确认没有对应进程的精确临时工作目录。不要递归删除未知路径，也不要删除源素材或已完成 MP4。

## HyperFrames check 通过但成品有问题

`check` 不能替代编码后 QA。对最终 MP4 运行 `node scripts/verify_final_video.mjs`，检查 FFprobe、黑帧、静音、响度和关键抽帧。字幕背景、音频混合、硬件编码色彩和首尾帧都必须以最终文件为准。

## 渲染提示磁盘不足或超时

- 先执行长片 preflight，保留足够空间。
- 使用新版本文件名，不覆盖已验证文件。
- `ENOSPC` 后确认没有活动渲染进程，再处理准确的残留工作目录。
- 编码超时时不要反复重新抓取同一时间线；保留分块编码并适当提高 FFmpeg 超时。
- 低磁盘回退只改变渲染传输方式，不应改变时序、字幕、运动或混音。

## 字体或中文显示异常

确保系统存在 `HBG_STYLE.json` 配置的中文字体，并在目标操作系统抽帧检查。字体替换可能改变字幕宽度和换行，不要只在一个平台验证。
