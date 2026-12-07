package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

func claudeProjectsDir() (string, error) {
	if custom := strings.TrimSpace(os.Getenv("CLAUDE_CONFIG_DIR")); custom != "" {
		return filepath.Join(custom, "projects"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".claude", "projects"), nil
}

func listClaudeSessions(ctx context.Context) ([]session, error) {
	root, err := claudeProjectsDir()
	if err != nil {
		return nil, err
	}
	if _, err := os.Stat(root); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []session{}, nil
		}
		return nil, err
	}

	var files []string
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// Skip subagents nested directories if present; top-level project sessions are <root>/<proj>/<id>.jsonl
		if d.IsDir() {
			rel, relErr := filepath.Rel(root, path)
			if relErr == nil && rel != "." && strings.Contains(rel, string(os.PathSeparator)) {
				return filepath.SkipDir
			}
			return nil
		}
		if strings.HasSuffix(d.Name(), ".jsonl") && !strings.HasPrefix(d.Name(), "agent-") {
			files = append(files, path)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	sessions := make([]session, 0, len(files))
	seen := make(map[string]bool, len(files))
	available := make(map[string]bool)

	for _, path := range files {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		entry, ok := parseClaudeSession(path, available)
		if !ok || entry.ID == "" || seen[entry.ID] {
			continue
		}
		seen[entry.ID] = true
		sessions = append(sessions, entry)
	}
	sort.SliceStable(sessions, func(i, j int) bool { return sessions[i].UpdatedAt > sessions[j].UpdatedAt })
	return sessions, nil
}

func parseClaudeSession(path string, available map[string]bool) (session, bool) {
	info, err := os.Stat(path)
	if err != nil || info.Size() == 0 {
		return session{}, false
	}
	file, err := os.Open(path)
	if err != nil {
		return session{}, false
	}
	defer file.Close()

	var (
		id          string
		cwd         string
		branch      string
		createdAt   int64
		customTitle string
		aiTitle     string
		firstUser   string
		modelName   string
		entrypoint  string
	)

	reader := bufio.NewReaderSize(file, 64*1024)
	linesRead := 0
	for linesRead < 120 {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			linesRead++
			var rec struct {
				Type        string          `json:"type"`
				SessionID   string          `json:"sessionId"`
				CWD         string          `json:"cwd"`
				GitBranch   string          `json:"gitBranch"`
				Timestamp   string          `json:"timestamp"`
				Entrypoint  string          `json:"entrypoint"`
				IsMeta      bool            `json:"isMeta"`
				IsSidechain bool            `json:"isSidechain"`
				CustomTitle string          `json:"customTitle"`
				AITitle     string          `json:"aiTitle"`
				Message     json.RawMessage `json:"message"`
				Attachment  struct {
					Type     string `json:"type"`
					Snapshot struct {
						WorkingDirectory string `json:"workingDirectory"`
					} `json:"snapshot"`
					Identity struct {
						ModelID       string `json:"modelId"`
						MarketingName string `json:"marketingName"`
					} `json:"identity"`
				} `json:"attachment"`
			}
			if json.Unmarshal(line, &rec) == nil {
				if id == "" && rec.SessionID != "" {
					id = rec.SessionID
				}
				if cwd == "" && rec.CWD != "" {
					cwd = filepath.Clean(rec.CWD)
				}
				if branch == "" && rec.GitBranch != "" && rec.GitBranch != "HEAD" {
					branch = rec.GitBranch
				}
				if entrypoint == "" && rec.Entrypoint != "" {
					entrypoint = rec.Entrypoint
				}
				if createdAt == 0 && rec.Timestamp != "" {
					createdAt = parseAgyTimestamp(rec.Timestamp)
				}
				switch rec.Type {
				case "custom-title":
					if t := strings.TrimSpace(rec.CustomTitle); t != "" {
						customTitle = t
					}
				case "ai-title":
					if t := strings.TrimSpace(rec.AITitle); t != "" {
						aiTitle = t
					}
				case "attachment":
					if cwd == "" && rec.Attachment.Type == "environment" && rec.Attachment.Snapshot.WorkingDirectory != "" {
						cwd = filepath.Clean(rec.Attachment.Snapshot.WorkingDirectory)
					}
					if modelName == "" && rec.Attachment.Type == "model" {
						if rec.Attachment.Identity.MarketingName != "" {
							modelName = rec.Attachment.Identity.MarketingName
						} else if rec.Attachment.Identity.ModelID != "" {
							modelName = rec.Attachment.Identity.ModelID
						}
					}
				case "user":
					if firstUser == "" && !rec.IsMeta && !rec.IsSidechain && len(rec.Message) > 0 {
						if text := extractClaudeMessageText(rec.Message); text != "" {
							firstUser = text
						}
					}
				case "assistant":
					if modelName == "" && len(rec.Message) > 0 {
						var msg struct {
							Model string `json:"model"`
						}
						if json.Unmarshal(rec.Message, &msg) == nil && msg.Model != "" {
							modelName = msg.Model
						}
					}
				}
			}
			if id != "" && cwd != "" && firstUser != "" && modelName != "" && linesRead >= 20 {
				break
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			break
		}
	}

	// Scan tail for latest custom-title / ai-title
	if tailCustom, tailAI := readClaudeTailTitles(file, info.Size()); tailCustom != "" || tailAI != "" {
		if tailCustom != "" {
			customTitle = tailCustom
		}
		if tailAI != "" {
			aiTitle = tailAI
		}
	}

	if id == "" {
		id = strings.TrimSuffix(filepath.Base(path), ".jsonl")
	}

	title := customTitle
	if title == "" {
		title = aiTitle
	}
	if title == "" {
		title = strings.Join(strings.Fields(firstUser), " ")
		if len([]rune(title)) > 160 {
			title = string([]rune(title)[:160]) + "…"
		}
	}
	if title == "" {
		title = "未命名会话"
	}

	canResume, checked := available[cwd]
	if !checked && filepath.IsAbs(cwd) {
		st, statErr := os.Stat(cwd)
		canResume = statErr == nil && st.IsDir()
		available[cwd] = canResume
	}

	return session{
		Agent:      "claude",
		ID:         id,
		Title:      title,
		CWD:        cwd,
		Branch:     branch,
		CreatedAt:  createdAt,
		UpdatedAt:  info.ModTime().Unix(),
		Provider:   modelName,
		Source:     "claude",
		Originator: entrypoint,
		Available:  canResume,
		Path:       path,
	}, true
}

