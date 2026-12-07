package main

import (
	"context"
	"errors"
	"slices"
	"strings"
)

const (
	previewTurnLimit    = 6
	previewMessageLimit = 16
	previewTextLimit    = 6000
)

type previewMessage struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

type messageText struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type previewTurn struct {
	Items []struct {
		Type    string        `json:"type"`
		Phase   string        `json:"phase"`
		Text    string        `json:"text"`
		Content []messageText `json:"content"`
	} `json:"items"`
}

func previewSession(ctx context.Context, binary, id string) ([]previewMessage, error) {
	messages := make([]previewMessage, 0)
	err := withCodex(ctx, binary, func(client *rpcClient) error {
		turns, err := previewTurns(client, id)
		if err != nil {
			return err
		}
		for _, turn := range turns {
			for _, item := range turn.Items {
				switch item.Type {
				case "userMessage":
					var parts []string
					for _, part := range item.Content {
						if part.Type == "text" {
							parts = append(parts, part.Text)
						}
					}
					messages = addPreviewMessage(messages, "user", strings.Join(parts, "\n\n"))
				case "agentMessage":
					if item.Phase != "commentary" {
						messages = addPreviewMessage(messages, "assistant", item.Text)
					}
				}
			}
		}
		return nil
	})
	if len(messages) > previewMessageLimit {
		messages = messages[len(messages)-previewMessageLimit:]
	}
	return messages, err
}

func previewTurns(client *rpcClient, id string) ([]previewTurn, error) {
	var page struct {
		Data []previewTurn `json:"data"`
	}
	err := client.call("thread/turns/list", map[string]any{
		"threadId": id, "limit": previewTurnLimit, "sortDirection": "desc", "itemsView": "full",
	}, &page)
	if err == nil {
		slices.Reverse(page.Data)
		return page.Data, nil
	}

	var rpcErr *rpcError
	if !errors.As(err, &rpcErr) || rpcErr.Code != -32601 {
		return nil, err
	}
	// Older App Server versions returned history through thread/read.
	var response struct {
		Thread struct {
			Turns []previewTurn `json:"turns"`
		} `json:"thread"`
	}
	if err := client.call("thread/read", map[string]any{"threadId": id, "includeTurns": true}, &response); err != nil {
		return nil, err
	}
	turns := response.Thread.Turns
	if len(turns) > previewTurnLimit {
		turns = turns[len(turns)-previewTurnLimit:]
	}
	return turns, nil
}

func addPreviewMessage(messages []previewMessage, role, text string) []previewMessage {
	text = strings.TrimSpace(text)
	if text == "" {
		return messages
	}
	if chars := []rune(text); len(chars) > previewTextLimit {
		text = string(chars[:previewTextLimit]) + "\n…（内容已截断）"
	}
	return append(messages, previewMessage{Role: role, Text: text})
}
