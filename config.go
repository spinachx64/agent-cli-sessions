package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type launcherConfig struct {
	ID      string `json:"id"`
	Label   string `json:"label"`
	Sub     string `json:"sub,omitempty"`
	Brand   string `json:"brand"` // codex | agy | pi
	Tag     string `json:"tag,omitempty"`
	Command string `json:"command"`
}

type resumeCommandsConfig struct {
	Codex           string            `json:"codex,omitempty"`
	CodexByProvider map[string]string `json:"codexByProvider,omitempty"`
	Agy             string            `json:"agy,omitempty"`
	Pi              string            `json:"pi,omitempty"`
	Claude          string            `json:"claude,omitempty"`
}

type favoriteDir struct {
	Label string `json:"label"`
	Path  string `json:"path"`
}

type appConfig struct {
	EnabledAgents       []string             `json:"enabledAgents,omitempty"`
	DefaultTerminal     string               `json:"defaultTerminal,omitempty"`
	ITermMode           string               `json:"itermMode,omitempty"`
	MaxPinned           int                  `json:"maxPinned,omitempty"`
	Launchers           []launcherConfig     `json:"launchers"`
	ResumeCommands      resumeCommandsConfig `json:"resumeCommands"`
	FavoriteDirectories []favoriteDir        `json:"favoriteDirectories"`
}

type agentStatus struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Installed      bool   `json:"installed"`
	InstallCommand string `json:"installCommand"`
	DocsURL        string `json:"docsUrl,omitempty"`
}

type publicLauncher struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Sub   string `json:"sub,omitempty"`
	Brand string `json:"brand"`
	Tag   string `json:"tag,omitempty"`
}

type terminalOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type publicConfig struct {
	Platform            string               `json:"platform"`
	HomeDir             string               `json:"homeDir,omitempty"`
	Agents              []agentStatus        `json:"agents"`
	Terminals           []terminalOption     `json:"terminals"`
	DefaultTerminal     string               `json:"defaultTerminal"`
	ITermMode           string               `json:"itermMode"`
	MaxPinned           int                  `json:"maxPinned"`
	Launchers           []publicLauncher     `json:"launchers"`
	ResumeCommands      resumeCommandsConfig `json:"resumeCommands"`
	FavoriteDirectories []favoriteDir        `json:"favoriteDirectories"`
}

var allSupportedAgents = []string{"codex", "agy", "pi", "claude"}

var agentMetadata = map[string]struct {
	Name           string
	InstallCommand string
	DocsURL        string
}{
	"codex": {
		Name:           "Codex",
		InstallCommand: "npm install -g @openai/codex",
		DocsURL:        "https://github.com/openai/codex",
	},
	"agy": {
		Name:           "Antigravity",
		InstallCommand: "curl -fsSL https://antigravity.google/install.sh | sh",
		DocsURL:        "https://antigravity.google/docs/getting-started",
	},
	"pi": {
		Name:           "Pi",
		InstallCommand: "npm install -g @earendil-works/pi-coding-agent",
		DocsURL:        "https://www.npmjs.com/package/@earendil-works/pi-coding-agent",
	},
	"claude": {
		Name:           "Claude Code",
		InstallCommand: "npm install -g @anthropic-ai/claude-code",
		DocsURL:        "https://docs.anthropic.com/en/docs/claude-code",
	},
}

func supportedTerminals() []terminalOption {
	if runtime.GOOS == "windows" {
		return []terminalOption{
			{ID: "wt", Label: "Windows Terminal"},
			{ID: "powershell", Label: "PowerShell"},
			{ID: "cmd", Label: "命令提示符 (CMD)"},
		}
	}
	return []terminalOption{
		{ID: "terminal", Label: "系统默认终端"},
		{ID: "iterm2", Label: "iTerm2"},
	}
}

func isValidTerminal(id string) bool {
	for _, t := range supportedTerminals() {
		if t.ID == id {
			return true
		}
	}
	return false
}

func platformDefaultTerminal() string {
	if runtime.GOOS == "windows" {
		if _, err := exec.LookPath("wt.exe"); err == nil {
			return "wt"
		}
		if _, err := exec.LookPath("wt"); err == nil {
			return "wt"
		}
		return "powershell"
	}
	return "terminal"
}

func isValidITermMode(mode string) bool {
	return mode == "window" || mode == "tab" || mode == "by-directory"
}

