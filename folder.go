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
	if path == "~" || strings.HasPrefix(path, "~/") || strings.HasPrefix(path, `~\`) {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		rest := strings.TrimPrefix(path, "~")
		rest = strings.TrimLeft(rest, `/\`)
		path = filepath.Join(home, rest)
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
	switch runtime.GOOS {
	case "darwin":
		args := []string{"-e", chooseFolderScript, "--"}
		if path, err := existingDirectory(start); err == nil {
			args = append(args, path)
		}
		output, err := exec.CommandContext(ctx, "/usr/bin/osascript", args...).Output()
		if err != nil {
			return "", err
		}
		selected := strings.TrimSpace(string(output))
		if selected == "" {
			return "", nil
		}
		return existingDirectory(selected)
	case "windows":
		var script strings.Builder
		script.WriteString("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ")
		script.WriteString("Add-Type -AssemblyName System.Windows.Forms; ")
		script.WriteString("$d = New-Object System.Windows.Forms.FolderBrowserDialog; ")
		script.WriteString("$d.Description = '选择工作目录'; ")
		if path, err := existingDirectory(start); err == nil {
			escaped := strings.ReplaceAll(path, "'", "''")
			fmt.Fprintf(&script, "$d.SelectedPath = '%s'; ", escaped)
		}
		script.WriteString("if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }")
		output, err := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-STA", "-Command", script.String()).Output()
		if err != nil {
			return "", err
		}
		selected := strings.TrimSpace(string(output))
		if selected == "" {
			return "", nil
		}
		return existingDirectory(selected)
	default:
		return "", fmt.Errorf("folder chooser is not supported on %s", runtime.GOOS)
	}
}

func revealFolder(ctx context.Context, target string) error {
	cwd, err := existingDirectory(target)
	if err != nil {
		return err
	}
	switch runtime.GOOS {
	case "darwin":
		return exec.CommandContext(ctx, "/usr/bin/open", cwd).Run()
	case "windows":
		return exec.CommandContext(ctx, "explorer.exe", cwd).Run()
	default:
		return fmt.Errorf("reveal is not supported on %s", runtime.GOOS)
	}
}
