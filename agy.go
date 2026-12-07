package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
)

func agyDataDir() (string, error) {
	if custom := strings.TrimSpace(os.Getenv("ANTIGRAVITY_CLI_DIR")); custom != "" {
		return custom, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".gemini", "antigravity-cli"), nil
}

type agySummaryRow struct {
	ID                   string `json:"conversation_id"`
	Title                string `json:"title"`
	Preview              string `json:"preview"`
	LastModifiedTime     string `json:"last_modified_time"`
	WorkspaceURIs        string `json:"workspace_uris"`
	Status               string `json:"status"`
	Source               string `json:"source"`
	AgentName            string `json:"agent_name"`
	ParentConversationID string `json:"parent_conversation_id"`
	NestingDepth         int    `json:"nesting_depth"`
}

func listAgySessions(ctx context.Context) ([]session, error) {
	dir, err := agyDataDir()
	if err != nil {
		return nil, err
	}
	convDir := filepath.Join(dir, "conversations")
	entries, err := os.ReadDir(convDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []session{}, nil
		}
		return nil, err
	}
	existing := make(map[string]bool, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() && strings.HasSuffix(name, ".db") {
			existing[strings.TrimSuffix(name, ".db")] = true
		}
	}
	if len(existing) == 0 {
		return []session{}, nil
	}

	dbPath := filepath.Join(dir, "conversation_summaries.db")
	if _, err := os.Stat(dbPath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []session{}, nil
		}
		return nil, err
	}

	query := `SELECT conversation_id, title, preview, last_modified_time, workspace_uris, status, source, agent_name, parent_conversation_id, nesting_depth FROM conversation_summaries ORDER BY last_modified_time DESC;`
	output, err := queryAgySQLiteJSON(ctx, dbPath, query)
	if err != nil {
		return nil, fmt.Errorf("read antigravity summaries: %w", err)
	}
	trimmed := strings.TrimSpace(string(output))
	if trimmed == "" {
		return []session{}, nil
	}
	var rows []agySummaryRow
	if err := json.Unmarshal([]byte(trimmed), &rows); err != nil {
		return nil, fmt.Errorf("parse antigravity summaries: %w", err)
	}

	sessions := make([]session, 0, len(rows))
	available := make(map[string]bool)
	for _, row := range rows {
		if row.ID == "" || !existing[row.ID] {
			continue
		}
		title := strings.TrimSpace(row.Title)
		if title == "" {
			title = strings.Join(strings.Fields(row.Preview), " ")
			if len([]rune(title)) > 160 {
				title = string([]rune(title)[:160]) + "…"
			}
		}
		if title == "" {
			title = "未命名会话"
		}
		cwd := parseAgyWorkspaceCWD(row.WorkspaceURIs)
		canResume, checked := available[cwd]
		if !checked && filepath.IsAbs(cwd) {
			info, err := os.Stat(cwd)
			canResume = err == nil && info.IsDir()
			available[cwd] = canResume
		}
		source := strings.TrimSpace(row.Source)
		if row.NestingDepth > 0 || strings.TrimSpace(row.ParentConversationID) != "" {
			if name := strings.TrimSpace(row.AgentName); name != "" {
				source = "subAgent:" + name
			} else {
				source = "subAgent"
			}
		} else if source == "" {
			source = "agy"
		}
		sessions = append(sessions, session{
			Agent:      "agy",
			ID:         row.ID,
			ParentID:   strings.TrimSpace(row.ParentConversationID),
			Title:      title,
			CWD:        cwd,
			UpdatedAt:  parseAgyTimestamp(row.LastModifiedTime),
			Source:     source,
			Originator: strings.TrimSpace(row.AgentName),
			Running:    strings.Contains(strings.ToUpper(row.Status), "RUNNING"),
			Available:  canResume,
		})
	}
	sort.SliceStable(sessions, func(i, j int) bool { return sessions[i].UpdatedAt > sessions[j].UpdatedAt })
	return sessions, nil
}

func parseAgyWorkspaceCWD(raw string) string {
	var uris []string
	if err := json.Unmarshal([]byte(raw), &uris); err != nil {
		return ""
	}
	for _, uri := range uris {
		parsed, err := url.Parse(strings.TrimSpace(uri))
		if err != nil || parsed.Scheme != "file" {
			continue
		}
		p := parsed.Path
		if p == "" {
			continue
		}
		// On Windows, file:///C:/Users/... parses to "/C:/Users/..."
		if runtime.GOOS == "windows" && len(p) >= 3 && p[0] == '/' && p[2] == ':' {
			p = p[1:]
		}
		return filepath.Clean(filepath.FromSlash(p))
	}
	return ""
}

func parseAgyTimestamp(value string) int64 {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05.999999999-07:00",
		"2006-01-02 15:04:05-07:00",
		"2006-01-02 15:04:05.999999999",
		"2006-01-02 15:04:05",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, value); err == nil {
			return t.Unix()
		}
	}
	return 0
}

