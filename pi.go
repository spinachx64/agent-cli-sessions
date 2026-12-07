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

func piSessionsDir() (string, error) {
	if custom := strings.TrimSpace(os.Getenv("PI_CODING_AGENT_SESSION_DIR")); custom != "" {
		return custom, nil
	}
	if agentDir := strings.TrimSpace(os.Getenv("PI_CODING_AGENT_DIR")); agentDir != "" {
		return filepath.Join(agentDir, "sessions"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".pi", "agent", "sessions"), nil
}

func listPiSessions(ctx context.Context) ([]session, error) {
	root, err := piSessionsDir()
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
		if !d.IsDir() && strings.HasSuffix(d.Name(), ".jsonl") {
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
		entry, ok := parsePiSessionHeader(path, available)
		if !ok || entry.ID == "" || seen[entry.ID] {
			continue
		}
		seen[entry.ID] = true
		sessions = append(sessions, entry)
	}
	sort.SliceStable(sessions, func(i, j int) bool { return sessions[i].UpdatedAt > sessions[j].UpdatedAt })
	return sessions, nil
}

func parsePiSessionHeader(path string, available map[string]bool) (session, bool) {
	info, err := os.Stat(path)
	if err != nil {
		return session{}, false
	}
	file, err := os.Open(path)
	if err != nil {
		return session{}, false
	}
	defer file.Close()

	var (
		id        string
		cwd       string
		createdAt int64
		name      string
		firstUser string
		provider  string
		modelID   string
	)

	reader := bufio.NewReaderSize(file, 64*1024)
	linesRead := 0
	for linesRead < 80 {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			linesRead++
			var rec struct {
				Type      string          `json:"type"`
				ID        string          `json:"id"`
				CWD       string          `json:"cwd"`
				Timestamp string          `json:"timestamp"`
				Name      string          `json:"name"`
				Provider  string          `json:"provider"`
				ModelID   string          `json:"modelId"`
				Message   json.RawMessage `json:"message"`
			}
			if json.Unmarshal(line, &rec) == nil {
				switch rec.Type {
				case "session":
					if rec.ID != "" {
						id = rec.ID
					}
					if rec.CWD != "" {
						cwd = filepath.Clean(rec.CWD)
					}
					if createdAt == 0 {
						createdAt = parseAgyTimestamp(rec.Timestamp)
					}
				case "session_info":
					if n := strings.TrimSpace(rec.Name); n != "" {
						name = n
					}
				case "model_change":
					if rec.Provider != "" {
						provider = rec.Provider
					}
					if rec.ModelID != "" {
						modelID = rec.ModelID
					}
				case "message":
					if firstUser == "" && len(rec.Message) > 0 {
						if role, text := extractPiMessage(rec.Message); role == "user" && text != "" {
							firstUser = text
						}
					}
				}
			}
			if id != "" && firstUser != "" && (provider != "" || modelID != "") && linesRead >= 12 {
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

	if id == "" {
		base := strings.TrimSuffix(filepath.Base(path), ".jsonl")
		if idx := strings.LastIndex(base, "_"); idx >= 0 && idx+1 < len(base) {
			id = base[idx+1:]
		} else {
			id = base
		}
	}

	title := name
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

	modelLabel := modelID
	if provider != "" && modelID != "" {
		modelLabel = provider + "/" + modelID
	} else if provider != "" {
		modelLabel = provider
	}

	return session{
		Agent:      "pi",
		ID:         id,
		Title:      title,
		CWD:        cwd,
		CreatedAt:  createdAt,
		UpdatedAt:  info.ModTime().Unix(),
		Provider:   modelLabel,
		Source:     "pi",
		Originator: modelID,
		Available:  canResume,
		Path:       path,
	}, true
}

func extractPiMessage(raw json.RawMessage) (string, string) {
	var msg struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	}
	if err := json.Unmarshal(raw, &msg); err != nil {
		return "", ""
	}
	if msg.Role != "user" && msg.Role != "assistant" {
		return "", ""
	}
	var plain string
	if err := json.Unmarshal(msg.Content, &plain); err == nil {
		return msg.Role, strings.TrimSpace(plain)
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal(msg.Content, &blocks); err == nil {
		var parts []string
		for _, b := range blocks {
			if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
				parts = append(parts, strings.TrimSpace(b.Text))
			}
		}
		return msg.Role, strings.Join(parts, "\n\n")
	}
	return msg.Role, ""
}

func previewPiSession(ctx context.Context, path string) ([]previewMessage, error) {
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
				Type    string          `json:"type"`
				Message json.RawMessage `json:"message"`
			}
			if json.Unmarshal(line, &rec) == nil && rec.Type == "message" && len(rec.Message) > 0 {
				if role, text := extractPiMessage(rec.Message); role != "" && text != "" {
					messages = addPreviewMessage(messages, role, text)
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

func deletePiSession(path string) error {
	if path == "" {
		return fmt.Errorf("missing session file path")
	}
	root, err := piSessionsDir()
	if err != nil {
		return err
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return err
	}
	absPath, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	rel, err := filepath.Rel(absRoot, absPath)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return fmt.Errorf("refusing to delete path outside pi sessions directory")
	}
	return os.Remove(absPath)
}
