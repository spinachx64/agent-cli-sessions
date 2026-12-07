package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

const chooseFolderScript = `on run argv
	activate
	try
		if (count of argv) > 0 then
			set startFolder to (POSIX file (item 1 of argv)) as alias
			set picked to choose folder with prompt "选择工作目录" default location startFolder
		else
			set picked to choose folder with prompt "选择工作目录"
		end if
		return POSIX path of picked
	on error number -128
		return ""
	end try
end run`

func existingDirectory(path string) (string, error) {
	if path == "~" || strings.HasPrefix(path, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		path = filepath.Join(home, strings.TrimPrefix(strings.TrimPrefix(path, "~"), "/"))
	}
	if !filepath.IsAbs(path) {
		return "", fmt.Errorf("请输入绝对路径，或使用 ~/ 开头的路径。")
	}
	path = filepath.Clean(path)
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return "", fmt.Errorf("目录不存在或无法访问。")
	}
	return path, nil
}

func chooseFolder(ctx context.Context, start string) (string, error) {
	if runtime.GOOS != "darwin" {
		return "", fmt.Errorf("folder chooser requires macOS")
	}
	args := []string{"-e", chooseFolderScript, "--"}
	if path, err := existingDirectory(start); err == nil {
		args = append(args, path)
	}
	output, err := exec.CommandContext(ctx, "/usr/bin/osascript", args...).Output()
	if err != nil {
		return "", err
	}
	selected := strings.TrimSuffix(string(output), "\n")
	if selected == "" {
		return "", nil
	}
	return existingDirectory(selected)
}

func revealFolder(ctx context.Context, target string) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("reveal requires macOS")
	}
	cwd, err := existingDirectory(target)
	if err != nil {
		return err
	}
	return exec.CommandContext(ctx, "/usr/bin/open", cwd).Run()
}
