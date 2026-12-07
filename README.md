# Agent CLI Sessions

Go 实现的本地 Agent CLI 会话管理面板（零第三方依赖、单文件可执行程序），统一管理 **Codex**、**Antigravity (`agy`)**、**Pi (`pi`)** 与 **Claude Code (`claude`)** 的本地会话。

## 主要特性

- **目录驱动 & 聚合视图**：以工作目录卡片组织会话，支持「全部」聚合与各 Agent 独立 Tab 切换，一眼查看各目录会话数与活跃状态。
- **快速继续 & 多模型启动**：悬停目录卡片即可一键继续最近会话或启动不同 Agent；目录弹窗内平铺所有配置的启动入口，方便按任务切换模型。
- **轻量会话管理**：支持按需展开对话预览、双击标题原地重命名、派生/子会话关联标识，以及「时间倒序 / 已归档」列表的多选批量归档与删除。
- **未安装引导与按需启用**：可通过 `enabledAgents` 控制显示的 CLI；已启用但未安装的 CLI 会直接展示安装命令。
- **iTerm2 窗口组织 & 多套配色**：macOS 上支持 iTerm2 新建窗口 / 当前窗口新标签页 / 按工作目录组织窗口；内置活力暖橙、极简靛蓝、冰川海蓝三套浅色/深色主题。

## 安装与升级

### 1. 一键脚本（推荐，无需 Go 环境）

**macOS（Apple Silicon / Intel）**：

```sh
curl -fsSL https://raw.githubusercontent.com/spinachx64/agent-cli-sessions/main/install.sh | sh
```

默认安装到 `~/.local/bin/agent-cli-sessions`（可通过 `INSTALL_DIR` 或 `VERSION=v0.1.0` 覆盖）。

**Windows（PowerShell，amd64 / arm64）**：

```powershell
irm https://raw.githubusercontent.com/spinachx64/agent-cli-sessions/main/install.ps1 | iex
```

默认安装到 `%LOCALAPPDATA%\agent-cli-sessions\bin\agent-cli-sessions.exe` 并自动加入用户 `PATH`。

> **升级**：重新执行上面的安装命令即可覆盖升级到最新 Release。

### 2. 使用 Go 安装

需要 Go 1.22+：

```sh
go install github.com/spinachx64/agent-cli-sessions@latest
```

### 3. 手动下载预编译包 / 从源码运行

- 从 [GitHub Releases](https://github.com/spinachx64/agent-cli-sessions/releases) 下载对应平台的 `.tar.gz` / `.zip` 压缩包，解压后直接运行。
- 或克隆仓库后在源码目录执行 `go run .`。

## 启动与后台管理

前台运行：

```sh
agent-cli-sessions
```

后台守护模式运行与维护：

```sh
agent-cli-sessions -open     # 在浏览器打开面板（若未启动则自动后台启动）
agent-cli-sessions -d        # 后台启动（等同 -daemon）
agent-cli-sessions -status   # 查看运行状态、访问地址与日志路径
agent-cli-sessions -stop     # 停止后台服务
```

在浏览器打开终端打印的地址（默认 `http://127.0.0.1:8787`）。常用参数：

- `-open`：直接用默认浏览器打开当前运行中的地址（忘记端口时直接运行即可；未运行时自动后台启动）
- `-d` / `-daemon`：后台运行，日志写入配置目录的 `server.log`
- `-stop`：停止后台运行的服务
- `-status`：查看后台服务运行状态
- `-port 0`：自动选择空闲端口
- `-codex /path/to/codex`：指定 Codex CLI 路径
- `-agy /path/to/agy`：指定 Antigravity CLI 路径
- `-pi /path/to/pi`：指定 Pi CLI 路径
- `-claude /path/to/claude`：指定 Claude Code CLI 路径
- `-config /path/to/config.json`：指定自定义配置文件路径
- `-version`：打印当前版本号

## 自定义配置（可选）

不提供配置文件时开箱使用通用默认命令（`codex`、`agy`、`pi`、`claude`）。如需控制显示的 Agent、绑定本机 shell alias、设置默认终端 / iTerm2 打开位置或常用目录，可将 [config.example.json](config.example.json) 复制为 `./config.json` 或 `~/.config/agent-cli-sessions/config.json`。

完整字段参考与示例见 [docs/configuration.md](docs/configuration.md)。

## 平台兼容与说明

- **macOS**：支持 iTerm2（新建窗口 / 当前窗口新标签页 / 按工作目录组织窗口）与系统默认终端（Terminal.app），支持原生文件夹选择器与 Finder 打开。
- **Windows**：支持 Windows Terminal（`wt`，默认优先）、PowerShell 与命令提示符（CMD），支持原生文件夹选择器与资源管理器打开。配置文件可放在 `./config.json` 或 `%APPDATA%\agent-cli-sessions\config.json`（若使用 Antigravity 会话读取，需确保 `sqlite3` 在 PATH 中，可通过 `winget install SQLite.SQLite` 安装）。
- Web 服务仅监听 IPv4 回环地址 `127.0.0.1`。前端静态资源通过 `embed` 打包进单个可执行文件，可通过 `GOOS=windows GOARCH=amd64 go build -o agent-cli-sessions.exe .` 交叉编译 Windows 版本。
