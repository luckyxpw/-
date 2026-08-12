# Contributing

感谢参与改进 HBG Life Simulation。提交应保持工作流可重复、确认门不可绕过，并避免把真实用户素材带入公共历史。

## 开始之前

1. Fork 仓库并从 `main` 创建小范围分支。
2. 使用 Node.js 22 或 24，并准备 Bash。涉及媒体测试时还需 FFmpeg/FFprobe。
3. 不使用真实 API Key、用户故事、照片、声音或生成成片作为测试夹具。
4. 修改行为时同步更新中文文档和必要的英文入口。

## 本地检查

```bash
npm run check:syntax
npm run test:approval
npm run test:integrity
```

安装器变更还必须在 Windows、macOS 和 Linux 验证：

- doctor 只读；
- dry-run 零写入、零下载；
- 已有兼容 HyperFrames 时复用且不调用安装命令；
- 第二次运行继续复用兼容依赖，Skill 更新前建立备份并通过 staging 替换；
- staging、语法检查或替换失败时旧版本保持可用；
- 卸载不删除复用依赖和用户项目；
- 含空格和中文的路径可用。

## 剧本批准门测试

必须覆盖：

- 没有 `SCRIPT_APPROVAL.json` 时后续构建失败；
- 缺少 `--user-confirmed` 时不写入记录并以非零状态退出；
- 明确测试批准后哈希与文件完全匹配；
- 修改一个字节或改变行尾后后续构建失败；
- 重新批准后恢复通过；
- 非法 JSON、错误状态和错误哈希 fail closed。

测试可以在临时夹具中模拟用户批准，但产品代码或示例不得自动批准真实项目。

## 编码与文档约定

- JavaScript 使用 ESM `.mjs` 和 Node 内置 API，避免无必要依赖。
- Shell 脚本以 Bash 为目标，并通过 `bash -n` 和 ShellCheck。
- 文本统一 UTF-8；`.sh`、`.mjs`、`.json`、`.yaml`、`.md` 使用 LF。
- 对路径始终加引号，测试空格、中文和 Windows 盘符。
- 不硬编码个人路径、故事标题、API endpoint、角色或固定章节数。
- 文档命令必须对应仓库中真实存在的文件和参数。

## Pull Request 内容

说明问题、行为变化、测试结果、支持的平台及兼容性影响。新增依赖时说明下载量、运行时需求、许可证、是否联网、是否可选，并更新 `THIRD_PARTY_NOTICES.md`。

不要把格式化无关文件、生成资源、缓存或机器特定配置混入提交。