func readClaudeTailTitles(file *os.File, size int64) (string, string) {
	const tailWindow = 64 * 1024
	offset := size - tailWindow
	if offset < 0 {
		offset = 0
	}
	if _, err := file.Seek(offset, io.SeekStart); err != nil {
		return "", ""
	}
	data, err := io.ReadAll(file)
	if err != nil {
		return "", ""
	}
	var customTitle, aiTitle string
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || (!strings.Contains(line, `"custom-title"`) && !strings.Contains(line, `"ai-title"`)) {
			continue
		}
		var rec struct {
			Type        string `json:"type"`
			CustomTitle string `json:"customTitle"`
			AITitle     string `json:"aiTitle"`
		}
		if json.Unmarshal([]byte(line), &rec) != nil {
			continue
		}
		if rec.Type == "custom-title" && strings.TrimSpace(rec.CustomTitle) != "" {
			customTitle = strings.TrimSpace(rec.CustomTitle)
		} else if rec.Type == "ai-title" && strings.TrimSpace(rec.AITitle) != "" {
			aiTitle = strings.TrimSpace(rec.AITitle)
		}
	}
	return customTitle, aiTitle
}

func extractClaudeMessageText(raw json.RawMessage) string {
	var msg struct {
		Content json.RawMessage `json:"content"`
	}
	if err := json.Unmarshal(raw, &msg); err != nil {
		return ""
	}
	var plain string
	if err := json.Unmarshal(msg.Content, &plain); err == nil {
		plain = strings.TrimSpace(plain)
		if strings.HasPrefix(plain, "<local-command-") || strings.HasPrefix(plain, "<command-name>") {
			return ""
		}
		return plain
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal(msg.Content, &blocks); err == nil {
		var parts []string
		for _, b := range blocks {
			if b.Type == "text" {
				t := strings.TrimSpace(b.Text)
				if t != "" && !strings.HasPrefix(t, "<local-command-") && !strings.HasPrefix(t, "<command-name>") {
					parts = append(parts, t)
				}
			}
		}
		return strings.Join(parts, "\n\n")
	}
	return ""
}

func previewClaudeSession(ctx context.Context, path string) ([]previewMessage, error) {
	if path == "" {
		return []previewMessage{}, nil
	}
	file, err := os.Open(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []previewMessage{}, nil
		}
		return nil, err
	}
	defer file.Close()

	messages := make([]previewMessage, 0)
	reader := bufio.NewReaderSize(file, 64*1024)
	for {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			var rec struct {
				Type        string          `json:"type"`
				IsMeta      bool            `json:"isMeta"`
				IsSidechain bool            `json:"isSidechain"`
				Message     json.RawMessage `json:"message"`
			}
			if json.Unmarshal(line, &rec) == nil && !rec.IsMeta && !rec.IsSidechain && len(rec.Message) > 0 {
				if rec.Type == "user" || rec.Type == "assistant" {
					if text := extractClaudeMessageText(rec.Message); text != "" {
						messages = addPreviewMessage(messages, rec.Type, text)
					}
				}
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, err
		}
	}
	if len(messages) > previewMessageLimit {
		messages = messages[len(messages)-previewMessageLimit:]
	}
	return messages, nil
}

func validateClaudeSessionPath(path string) (string, error) {
	if path == "" {
		return "", fmt.Errorf("missing session file path")
	}
	root, err := claudeProjectsDir()
	if err != nil {
		return "", err
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	absPath, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(absRoot, absPath)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("refusing to access path outside claude projects directory")
	}
	return absPath, nil
}

func deleteClaudeSession(path string) error {
	absPath, err := validateClaudeSessionPath(path)
	if err != nil {
		return err
	}
	return os.Remove(absPath)
}

func renameClaudeSession(path, id, title string) error {
	absPath, err := validateClaudeSessionPath(path)
	if err != nil {
		return err
	}
	record := map[string]any{
		"type":        "custom-title",
		"customTitle": title,
		"sessionId":   id,
	}
	encoded, err := json.Marshal(record)
	if err != nil {
		return err
	}
	file, err := os.OpenFile(absPath, os.O_WRONLY|os.O_APPEND, 0)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = file.Write(append(encoded, '\n'))
	return err
}
