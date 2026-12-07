package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
)

type session struct {
	Agent      string `json:"agent"`
	Provider   string `json:"provider"`
	Source     string `json:"source"`
	Originator string `json:"originator,omitempty"`
	ID           string `json:"id"`
	ParentID     string `json:"parentId,omitempty"`
	ForkedFromID string `json:"forkedFromId,omitempty"`
	Title        string `json:"title"`
	CWD        string `json:"cwd"`
	Branch     string `json:"branch"`
	CreatedAt  int64  `json:"createdAt,omitempty"`
	UpdatedAt  int64  `json:"updatedAt"`
	Running    bool   `json:"running,omitempty"`
	Archived   bool   `json:"archived,omitempty"`
	Available  bool   `json:"available"`
	Path       string `json:"-"`
}

type thread struct {
	ModelProvider  string          `json:"modelProvider"`
	Source         json.RawMessage `json:"source"`
	Originator     string          `json:"originator"`
	ID             string          `json:"id"`
	ParentThreadID string          `json:"parentThreadId"`
	ForkedFromID   string          `json:"forkedFromId"`
	Name           string          `json:"name"`
	Preview        string          `json:"preview"`
	CWD            string          `json:"cwd"`
	CreatedAt      int64           `json:"createdAt"`
	UpdatedAt      int64           `json:"updatedAt"`
	Status         struct {
		Type string `json:"type"`
	} `json:"status"`
	GitInfo struct {
		Branch string `json:"branch"`
	} `json:"gitInfo"`
}

type rpcClient struct {
	input  *json.Encoder
	output *bufio.Reader
	nextID int
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *rpcError) Error() string {
	return fmt.Sprintf("RPC %d: %s", e.Code, e.Message)
}

func (c *rpcClient) call(method string, params, result any) error {
	c.nextID++
	if err := c.input.Encode(map[string]any{"id": c.nextID, "method": method, "params": params}); err != nil {
		return err
	}
	for {
		line, err := c.output.ReadBytes('\n')
		if err != nil {
			return fmt.Errorf("%s: %w", method, err)
		}
		var reply struct {
			ID     *int            `json:"id"`
			Result json.RawMessage `json:"result"`
			Error  *rpcError       `json:"error"`
		}
		if err := json.Unmarshal(line, &reply); err != nil {
			return fmt.Errorf("%s: invalid App Server response: %w", method, err)
		}
		if reply.ID == nil || *reply.ID != c.nextID {
			continue
		}
		if reply.Error != nil {
			return fmt.Errorf("%s: %w", method, reply.Error)
		}
		return json.Unmarshal(reply.Result, result)
	}
}

