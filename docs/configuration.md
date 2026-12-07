# 配置文件说明

`agent-cli-sessions` 无需配置文件即可开箱运行（默认启用 `codex`、`agy`、`pi`、`claude` 四个 Agent 及标准命令）。如需自定义本机 shell alias、控制显示的 Agent、指定默认终端或常用目录，可创建 `config.json`。

## 查找顺序

程序启动时按以下优先级查找配置文件，命中第一个即加载：

1. 启动参数 `-config /path/to/config.json`
2. 当前工作目录下的 `./config.json`（已被 `.gitignore` 忽略）
3. 用户配置目录：
   - **macOS**：`~/Library/Application Support/agent-cli-sessions/config.json` 或 `~/.config/agent-cli-sessions/config.json`
   - **Windows**：`%APPDATA%\agent-cli-sessions\config.json` 或 `%USERPROFILE%\.config\agent-cli-sessions\config.json`

可直接复制仓库根目录的 [config.example.json](../config.example.json) 作为起点。

---

## 顶层字段参考

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `enabledAgents` | `string[]` | `["codex", "agy", "pi", "claude"]` | 启用哪些 CLI 标签。删除某项后，对应 Tab、聚合数据与快捷启动按钮均不会加载。 |
| `defaultTerminal` | `string` | macOS: `"terminal"`<br>Windows: `"wt"` 或 `"powershell"` | 默认打开的终端应用。macOS 可选 `"terminal"` / `"iterm2"`；Windows 可选 `"wt"` / `"powershell"` / `"cmd"`。在网页设置栏切换后由浏览器本地记忆覆盖。 |
| `itermMode` | `string` | `"window"` | 仅 macOS + iTerm2 生效：`"window"`（新建窗口）、`"tab"`（当前窗口新标签页）、`"by-directory"`（按工作目录组织窗口）。 |
| `maxPinned` | `number` | `8` | 允许同时置顶的最大数量上限（置顶卡片与会话均按时间倒序排在最前）。 |
| `launchers` | `Launcher[]` | 已启用 Agent 的默认命令 | 目录卡片悬停、目录弹窗与「新目录启动」中的快捷启动器列表。按 `brand` 与默认配置合并：未配置的已启用品牌会自动保留默认启动器。 |
| `resumeCommands` | `object` | `{ codex: "codex", agy: "agy", pi: "pi", claude: "claude" }` | 点击「继续」恢复已有会话时实际执行的命令或 shell alias。 |
| `favoriteDirectories` | `FavoriteDir[]` | `[]` | 「新目录启动」弹窗中的常用目录快捷标签，路径支持 `~/`（或 Windows `~\`）。 |

---

## 字段详情

### `launchers`

每一项定义一个启动按钮：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 唯一标识，如 `"codex-work"` |
| `label` | 否 | 按钮显示名称，默认同 `id` |
| `sub` | 否 | 副标题说明（如 `"work profile"`） |
| `brand` | 是 | 所属品牌图标，可选 `"codex"` / `"agy"` / `"pi"` / `"claude"` |
| `tag` | 否 | 卡片纯图标按钮右下角的极小角标（如 `"1"` / `"2"`），用于区分同品牌多入口 |
| `command` | 是 | 实际执行的命令或本机 shell alias（macOS 在交互式 zsh 中展开） |

### `resumeCommands`

| 字段 | 说明 |
|---|---|
| `codex` | 恢复 Codex 会话的默认命令或 alias（会追加 `resume -C <cwd> -- <id>`） |
| `codexByProvider` | 按 Codex 会话的 `modelProvider` 映射不同命令/alias，例如 `{"openai": "codex1", "work": "codex-work"}` |
| `agy` | 恢复 Antigravity 会话的命令或 alias（会追加 `--resume <id>`） |
| `pi` | 恢复 Pi 会话的命令或 alias（会追加 `--session <path>`） |
| `claude` | 恢复 Claude Code 会话的命令或 alias（会追加 `--resume <id>`） |

### `favoriteDirectories`

| 字段 | 必填 | 说明 |
|---|---|---|
| `label` | 否 | 快捷按钮名称，省略时取目录名 |
| `path` | 是 | 绝对路径或以 `~/` 开头的路径 |

---

## 常见配置示例

### 1. 只启用部分 Agent

```json
{
  "enabledAgents": ["codex", "claude"]
}
```

### 2. 使用本机 alias（如多账号 / 自动代理 / YOLO 模式）

在 `~/.zshrc` 中已有 alias 时，直接填入 alias 名即可：

```json
{
  "enabledAgents": ["codex", "agy", "pi", "claude"],
  "defaultTerminal": "iterm2",
  "itermMode": "by-directory",
  "launchers": [
    { "id": "codex-personal", "label": "codex-p", "sub": "openai", "brand": "codex", "tag": "1", "command": "codex-p" },
    { "id": "codex-work", "label": "codex-w", "sub": "work", "brand": "codex", "tag": "2", "command": "codex-w" },
    { "id": "agy-fast", "label": "agy", "sub": "auto", "brand": "agy", "command": "agy-fast" }
  ],
  "resumeCommands": {
    "codex": "codex-personal",
    "codexByProvider": {
      "openai": "codex-p",
      "work": "codex-w"
    },
    "agy": "agy-fast"
  },
  "favoriteDirectories": [
    { "label": "repo", "path": "~/repo" },
    { "label": "docs", "path": "~/Documents" }
  ]
}
```

> 未单独配置 `pi` 和 `claude` 时，只要它们仍在 `enabledAgents` 中，会自动保留默认的 `pi` / `claude` 启动器与恢复命令。