func defaultAppConfig() appConfig {
	return appConfig{
		EnabledAgents:   append([]string(nil), allSupportedAgents...),
		DefaultTerminal: platformDefaultTerminal(),
		ITermMode:       "window",
		MaxPinned:       8,
		Launchers: []launcherConfig{
			{ID: "codex", Label: "Codex", Sub: "codex", Brand: "codex", Command: "codex"},
			{ID: "agy", Label: "Antigravity", Sub: "agy", Brand: "agy", Command: "agy"},
			{ID: "pi", Label: "Pi", Sub: "pi", Brand: "pi", Command: "pi"},
			{ID: "claude", Label: "Claude Code", Sub: "claude", Brand: "claude", Command: "claude"},
		},
		ResumeCommands: resumeCommandsConfig{
			Codex:           "codex",
			CodexByProvider: map[string]string{},
			Agy:             "agy",
			Pi:              "pi",
			Claude:          "claude",
		},
		FavoriteDirectories: []favoriteDir{},
	}
}

func loadAppConfig(explicitPath string) (appConfig, string, error) {
	cfg := defaultAppConfig()
	path := strings.TrimSpace(explicitPath)
	if path == "" {
		candidates := []string{"config.json"}
		if userCfgDir, err := os.UserConfigDir(); err == nil {
			candidates = append(candidates, filepath.Join(userCfgDir, "agent-cli-sessions", "config.json"))
		}
		if home, err := os.UserHomeDir(); err == nil {
			candidates = append(candidates, filepath.Join(home, ".config", "agent-cli-sessions", "config.json"))
		}
		for _, candidate := range candidates {
			if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
				path = candidate
				break
			}
		}
	}
	if path == "" {
		return cfg, "", nil
	}

	raw, err := os.ReadFile(path)
	if err != nil {
		if explicitPath == "" && errors.Is(err, os.ErrNotExist) {
			return cfg, "", nil
		}
		return cfg, "", fmt.Errorf("read config %s: %w", path, err)
	}
	var userCfg appConfig
	if err := json.Unmarshal(raw, &userCfg); err != nil {
		return cfg, "", fmt.Errorf("parse config %s: %w", path, err)
	}

	if t := strings.ToLower(strings.TrimSpace(userCfg.DefaultTerminal)); isValidTerminal(t) {
		cfg.DefaultTerminal = t
	}
	if m := strings.ToLower(strings.TrimSpace(userCfg.ITermMode)); isValidITermMode(m) {
		cfg.ITermMode = m
	}
	if userCfg.MaxPinned > 0 {
		cfg.MaxPinned = userCfg.MaxPinned
	}
	if userCfg.EnabledAgents != nil {
		enabled := make([]string, 0, len(userCfg.EnabledAgents))
		seen := make(map[string]bool)
		for _, a := range userCfg.EnabledAgents {
			a = strings.ToLower(strings.TrimSpace(a))
			if _, ok := agentMetadata[a]; ok && !seen[a] {
				seen[a] = true
				enabled = append(enabled, a)
			}
		}
		if len(enabled) > 0 {
			cfg.EnabledAgents = enabled
		}
	}

	if len(userCfg.Launchers) > 0 {
		valid := make([]launcherConfig, 0, len(userCfg.Launchers)+len(cfg.Launchers))
		seen := make(map[string]bool)
		configuredBrands := make(map[string]bool)
		for _, l := range userCfg.Launchers {
			l.ID = strings.TrimSpace(l.ID)
			l.Label = strings.TrimSpace(l.Label)
			l.Command = strings.TrimSpace(l.Command)
			if l.ID == "" || l.Command == "" || seen[l.ID] {
				continue
			}
			if l.Brand != "" && !cfg.isAgentEnabled(l.Brand) {
				continue
			}
			if l.Label == "" {
				l.Label = l.ID
			}
			seen[l.ID] = true
			if l.Brand != "" {
				configuredBrands[l.Brand] = true
			}
			valid = append(valid, l)
		}
		for _, def := range cfg.Launchers {
			if !cfg.isAgentEnabled(def.Brand) {
				continue
			}
			if !configuredBrands[def.Brand] && !seen[def.ID] {
				valid = append(valid, def)
			}
		}
		cfg.Launchers = valid
	} else {
		filtered := make([]launcherConfig, 0, len(cfg.Launchers))
		for _, def := range cfg.Launchers {
			if cfg.isAgentEnabled(def.Brand) {
				filtered = append(filtered, def)
			}
		}
		cfg.Launchers = filtered
	}

	if cmd := strings.TrimSpace(userCfg.ResumeCommands.Codex); cmd != "" {
		cfg.ResumeCommands.Codex = cmd
	}
	if len(userCfg.ResumeCommands.CodexByProvider) > 0 {
		cfg.ResumeCommands.CodexByProvider = make(map[string]string, len(userCfg.ResumeCommands.CodexByProvider))
		for k, v := range userCfg.ResumeCommands.CodexByProvider {
			if k = strings.TrimSpace(k); k != "" && strings.TrimSpace(v) != "" {
				cfg.ResumeCommands.CodexByProvider[k] = strings.TrimSpace(v)
			}
		}
	}
	if cmd := strings.TrimSpace(userCfg.ResumeCommands.Agy); cmd != "" {
		cfg.ResumeCommands.Agy = cmd
	}
	if cmd := strings.TrimSpace(userCfg.ResumeCommands.Pi); cmd != "" {
		cfg.ResumeCommands.Pi = cmd
	}
	if cmd := strings.TrimSpace(userCfg.ResumeCommands.Claude); cmd != "" {
		cfg.ResumeCommands.Claude = cmd
	}

	if userCfg.FavoriteDirectories != nil {
		favs := make([]favoriteDir, 0, len(userCfg.FavoriteDirectories))
		for _, f := range userCfg.FavoriteDirectories {
			f.Path = strings.TrimSpace(f.Path)
			f.Label = strings.TrimSpace(f.Label)
			if f.Path == "" {
				continue
			}
			if f.Label == "" {
				f.Label = filepath.Base(f.Path)
			}
			favs = append(favs, f)
		}
		cfg.FavoriteDirectories = favs
	}

	return cfg, path, nil
}