func withCodex(ctx context.Context, binary string, run func(*rpcClient) error) error {
	cmd := exec.CommandContext(ctx, binary, "app-server", "--listen", "stdio://")
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	defer stdin.Close()
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	defer stdout.Close()
	if err := cmd.Start(); err != nil {
		return err
	}
	defer func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	client := rpcClient{input: json.NewEncoder(stdin), output: bufio.NewReader(stdout)}
	var initialized json.RawMessage
	if err := client.call("initialize", map[string]any{
		"clientInfo": map[string]string{"name": "codex-session", "version": "0.1.0"},
	}, &initialized); err != nil {
		return err
	}
	if err := client.input.Encode(map[string]string{"method": "initialized"}); err != nil {
		return err
	}
	err = run(&client)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

func listSessions(ctx context.Context, binary string, archived bool) ([]session, error) {
	var sessions []session
	err := withCodex(ctx, binary, func(client *rpcClient) error {
		var err error
		sessions, err = readSessions(client, archived)
		return err
	})
	return sessions, err
}

func updateSession(ctx context.Context, binary, operation, id string) error {
	return withCodex(ctx, binary, func(client *rpcClient) error {
		var result json.RawMessage
		return client.call(operation, map[string]string{"threadId": id}, &result)
	})
}

func renameCodexSession(ctx context.Context, binary, id, name string) error {
	return withCodex(ctx, binary, func(client *rpcClient) error {
		var result json.RawMessage
		return client.call("thread/name/set", map[string]string{"threadId": id, "name": name}, &result)
	})
}

var allSourceKinds = []string{
	"cli",
	"vscode",
	"exec",
	"appServer",
	"subAgent",
	"subAgentReview",
	"subAgentCompact",
	"subAgentThreadSpawn",
	"subAgentOther",
	"unknown",
}

func readSessions(client *rpcClient, archived bool) ([]session, error) {
	sessions := make([]session, 0)
	seen := make(map[string]bool)
	cursors := make(map[string]bool)
	available := make(map[string]bool)
	var cursor *string
	for {
		var page struct {
			Data       []thread `json:"data"`
			NextCursor *string  `json:"nextCursor"`
		}
		if err := client.call("thread/list", map[string]any{
			"cursor": cursor, "limit": 100, "sourceKinds": allSourceKinds,
			"sortKey": "updated_at", "modelProviders": []string{}, "archived": archived,
		}, &page); err != nil {
			return nil, err
		}
		for _, thread := range page.Data {
			if thread.ID == "" || seen[thread.ID] {
				continue
			}
			seen[thread.ID] = true
			title := strings.TrimSpace(thread.Name)
			if title == "" {
				title = strings.Join(strings.Fields(thread.Preview), " ")
				if len([]rune(title)) > 160 {
					title = string([]rune(title)[:160]) + "…"
				}
			}
			if title == "" {
				title = "未命名会话"
			}
			updated := thread.UpdatedAt
			if updated == 0 {
				updated = thread.CreatedAt
			}
			canResume, checked := available[thread.CWD]
			if !checked && filepath.IsAbs(thread.CWD) {
				info, err := os.Stat(thread.CWD)
				canResume = err == nil && info.IsDir()
				available[thread.CWD] = canResume
			}
			parentID := strings.TrimSpace(thread.ParentThreadID)
			if parentID == "" {
				parentID = parseSubagentParentID(thread.Source)
			}
			statusType := strings.ToLower(strings.TrimSpace(thread.Status.Type))
			running := statusType != "" && statusType != "notloaded" && statusType != "idle" && statusType != "stopped"
			entry := session{
				Agent: "codex", ID: thread.ID, ParentID: parentID,
				ForkedFromID: strings.TrimSpace(thread.ForkedFromID),
				Title: title, CWD: thread.CWD, Branch: thread.GitInfo.Branch,
				CreatedAt: thread.CreatedAt, UpdatedAt: updated, Provider: thread.ModelProvider,
				Source: parseSource(thread.Source), Originator: strings.TrimSpace(thread.Originator),
				Running: running, Archived: archived, Available: canResume,
			}
			sessions = append(sessions, entry)
		}
		cursor = page.NextCursor
		if cursor == nil || *cursor == "" {
			break
		}
		if cursors[*cursor] {
			return nil, fmt.Errorf("thread/list returned a repeated cursor")
		}
		cursors[*cursor] = true
	}
	sort.SliceStable(sessions, func(i, j int) bool { return sessions[i].UpdatedAt > sessions[j].UpdatedAt })
	return sessions, nil
}

func parseSource(raw json.RawMessage) string {
	if len(raw) == 0 {
		return "unknown"
	}
	var name string
	if err := json.Unmarshal(raw, &name); err == nil {
		if name = strings.TrimSpace(name); name != "" {
			return name
		}
		return "unknown"
	}
	var nested map[string]json.RawMessage
	if err := json.Unmarshal(raw, &nested); err != nil {
		return "unknown"
	}
	subRaw, ok := nested["subAgent"]
	if !ok {
		subRaw, ok = nested["subagent"]
	}
	if !ok {
		return "unknown"
	}
	var subName string
	if err := json.Unmarshal(subRaw, &subName); err == nil {
		if subName = strings.TrimSpace(subName); subName != "" {
			return "subAgent:" + subName
		}
		return "subAgent"
	}
	var subObj map[string]json.RawMessage
	if err := json.Unmarshal(subRaw, &subObj); err == nil {
		if otherRaw, ok := subObj["other"]; ok {
			var other string
			if err := json.Unmarshal(otherRaw, &other); err == nil && strings.TrimSpace(other) != "" {
				return "subAgent:" + strings.TrimSpace(other)
			}
		}
		if _, ok := subObj["thread_spawn"]; ok {
			return "subAgent:spawn"
		}
		if _, ok := subObj["threadSpawn"]; ok {
			return "subAgent:spawn"
		}
	}
	return "subAgent"
}

func parseSubagentParentID(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var nested map[string]json.RawMessage
	if err := json.Unmarshal(raw, &nested); err != nil {
		return ""
	}
	subRaw, ok := nested["subAgent"]
	if !ok {
		subRaw, ok = nested["subagent"]
	}
	if !ok {
		return ""
	}
	var subObj map[string]json.RawMessage
	if err := json.Unmarshal(subRaw, &subObj); err != nil {
		return ""
	}
	spawnRaw, ok := subObj["thread_spawn"]
	if !ok {
		spawnRaw, ok = subObj["threadSpawn"]
	}
	if !ok {
		return ""
	}
	var spawn struct {
		ParentThreadID      string `json:"parent_thread_id"`
		ParentThreadIDCamel string `json:"parentThreadId"`
	}
	if err := json.Unmarshal(spawnRaw, &spawn); err != nil {
		return ""
	}
	if spawn.ParentThreadID != "" {
		return strings.TrimSpace(spawn.ParentThreadID)
	}
	return strings.TrimSpace(spawn.ParentThreadIDCamel)
}
