# DotSay Windows · 土豆姐语音提示词工具

将 macOS 原生版 DotSay 的「土豆姐（`DeaglePC/poteto-distilled`）」提示词改写与智能自动路由能力完整移植为 **Windows 10/11 桌面系统托盘应用框架**（Electron + TypeScript）。

## 完整保留的核心能力

1. **7 模式平铺托盘切换（方向 B）+ 两级诚实自动路由 (`PotetoAutoRouter`)**
   - `土豆姐 · 智能自动`（默认）：Stage 1 本地零耗时拦截空文本/纯语气词、识别「原样转写：」口令、识别 Windows 聊天软件（微信 / QQ / 飞书 / 钉钉 / 记事本等）自动切至轻度纠错；Stage 2 单次 LLM 联合输出 `[[POTETO_ROUTE ...]]` 路由头与正文，低置信或未返回标签时**显式提示**，绝不静默兜底冒充选对。
   - 完整保留 6 个手动模式：`需求重框` / `100x 护栏` / `先对齐不改码` / `直接执行` / `日常 · 轻度纠错` / `纯原文转写`。
2. **`poteto-distilled` Mode A 按需切片 + 热更新**
   - 仅加载 `SKILL.md`（定位原则 + 模式 A + 模式 A 自检）与 `references/prompt-patterns.md`（12 模板 / 24 原则 / 40 专业词 / 14 踩坑），严格隔离 X 推文（模式 B）和 Agent 管理（模式 C）。
   - 支持用户目录 `%APPDATA%\DotSay-Windows\skills\poteto-distilled\` 优先热加载 + 内置快照兜底。
3. **本地免 Key + 云端多模型 Failover**
   - 内置 `Ollama`（`http://127.0.0.1:11434/v1`）、`LM Studio`（`http://127.0.0.1:1234/v1`）、`Kimi (Moonshot)`（自动省略 K3 固定温度参数防 400 重试）、`阿里云百炼`、`火山引擎`、`DeepSeek`、`自定义 OpenAI 兼容`。
   - 外网强制 HTTPS，本地回环（`127.0.0.1` / `localhost` / `::1`）允许 HTTP 且免填 API Key。
4. **Windows 原生体验与防丢护栏**
   - 双全局快捷键（主快捷键 `Alt+Space` + 纯原文快捷键 `Alt+Shift+Space`）。
   - 零 C++ 编译依赖的 Windows WASAPI 16kHz 单声道 WAV 录音，支持本地 Whisper HTTP Server（`127.0.0.1:8178`）、本地 `whisper-cli.exe` 或云端 Whisper 兼容接口。
   - Win32 `GetForegroundWindow` 前台软件识别 + `Ctrl+V` 模拟粘贴 + 可调延迟剪贴板备份恢复（80–1200ms）+ Windows Terminal / PowerShell 多行策略 + 非抢焦点悬浮 HUD 胶囊。

## 本地开发与 Windows 打包

```bash
# 安装依赖
npm install

# 类型检查 + 单元测试
npm run typecheck
npm test

# 启动桌面应用
npm start

# 跨平台打包 Windows x64 免安装 ZIP（macOS / Windows 均可直接运行）
npm run build:win:zip

# 在 Windows 上打包完整 NSIS 安装包 (.exe) + 便携版 (.exe) + ZIP
npm run build:win
```

## 发布到你的 GitHub 仓库（自动触发 Windows CI 打包与 Release）

已内置 `.github/workflows/release-windows.yml`（在 GitHub `windows-latest` Runner 上跑单测并构建 `.exe` 安装包与 `.zip` 发布到 Releases）。在 GitHub 新建空仓库后执行：

```bash
./scripts/publish_to_github.sh https://github.com/<你的用户名>/DotSay-Windows.git v0.1.0
```
