package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed web/*
var assets embed.FS

var version = "dev"

func main() {
	port := flag.Int("port", 8787, "local HTTP port (0 chooses a free port)")
	binary := flag.String("codex", "codex", "path to the Codex CLI")
	agyBinary := flag.String("agy", "agy", "path to the Antigravity CLI")
	piBinary := flag.String("pi", "pi", "path to the Pi CLI")
	claudeBinary := flag.String("claude", "claude", "path to the Claude Code CLI")
	configPath := flag.String("config", "", "path to optional JSON config file")
	showVersion := flag.Bool("version", false, "print version and exit")
	daemonMode := flag.Bool("d", false, "run server in the background")
	daemonLong := flag.Bool("daemon", false, "run server in the background")
	openMode := flag.Bool("open", false, "open running panel in browser (starts in background if not running)")
	stopMode := flag.Bool("stop", false, "stop the background server")
	statusMode := flag.Bool("status", false, "show background server status")
	flag.Parse()

	if *showVersion {
		fmt.Printf("agent-cli-sessions %s\n", version)
		return
	}
	if *stopMode {
		if err := stopDaemon(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *statusMode {
		if err := printDaemonStatus(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *openMode && os.Getenv(daemonEnvKey) != "1" {
		if err := openOrStartDaemon(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if (*daemonMode || *daemonLong) && os.Getenv(daemonEnvKey) != "1" {
		if err := startDaemon(); err != nil {
			log.Fatal(err)
		}
		return
	}

	cfg, loadedConfigPath, err := loadAppConfig(*configPath)
	if err != nil {
		log.Fatal(err)
	}
	if loadedConfigPath != "" {
		log.Printf("已加载配置: %s", loadedConfigPath)
	}

	listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(*port)))
	if err != nil {
		log.Fatal(err)
	}
	web, err := fs.Sub(assets, "web")
	if err != nil {
		log.Fatal(err)
	}
	cliBinaries := map[string]string{
		"codex":  *binary,
		"agy":    *agyBinary,
		"pi":     *piBinary,
		"claude": *claudeBinary,
	}
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServer(http.FS(web)))
	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(cfg.toPublic(cliBinaries)); err != nil {
			log.Printf("发送配置: %v", err)
		}
	})
	historyOperations := map[string]chan struct{}{
		"codex":  make(chan struct{}, 1),
		"agy":    make(chan struct{}, 1),
		"pi":     make(chan struct{}, 1),
		"claude": make(chan struct{}, 1),
	}
	reserveHistory := func(w http.ResponseWriter, agent string) (func(), bool) {
		ch := historyOperations[agent]
		select {
		case ch <- struct{}{}:
			return func() { <-ch }, true
		default:
			http.Error(w, "已有会话操作正在进行，请稍后重试。", http.StatusTooManyRequests)
			return nil, false
		}
	}
	sameOrigin := func(r *http.Request) bool {
		return r.Header.Get("Origin") == "http://"+listener.Addr().String()
	}
	parseAgent := func(w http.ResponseWriter, r *http.Request) (string, bool) {
		agent := r.URL.Query().Get("agent")
		if agent == "" {
			agent = cfg.EnabledAgents[0]
		}
		if !cfg.isAgentEnabled(agent) {
			http.Error(w, "当前未启用所选 Agent。", http.StatusBadRequest)
			return "", false
		}
		return agent, true
	}
	var sessionsMu sync.RWMutex
	knownSessions := map[string]map[bool]map[string]session{
		"codex":  {false: {}, true: {}},
		"agy":    {false: {}, true: {}},
		"pi":     {false: {}, true: {}},
		"claude": {false: {}, true: {}},
	}
	mux.HandleFunc("GET /api/sessions", func(w http.ResponseWriter, r *http.Request) {
		agent, ok := parseAgent(w, r)
		if !ok {
			return
		}
		release, ok := reserveHistory(w, agent)
		if !ok {
			return
		}
		defer release()
		archived := r.URL.Query().Get("archived") == "true"
		ctx, cancel := context.WithTimeout(r.Context(), 45*time.Second)
		defer cancel()
		var (
			sessions []session
			err      error
		)
		switch agent {
		case "agy":
			if archived {
				sessions = []session{}
			} else {
				sessions, err = listAgySessions(ctx)
			}
		case "pi":
			if archived {
				sessions = []session{}
			} else {
				sessions, err = listPiSessions(ctx)
			}
		case "claude":
			if archived {
				sessions = []session{}
			} else {
				sessions, err = listClaudeSessions(ctx)
			}
		default:
			sessions, err = listSessions(ctx, *binary, archived)
		}
		if err != nil {
			log.Printf("读取 %s 会话: %v", agent, err)
			switch agent {
			case "agy":
				http.Error(w, "无法读取 Antigravity 会话。请确认本地数据目录可读，并查看启动面板的终端。", http.StatusBadGateway)
			case "pi":
				http.Error(w, "无法读取 Pi 会话。请确认 ~/.pi/agent/sessions 目录可读，并查看启动面板的终端。", http.StatusBadGateway)
			case "claude":
				http.Error(w, "无法读取 Claude Code 会话。请确认 ~/.claude/projects 目录可读，并查看启动面板的终端。", http.StatusBadGateway)
			default:
				http.Error(w, "无法读取 Codex 会话。请确认 Codex CLI 可用，并查看启动面板的终端。", http.StatusBadGateway)
			}
			return
		}
		snapshot := make(map[string]session, len(sessions))
		for _, session := range sessions {
			snapshot[session.ID] = session
		}
		sessionsMu.Lock()
		knownSessions[agent][archived] = snapshot
		sessionsMu.Unlock()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(sessions); err != nil {
			log.Printf("发送会话列表: %v", err)
		}
	})
	mux.HandleFunc("GET /api/sessions/{id}/preview", func(w http.ResponseWriter, r *http.Request) {
		agent, ok := parseAgent(w, r)
		if !ok {
			return
		}
		id := r.PathValue("id")
		sessionsMu.RLock()
		activeSession, active := knownSessions[agent][false][id]
		archivedSession, archived := knownSessions[agent][true][id]
		sessionsMu.RUnlock()
		if !active && !archived {
			http.Error(w, "找不到会话，请刷新列表。", http.StatusNotFound)
			return
		}
		targetSession := activeSession
		if !active {
			targetSession = archivedSession
		}
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		var (
			messages []previewMessage
			err      error
		)
		switch agent {
		case "agy":
			messages, err = previewAgySession(ctx, id)
		case "pi":
			messages, err = previewPiSession(ctx, targetSession.Path)
		case "claude":
			messages, err = previewClaudeSession(ctx, targetSession.Path)
		default:
			messages, err = previewSession(ctx, *binary, id)
		}
		if err != nil {
			log.Printf("预览 %s 会话: %v", agent, err)
			http.Error(w, "无法读取会话预览，请重试。", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(messages); err != nil {
			log.Printf("发送会话预览: %v", err)
		}
	})
	mux.HandleFunc("POST /api/sessions/{id}/open", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板打开会话。", http.StatusForbidden)
			return
		}
		agent, ok := parseAgent(w, r)
		if !ok {
			return
		}
		terminal := r.URL.Query().Get("terminal")
		if terminal == "" {
			terminal = cfg.DefaultTerminal
		}
		if !isValidTerminal(terminal) {
			http.Error(w, "不支持所选终端。", http.StatusBadRequest)
			return
		}
		itermMode := r.URL.Query().Get("itermMode")
		if itermMode == "" {
			itermMode = cfg.ITermMode
		}
		if !isValidITermMode(itermMode) {
			http.Error(w, "不支持所选 iTerm2 打开方式。", http.StatusBadRequest)
			return
		}
		cwdOverride := r.URL.Query().Get("cwd")
		if cwdOverride != "" {
			var err error
			cwdOverride, err = existingDirectory(cwdOverride)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		}
		sessionsMu.RLock()
		session, found := knownSessions[agent][false][r.PathValue("id")]
		sessionsMu.RUnlock()
		if !found {
			http.Error(w, "找不到会话，请刷新列表。", http.StatusNotFound)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
		defer cancel()
		var err error
		switch agent {
		case "agy":
			err = openAgyTerminal(ctx, cfg.ResumeCommands.Agy, session, terminal, itermMode, cwdOverride)
		case "pi":
			err = openPiTerminal(ctx, cfg.ResumeCommands.Pi, session, terminal, itermMode, cwdOverride)
		case "claude":
			err = openClaudeTerminal(ctx, cfg.ResumeCommands.Claude, session, terminal, itermMode, cwdOverride)
		default:
			err = openTerminal(ctx, cfg.codexResumeCommand(session.Provider), session, terminal, itermMode, cwdOverride)
		}
		if err != nil {
			log.Printf("打开终端 %s (%s): %v", terminal, agent, err)
			message := "无法打开系统终端。请检查工作目录和 Terminal.app。"
			if terminal == "iterm2" {
				message = "无法打开 iTerm2。请检查目录、iTerm2 和 macOS 自动化权限。"
			}
			http.Error(w, message, http.StatusBadGateway)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/agents/start", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板启动新会话。", http.StatusForbidden)
			return
		}
		var request struct {
			Agent     string `json:"agent"`
			CWD       string `json:"cwd"`
			Terminal  string `json:"terminal"`
			ITermMode string `json:"itermMode"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&request); err != nil {
			http.Error(w, "无法读取启动参数。", http.StatusBadRequest)
			return
		}
		launcher, ok := cfg.findLauncher(request.Agent)
		if !ok {
			http.Error(w, "不支持所选 Agent。", http.StatusBadRequest)
			return
		}
		if !isValidTerminal(request.Terminal) {
			http.Error(w, "不支持所选终端。", http.StatusBadRequest)
			return
		}
		itermMode := request.ITermMode
		if itermMode == "" {
			itermMode = cfg.ITermMode
		}
		if !isValidITermMode(itermMode) {
			http.Error(w, "不支持所选 iTerm2 打开方式。", http.StatusBadRequest)
			return
		}
		cwd, err := existingDirectory(request.CWD)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
		defer cancel()
		if err := launchInTerminal(ctx, request.Terminal, itermMode, cwd, launcher.Command, "", true); err != nil {
			log.Printf("启动新会话 %s: %v", request.Agent, err)
			http.Error(w, "无法启动新会话，请检查工作目录和所选终端。", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(map[string]string{"cwd": cwd}); err != nil {
			log.Printf("发送工作目录: %v", err)
		}
	})
	mux.HandleFunc("POST /api/directories/open", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板打开工作目录。", http.StatusForbidden)
			return
		}
		var request struct {
			CWD       string `json:"cwd"`
			Terminal  string `json:"terminal"`
			ITermMode string `json:"itermMode"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&request); err != nil {
			http.Error(w, "无法读取终端启动参数。", http.StatusBadRequest)
			return
		}
		if !isValidTerminal(request.Terminal) {
			http.Error(w, "不支持所选终端。", http.StatusBadRequest)
			return
		}
		itermMode := request.ITermMode
		if itermMode == "" {
			itermMode = cfg.ITermMode
		}
		if !isValidITermMode(itermMode) {
			http.Error(w, "不支持所选 iTerm2 打开方式。", http.StatusBadRequest)
			return
		}
		cwd, err := existingDirectory(request.CWD)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
		defer cancel()
		if err := openDirectoryTerminal(ctx, request.Terminal, itermMode, cwd); err != nil {
			log.Printf("打开目录终端: %v", err)
			http.Error(w, "无法打开终端，请检查所选终端和工作目录。", http.StatusBadGateway)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/directories/reveal", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板打开目录。", http.StatusForbidden)
			return
		}
		var request struct {
			CWD string `json:"cwd"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&request); err != nil {
			http.Error(w, "无法读取目录参数。", http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		if err := revealFolder(ctx, request.CWD); err != nil {
			log.Printf("在 Finder 打开目录: %v", err)
			http.Error(w, "无法在 Finder 中打开该目录。", http.StatusBadGateway)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/directories/choose", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板选择工作目录。", http.StatusForbidden)
			return
		}
		var request struct {
			CWD string `json:"cwd"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&request); err != nil {
			http.Error(w, "无法读取目录选择参数。", http.StatusBadRequest)
			return
		}
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(3*time.Minute + 10*time.Second))
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
		defer cancel()
		cwd, err := chooseFolder(ctx, request.CWD)
		if err != nil {
			log.Printf("选择工作目录: %v", err)
			http.Error(w, "无法打开目录选择器，请尝试直接输入路径。", http.StatusBadGateway)
			return
		}
		if cwd == "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(map[string]string{"cwd": cwd}); err != nil {
			log.Printf("发送工作目录: %v", err)
		}
	})
	mux.HandleFunc("POST /api/sessions/{id}/rename", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板重命名会话。", http.StatusForbidden)
			return
		}
		agent, ok := parseAgent(w, r)
		if !ok {
			return
		}
		var request struct {
			Title string `json:"title"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&request); err != nil {
			http.Error(w, "无法读取会话名称。", http.StatusBadRequest)
			return
		}
		title := strings.TrimSpace(request.Title)
		if title == "" {
			http.Error(w, "会话名称不能为空。", http.StatusBadRequest)
			return
		}
		if len([]rune(title)) > 200 {
			title = string([]rune(title)[:200])
		}
		release, ok := reserveHistory(w, agent)
		if !ok {
			return
		}
		defer release()
		id := r.PathValue("id")
		sessionsMu.RLock()
		activeSession, active := knownSessions[agent][false][id]
		archivedSession, archived := knownSessions[agent][true][id]
		sessionsMu.RUnlock()
		if !active && !archived {
			http.Error(w, "找不到会话，请刷新列表。", http.StatusNotFound)
			return
		}
		targetSession := activeSession
		if !active {
			targetSession = archivedSession
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		var err error
		switch agent {
		case "agy":
			err = renameAgySession(ctx, id, title)
		case "pi":
			err = renamePiSession(targetSession.Path, title)
		case "claude":
			err = renameClaudeSession(targetSession.Path, id, title)
		default:
			err = renameCodexSession(ctx, *binary, id, title)
		}
		if err != nil {
			log.Printf("重命名 %s 会话: %v", agent, err)
			var rpcErr *rpcError
			if errors.As(err, &rpcErr) && rpcErr.Message != "" {
				http.Error(w, rpcErr.Message, http.StatusBadGateway)
				return
			}
			http.Error(w, "无法重命名会话，请重试。", http.StatusBadGateway)
			return
		}
		sessionsMu.Lock()
		if active {
			activeSession.Title = title
			knownSessions[agent][false][id] = activeSession
		}
		if archived {
			archivedSession.Title = title
			knownSessions[agent][true][id] = archivedSession
		}
		sessionsMu.Unlock()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if err := json.NewEncoder(w).Encode(map[string]string{"title": title}); err != nil {
			log.Printf("发送重命名结果: %v", err)
		}
	})
	mux.HandleFunc("POST /api/sessions/{id}/{action}", func(w http.ResponseWriter, r *http.Request) {
		if !sameOrigin(r) {
			http.Error(w, "请从面板操作会话。", http.StatusForbidden)
			return
		}
		agent, ok := parseAgent(w, r)
		if !ok {
			return
		}
		action := r.PathValue("action")
		if action != "archive" && action != "unarchive" && action != "delete" {
			http.NotFound(w, r)
			return
		}
		if agent != "codex" && action != "delete" {
			http.Error(w, "当前 Agent 暂不支持归档操作。", http.StatusBadRequest)
			return
		}
		release, ok := reserveHistory(w, agent)
		if !ok {
			return
		}
		defer release()
		id := r.PathValue("id")
		sessionsMu.RLock()
		activeSession, active := knownSessions[agent][false][id]
		archivedSession, archived := knownSessions[agent][true][id]
		sessionsMu.RUnlock()
		if (action == "archive" && !active) || (action == "unarchive" && !archived) || (!active && !archived) {
			http.Error(w, "会话状态已变化，请刷新列表。", http.StatusConflict)
			return
		}
		targetSession := activeSession
		if !active {
			targetSession = archivedSession
		}
		ctx, cancel := context.WithTimeout(r.Context(), 45*time.Second)
		defer cancel()
		var err error
		switch agent {
		case "agy":
			err = deleteAgySession(ctx, *agyBinary, id)
		case "pi":
			err = deletePiSession(targetSession.Path)
		case "claude":
			err = deleteClaudeSession(targetSession.Path)
		default:
			err = updateSession(ctx, *binary, "thread/"+action, id)
		}
		if err != nil {
			log.Printf("更新 %s 会话: %v", agent, err)
			var rpcErr *rpcError
			if errors.As(err, &rpcErr) && rpcErr.Message != "" {
				if strings.Contains(rpcErr.Message, "forked history still references it") {
					http.Error(w, "无法删除：仍有派生（fork）会话引用了此会话，请先删除派生会话。", http.StatusConflict)
					return
				}
				http.Error(w, rpcErr.Message, http.StatusBadGateway)
				return
			}
			http.Error(w, "操作未确认成功。请查看启动面板的终端，或刷新后重试。", http.StatusBadGateway)
			return
		}
		sessionsMu.Lock()
		delete(knownSessions[agent][false], id)
		delete(knownSessions[agent][true], id)
		sessionsMu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	})

	server := &http.Server{
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      55 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != listener.Addr().String() {
				http.Error(w, "Invalid host", http.StatusBadRequest)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Content-Security-Policy", "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
			mux.ServeHTTP(w, r)
		}),
	}
	if err := writeDaemonState(listener.Addr().String()); err != nil {
		log.Printf("写入 PID 文件失败: %v", err)
	}
	defer removeDaemonStateIfSelf()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-sigCh
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()

	fmt.Printf("Agent CLI Sessions %s  http://%s\n", version, listener.Addr())
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
