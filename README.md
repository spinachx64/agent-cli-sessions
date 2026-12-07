# Agent CLI Sessions

Go 实现的本地 Agent CLI 会话面板，支持 **Codex**、**Antigravity (`agy`)**、**Pi (`pi`)** 与 **Claude Code (`claude`)** 会话的目录化浏览、聚合视图、快速恢复、按需预览、双击重命名与批量管理。

默认以工作目录卡片组织会话，点击卡片可查看并继续该目录的会话，或在同一目录直接切换其他 Agent 启动新会话。同时支持「时间倒序」与「已归档」列表视图、多选批量归档/删除、全文搜索（`⌘K` / `/`）与多套浅色/深色配色方案。

## 启动

需要 Go 1.22+。在本目录执行：

```sh
go run .
```

打开终端打印的地址，默认为 `http://127.0.0.1:8787`。常用启动参数：

- `-port 0`：自动选择空闲端口
- `-codex /path/to/codex`：指定 Codex CLI 路径（用于读取会话列表与预览）
- `-agy /path/to/agy`：指定 Antigravity CLI 路径（用于删除会话）
- `-config /path/to/config.json`：指定自定义配置文件路径

## 自定义配置（可选）

不提供配置文件时，面板开箱使用通用默认命令（`codex`、`agy`、`pi`、`claude`）。如需控制显示的 Agent、绑定本机 shell alias、设置默认终端 / iTerm2 打开位置或常用目录，可将 [config.example.json](config.example.json) 复制为 `./config.json` 或 `~/.config/agent-cli-sessions/config.json`。

完整字段说明与示例请见 [docs/configuration.md](docs/configuration.md)。

## 平台兼容与说明

- **macOS**：支持 iTerm2 与系统默认终端（Terminal.app），支持原生文件夹选择器与 Finder 打开。
- **Windows**：支持 Windows Terminal（`wt`，默认优先）、PowerShell 与命令提示符（CMD），支持原生文件夹选择器与资源管理器打开。配置文件可放在 `./config.json` 或 `%APPDATA%\agent-cli-sessions\config.json`（若使用 Antigravity 会话读取，需确保 `sqlite3` 在 PATH 中，可通过 `winget install SQLite.SQLite` 安装）。
- 可在右上角设置侧边栏中切换默认终端、配色方案与明暗模式。
- Web 服务仅监听 IPv4 回环地址 `127.0.0.1`。前端静态资源通过 `embed` 打包进单个可执行文件，可用 `go build .` 构建当前平台程序，或通过 `GOOS=windows GOARCH=amd64 go build -o agent-cli-sessions.exe .` 交叉编译 Windows 版本。
