<div align="center">

<img src="./docs/assets/hero-banner.svg" alt="DotSay Windows — 按下快捷键说大白话，自动改写成土豆姐级专业编程提示词" width="100%" />

<br />

[![Build and Release Windows](https://github.com/carrydonald091-bot/DotSay-Windows/actions/workflows/release-windows.yml/badge.svg)](https://github.com/carrydonald091-bot/DotSay-Windows/actions/workflows/release-windows.yml)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6?style=flat-square&logo=windows)
![Stack](https://img.shields.io/badge/Stack-Electron%2033%20%2B%20TypeScript-3178C6?style=flat-square&logo=typescript)
![Poteto](https://img.shields.io/badge/Skill-poteto--distilled%20Mode%20A-F59E0B?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)

**面向在 Windows 上高频使用 Cursor、Claude Code、Antigravity 的开发者：按下全局快捷键开口说大白话，自动识别意图并改写成带基线、护栏和实证要求的高质量编程提示词，直接粘贴回当前输入框。**

[下载 Windows 版](https://github.com/carrydonald091-bot/DotSay-Windows/releases) · [查看实测效果](#-界面实拍与真实改写对比) · [3 步快速上手](#-3-步快速上手) · [核心特性](#-为什么值得用) · [使用场景](#-高频使用场景)

</div>

---

## 为什么做这个工具？

用 AI 写代码时，卡住效率的往往不是模型不够强，而是**打字写清楚上下文、约束条件和验收标准太慢**——随口一说又容易太模糊，导致 AI 乱改文件、跳过测试、拿「编译通过」冒充完成。

**DotSay Windows** 将 macOS 原生版 DotSay 的「土豆姐（[`poteto-distilled`](https://github.com/DeaglePC/poteto-distilled)）」提示词工程方法论与**两级诚实自动路由**完整移植为 Windows 桌面托盘应用：

- **直接说话，不用先挑模式**：默认「土豆姐 · 智能自动」，根据口语意图与当前前台软件自动匹配最合适的改写模式。
- **不装懂、不静默兜底**：意图模糊或模型未返回有效路由头时，明确提示低置信原因，不拿默认输出冒充选对。
- **本地隐私优先**：支持本机 `Ollama` / `LM Studio`（免 API Key）与本地 `Whisper`，也可接入 Kimi、DeepSeek、阿里云百炼、火山引擎等 OpenAI 兼容接口。

---

## 界面实拍与真实改写对比

### 桌面主界面（方向 B · 7 模式平铺 + 热更新 Skill 状态）

<img src="./docs/screenshots/app-poteto-modes.png" alt="DotSay Windows 桌面主界面实拍" width="100%" />

> **素材透明说明**：上图为当前代码库通过 Electron 实际启动渲染抓取的未修饰主界面（可见 `poteto-distilled` Mode A 切片已加载 `9,792` 字符、7 模式平铺卡片、温度/上限/低置信策略与「现场试改」面板）。由于当前开发宿主机为 macOS，**Windows 10/11 真机系统托盘菜单与 `Ctrl+V` 自动粘贴录屏（GIF/视频）暂缺**，将在 Windows 真机实测后补充，不使用假图或合成动图替代。

### 真实实测：`智能自动` 4 类口语 → 结构化编程提示词

以下 4 组结果均来自本仓库 `src/core/rewritePipeline.ts` 接入 **Kimi K3.2 Flash** 的真实端到端运行输出（非手写文案）：

<details open>
<summary><strong>1. 性能 / 架构攻坚 → 命中 <code>自动→100x</code>（high · 3.56s）</strong></summary>

- **口语原话**：`把这个项目的打包速度提到极致，先测当前基线耗时，不准改坏任何既有测试`
- **自动改写并粘贴**：
  > 把本项目的打包速度做到极致。先测量并记录当前打包基线耗时，再基于 profiling 找出真实瓶颈并优化；既有测试只读，禁止删除、修改或跳过。用同一环境做至少 5 轮交替 A/B 测试，给出前后耗时中位数、区间、加速比和端到端产物正确性验证的真实命令输出。若达不到极致提速，如实报告已证实的物理或架构上限，不得编数字、不得虚报完成。

</details>

<details open>
<summary><strong>2. 复杂想法先对齐 → 命中 <code>自动→对齐</code>（high · 4.09s）</strong></summary>

- **口语原话**：`先别急着改代码，用大白话复述一下你的方案，如果有不确定只问我一个关键问题`
- **自动改写并粘贴**：
  > 先别改任何代码。先用大白话、用你自己的话复述一遍你的理解和方案，包括我的真实目标和核心问题。如果有不确定的地方，只问我 1 个最关键的问题，等我确认后再动手。

</details>

<details>
<summary><strong>3. 明确指令去废话 → 命中 <code>自动→直出</code>（high · 4.81s）</strong></summary>

- **口语原话**：`直接帮我把 README 里的安装步骤补全并把脚本加上执行权限，别反问`
- **自动改写并粘贴**：
  > 补全 README 中的安装步骤，并为相关脚本添加执行权限（`chmod +x`）。直接执行，不要反问；完成后用命令输出证明权限已生效。

</details>

<details>
<summary><strong>4. 模糊体验重框 → 命中 <code>自动→重框</code>（high · 4.90s）</strong></summary>

- **口语原话**：`这个登录页面感觉交互怪怪的，用户老是点错，帮我弄顺一点`
- **自动改写并粘贴**：
  > 优化登录页的交互流程与表单可用性，定位导致用户误点的具体环节（如点击目标、视觉层级、焦点顺序、反馈时机），用专业 UX 标准把它改顺，不做无关视觉重设计。完成判据：常见登录与纠错路径能顺畅走通，误点诱因消除，既有测试全绿。be empirical，附改动前后交互流程说明与真实页面截图或操作录屏作为证据。

</details>

---

## 工作原理（4 步闭环）

<img src="./docs/assets/pipeline-architecture.svg" alt="DotSay Windows 4 步闭环工作原理图" width="100%" />

---

## 为什么值得用

### 1. 两级诚实自动路由 + 方向 B 7 模式平铺
- **Stage 1 零耗时本地预判**（`src/core/potetoAutoRouter.ts`）：毫秒级拦截空文本与纯语气词（不浪费 LLM 调用）、识别「原样转写：」等口令直出原文、检测前台软件为 **微信 / QQ / 飞书 / 钉钉 / Telegram / 记事本** 时自动切换为「日常 · 轻度纠错」。
- **Stage 2 单次联合路由与改写**：一次 LLM 请求同时产出 `[[POTETO_ROUTE mode=... confidence=...]]` 路由头与清洗后的纯正文；遇到低置信或模型漏写标签时**显式提示警告**，可选「提醒后按推荐输出」或「保守保留原文」。
- **托盘一键直达 7 模式**：`智能自动` / `需求重框` / `100x 护栏` / `先对齐不改码` / `直接执行` / `日常 · 轻度纠错` / `纯原文转写`，无多层子菜单。

### 2. `poteto-distilled` Mode A 严格切片 + 热更新
- 仅注入 `SKILL.md` 的定位原则、模式 A 与模式 A 自检，加上 `references/prompt-patterns.md` 的 12 模板 / 24 原则 / 40 专业词 / 14 踩坑（实测共 `9,792` 字符），**严格剥离模式 B（X 推文）与模式 C（Agent 管理）**，避免污染上下文。
- 支持四级加载优先级：`自定义目录` → `%APPDATA%\DotSay-Windows\skills\poteto-distilled\`（首次自动播种且不覆盖用户修改，支持 `mtime` 热重载）→ 内置资源 → 内嵌兜底。

### 3. 本地免 Key + 多模型 Failover + 安全护栏
- 内置 7 类供应商预设：`Ollama`（`http://127.0.0.1:11434/v1`）、`LM Studio`（`http://127.0.0.1:1234/v1`）、`Kimi (Moonshot)`、`阿里云百炼`、`火山引擎`、`DeepSeek`、`自定义 OpenAI 兼容`。
- **安全与稳定性细节**：外网接口强制 HTTPS，仅对本机回环（`127.0.0.1` / `localhost` / `::1`）放行 HTTP 与免 Key；针对 Kimi K3 等固定温度模型自动省略 `temperature` 参数并支持参数回退重试；失败日志自动脱敏密钥；多配置按序自动 Failover。

### 4. Windows 原生粘贴与剪贴板防丢保护
- **双全局热键**：主快捷键 `Alt+Space`（转写 + 改写）与备用快捷键 `Alt+Shift+Space`（仅原文转写），可自定义。
- **防丢剪贴板**：粘贴前备份原剪贴板内容，触发 Win32 `Ctrl+V` 后延迟 `80–1200ms`（默认 `250ms`）自动恢复；若期间用户手动复制了新内容，则保留用户新内容不覆盖。
- **终端防误执行**：识别 `WindowsTerminal.exe` / `pwsh.exe` / `powershell.exe` / `cmd.exe`，支持「土豆姐保留换行、日常拍平」「始终单行」「终端仅复制」三种策略，并过滤 ESC 与控制字符。

---

## 高频使用场景

| 场景 | 你的做法 | DotSay Windows 自动完成的动作 |
| --- | --- | --- |
| **Vibe Coding 提需求** | 在 Cursor / Claude Code / Antigravity 按 `Alt+Space` 口述模糊想法 | 自动重框为带目标、范围边界与验收证据的工程提示词并粘贴 |
| **性能 / 构建攻坚** | 口述「把打包提到极致，别改坏测试」 | 命中 `100x 护栏`，补齐基线测量、profiling、只读测试与 A/B 实证要求 |
| **高风险重构前防乱改** | 口述「先别改代码，说说你的方案」 | 命中 `先对齐不改码`，强制 AI 先复述目标与边界、只问 1 个关键问题 |
| **切到微信 / 飞书 / 记事本** | 忘记切模式，直接按 `Alt+Space` 说话 | 前台进程识别自动降级为「日常 · 轻度纠错」，只去语气词和错别字 |
| **只要纯转写原文** | 按 `Alt+Shift+Space` | 跳过 LLM 改写，直接输出 Whisper 转写文本 |

---

## 3 步快速上手

### 方式 A：直接下载 Windows x64 预构建包（推荐）

1. 前往 [**GitHub Releases**](https://github.com/carrydonald091-bot/DotSay-Windows/releases) 下载 `DotSay-Windows-0.1.0-win.zip`（或 Windows CI 构建的 NSIS 安装包 `.exe`）。
2. 解压后双击 `DotSay-Windows.exe` 启动，应用常驻系统托盘（右键托盘可随时切换 7 个模式或打开设置）。
3. 在「土豆姐与模型」页配置任意一项 LLM（本地启动 Ollama 免 Key，或填入 Kimi / DeepSeek API Key）与语音识别接口（本地 Whisper HTTP Server / `whisper-cli.exe` / 云端兼容接口），点击 **「试改一句」** 确认连通后，按 `Alt+Space` 即可开始使用。

### 方式 B：从源码本地运行与构建

需要 Node.js 22+：

```bash
# 1. 克隆并安装依赖
git clone https://github.com/carrydonald091-bot/DotSay-Windows.git
cd DotSay-Windows
npm install

# 2. 类型检查与单元测试（10 项全量覆盖 Mode A 切片、自动路由、安全白名单与粘贴逻辑）
npm run typecheck
npm test

# 3. 本地启动桌面应用
npm start

# 4. 打包 Windows x64 免安装 ZIP（macOS / Windows 均可运行）
npm run build:win:zip

# 5. 在 Windows 上打包完整 NSIS 安装包 (.exe) + 便携版 (.exe) + ZIP
npm run build:win
```

---

## 项目结构速览

```text
DotSay-Windows/
├── src/core/
│   ├── potetoSkillLoader.ts    # Mode A 严格切片、四级路径优先级与 mtime 热重载
│   ├── potetoAutoRouter.ts     # Stage 1 预路由 + Stage 2 严格路由头解析与输出清洗
│   ├── potetoPromptBuilder.ts  # 5 种土豆姐模式独立 Prompt 构建与个人术语表注入
│   ├── rewritePipeline.ts      # 统一改写编排管道（含应用感知与诚实低置信降级）
│   ├── llmClient.ts            # 多模型 Failover、Kimi K3 温度适配、参数回退重试
│   ├── asrClient.ts            # Whisper HTTP / whisper-cli.exe 语音识别故障转移
│   ├── networkSecurity.ts      # 外网强制 HTTPS、回环白名单与密钥日志脱敏
│   ├── config.ts               # 7 模式定义、供应商预设、Windows 聊天/终端进程表
│   └── stores.ts               # 0600 权限原子化配置、历史对比与诊断日志存储
├── src/platform/windowsBridge.ts # Win32 前台进程识别、Ctrl+V 模拟粘贴与剪贴板恢复
├── src/main/index.ts           # Electron 系统托盘、双热键、悬浮 HUD 与 IPC 桥接
├── src/renderer/               # 暗色 4 标签设置界面、现场试改与 16kHz WAV 录音器
├── resources/skills/poteto-distilled/ # 内置 SKILL.md 与 references/prompt-patterns.md
├── test/poteto.test.ts         # Node 内置测试套件（10 项核心与回环 E2E 测试）
└── .github/workflows/release-windows.yml # windows-latest 自动测试与 Release 打包
```

---

## 支持与参与

如果你平时也在 Windows 上使用 Cursor、Claude Code 或 Antigravity，且这套「按快捷键说大白话 → 自动路由成高质量提示词并粘贴」的工作流确实帮你省下了反复调教 AI 的时间：

- 点亮右上角 **Star**，方便后续在 [Releases](https://github.com/carrydonald091-bot/DotSay-Windows/releases) 跟踪 Windows 真机实测更新与安装包发布；
- 欢迎通过 [Issues](https://github.com/carrydonald091-bot/DotSay-Windows/issues) 反馈你在 Windows 10/11 上的真机适配问题（如特定编辑器粘贴延迟、第三方输入法热键冲突、本地 Whisper 配置需求）或提交 PR。

许可证：[MIT](./LICENSE)