func (c appConfig) isAgentEnabled(agent string) bool {
	for _, a := range c.EnabledAgents {
		if a == agent {
			return true
		}
	}
	return false
}

func (c appConfig) toPublic(binaries map[string]string) publicConfig {
	agents := make([]agentStatus, 0, len(c.EnabledAgents))
	installedMap := make(map[string]bool, len(c.EnabledAgents))
	for _, id := range c.EnabledAgents {
		meta := agentMetadata[id]
		bin := binaries[id]
		if bin == "" {
			bin = id
		}
		_, err := exec.LookPath(bin)
		installed := err == nil
		installedMap[id] = installed
		agents = append(agents, agentStatus{
			ID:             id,
			Name:           meta.Name,
			Installed:      installed,
			InstallCommand: meta.InstallCommand,
			DocsURL:        meta.DocsURL,
		})
	}
	launchers := make([]publicLauncher, 0, len(c.Launchers))
	for _, l := range c.Launchers {
		if l.Brand != "" && !installedMap[l.Brand] {
			continue
		}
		launchers = append(launchers, publicLauncher{
			ID: l.ID, Label: l.Label, Sub: l.Sub, Brand: l.Brand, Tag: l.Tag,
		})
	}
	favs := c.FavoriteDirectories
	if favs == nil {
		favs = []favoriteDir{}
	}
	homeDir, _ := os.UserHomeDir()
	return publicConfig{
		Platform:            runtime.GOOS,
		HomeDir:             homeDir,
		Agents:              agents,
		Terminals:           supportedTerminals(),
		DefaultTerminal:     c.DefaultTerminal,
		ITermMode:           c.ITermMode,
		MaxPinned:           c.MaxPinned,
		Launchers:           launchers,
		ResumeCommands:      c.ResumeCommands,
		FavoriteDirectories: favs,
	}
}

func (c appConfig) findLauncher(id string) (launcherConfig, bool) {
	for _, l := range c.Launchers {
		if l.ID == id {
			return l, true
		}
	}
	return launcherConfig{}, false
}

func (c appConfig) codexResumeCommand(provider string) string {
	if cmd, ok := c.ResumeCommands.CodexByProvider[provider]; ok && cmd != "" {
		return cmd
	}
	if c.ResumeCommands.Codex != "" {
		return c.ResumeCommands.Codex
	}
	return "codex"
}