func previewAgySession(ctx context.Context, id string) ([]previewMessage, error) {
	dir, err := agyDataDir()
	if err != nil {
		return nil, err
	}
	transcriptPath := filepath.Join(dir, "brain", id, ".system_generated", "logs", "transcript.jsonl")
	file, err := os.Open(transcriptPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []previewMessage{}, nil
		}
		return nil, err
	}
	defer file.Close()

	messages := make([]previewMessage, 0)
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var step struct {
			Type    string `json:"type"`
			Content string `json:"content"`
		}
		if err := json.Unmarshal(scanner.Bytes(), &step); err != nil {
			continue
		}
		switch step.Type {
		case "USER_INPUT":
			messages = addPreviewMessage(messages, "user", cleanAgyUserContent(step.Content))
		case "PLANNER_RESPONSE":
			messages = addPreviewMessage(messages, "assistant", step.Content)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if len(messages) > previewMessageLimit {
		messages = messages[len(messages)-previewMessageLimit:]
	}
	return messages, nil
}

func cleanAgyUserContent(content string) string {
	const startTag = "<USER_REQUEST>"
	const endTag = "</USER_REQUEST>"
	if start := strings.Index(content, startTag); start >= 0 {
		rest := content[start+len(startTag):]
		if end := strings.Index(rest, endTag); end >= 0 {
			return strings.TrimSpace(rest[:end])
		}
		return strings.TrimSpace(rest)
	}
	if meta := strings.Index(content, "<ADDITIONAL_METADATA>"); meta >= 0 {
		content = content[:meta]
	}
	return strings.TrimSpace(content)
}

func findSQLiteBinary() (string, error) {
	if path, err := exec.LookPath("sqlite3"); err == nil {
		return path, nil
	}
	if runtime.GOOS == "darwin" {
		if _, err := os.Stat("/usr/bin/sqlite3"); err == nil {
			return "/usr/bin/sqlite3", nil
		}
	}
	return "", fmt.Errorf("未找到 sqlite3 命令（Windows 可执行 winget install SQLite.SQLite 安装）")
}

func queryAgySQLiteJSON(ctx context.Context, dbPath, query string) ([]byte, error) {
	sqliteBin, err := findSQLiteBinary()
	if err != nil {
		return nil, err
	}
	run := func(args ...string) ([]byte, error) {
		var stdout, stderr bytes.Buffer
		cmd := exec.CommandContext(ctx, sqliteBin, args...)
		cmd.Stdout = &stdout
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg != "" {
				return nil, fmt.Errorf("%w: %s", err, msg)
			}
			return nil, err
		}
		return stdout.Bytes(), nil
	}

	output, err := run("-cmd", ".timeout 5000", "-cmd", "PRAGMA query_only = ON;", "-json", dbPath, query)
	if err == nil {
		return output, nil
	}
	uriPath := filepath.ToSlash(dbPath)
	if runtime.GOOS == "windows" && !strings.HasPrefix(uriPath, "/") {
		uriPath = "/" + uriPath
	}
	immutableURI := (&url.URL{Scheme: "file", Path: uriPath, RawQuery: "mode=ro&immutable=1"}).String()
	if fallback, fbErr := run("-json", immutableURI, query); fbErr == nil {
		return fallback, nil
	}
	return nil, err
}

func deleteAgySession(ctx context.Context, binary, id string) error {
	cmd := exec.CommandContext(ctx, binary, "conversations", "clean", "--yes", id)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("agy conversations clean: %w: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}

func renameAgySession(ctx context.Context, id, title string) error {
	dir, err := agyDataDir()
	if err != nil {
		return err
	}
	if strings.ContainsAny(id, "/\\") || id == "" {
		return fmt.Errorf("invalid conversation id")
	}

	// Update annotations/<id>.pbtxt
	annDir := filepath.Join(dir, "annotations")
	if err := os.MkdirAll(annDir, 0755); err != nil {
		return err
	}
	annPath := filepath.Join(annDir, id+".pbtxt")
	quotedTitle, err := json.Marshal(title)
	if err != nil {
		return err
	}
	titleLine := "title:" + string(quotedTitle)
	var lines []string
	replaced := false
	if existing, err := os.ReadFile(annPath); err == nil {
		for _, line := range strings.Split(strings.TrimRight(string(existing), "\n"), "\n") {
			if strings.HasPrefix(strings.TrimSpace(line), "title:") {
				lines = append(lines, titleLine)
				replaced = true
			} else if line != "" {
				lines = append(lines, line)
			}
		}
	}
	if !replaced {
		lines = append([]string{titleLine}, lines...)
	}
	if err := os.WriteFile(annPath, []byte(strings.Join(lines, "\n")+"\n"), 0644); err != nil {
		return fmt.Errorf("write antigravity annotation: %w", err)
	}

	// Update conversation_summaries.db
	dbPath := filepath.Join(dir, "conversation_summaries.db")
	if _, err := os.Stat(dbPath); err == nil {
		sqliteBin, err := findSQLiteBinary()
		if err != nil {
			return err
		}
		escTitle := strings.ReplaceAll(title, "'", "''")
		escID := strings.ReplaceAll(id, "'", "''")
		stmt := fmt.Sprintf("UPDATE conversation_summaries SET title = '%s' WHERE conversation_id = '%s';", escTitle, escID)
		var stderr bytes.Buffer
		cmd := exec.CommandContext(ctx, sqliteBin, "-cmd", ".timeout 5000", dbPath, stmt)
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg != "" {
				return fmt.Errorf("update antigravity title: %w: %s", err, msg)
			}
			return fmt.Errorf("update antigravity title: %w", err)
		}
	}
	return nil
}
