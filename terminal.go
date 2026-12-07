package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

var (
	itermWindowsMu sync.Mutex
	itermWindows   = map[string]string{}
)

const openITermScript = `on run argv
	set resumeCommand to item 1 of argv
	set openMode to item 2 of argv
	set targetCwd to item 3 of argv
	set cachedWinId to item 4 of argv
	tell application id "com.googlecode.iterm2"
		set targetWin to missing value
		if openMode is "tab" then
			if (count of windows) > 0 then
				set targetWin to current window
			end if
		else if openMode is "by-directory" then
			if cachedWinId is not "" then
				repeat with w in windows
					if ((id of w) as text) is cachedWinId then
						set targetWin to w
						exit repeat
					end if
				end repeat
			end if
			if targetWin is missing value and targetCwd is not "" then
				repeat with w in windows
					repeat with t in tabs of w
						repeat with s in sessions of t
							try
								tell s
									set sPath to variable named "path"
								end tell
								if sPath is targetCwd then
									set targetWin to w
									exit repeat
								end if
							end try
						end repeat
						if targetWin is not missing value then exit repeat
					end repeat
					if targetWin is not missing value then exit repeat
				end repeat
			end if
		end if
		if targetWin is not missing value then
			tell targetWin
				create tab with default profile command resumeCommand
				select
			end tell
			set winId to (id of targetWin) as text
		else
			set newWin to (create window with default profile command resumeCommand)
			set winId to (id of newWin) as text
		end if
		activate
		return winId
	end tell
end run`

func openTerminal(ctx context.Context, command string, session session, terminal, itermMode, cwdOverride string) error {
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	if strings.TrimSpace(command) == "" {
		command = "codex"
	}
	fullCommand := buildCommandWithArgs(command, []string{"resume", "-C", cwd, "--", session.ID}, terminal)
	return launchInTerminal(ctx, terminal, itermMode, cwd, fullCommand, "", true)
}

func openAgyTerminal(ctx context.Context, command string, session session, terminal, itermMode, cwdOverride string) error {
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	if strings.TrimSpace(command) == "" {
		command = "agy"
	}
	fullCommand := buildCommandWithArgs(command, []string{"--resume", session.ID}, terminal)
	return launchInTerminal(ctx, terminal, itermMode, cwd, fullCommand, "", true)
}

func openPiTerminal(ctx context.Context, command string, session session, terminal, itermMode, cwdOverride string) error {
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	if strings.TrimSpace(command) == "" {
		command = "pi"
	}
	target := session.Path
	if target == "" {
		target = session.ID
	}
	fullCommand := buildCommandWithArgs(command, []string{"--session", target}, terminal)
	return launchInTerminal(ctx, terminal, itermMode, cwd, fullCommand, "", true)
}

func openClaudeTerminal(ctx context.Context, command string, session session, terminal, itermMode, cwdOverride string) error {
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	if strings.TrimSpace(command) == "" {
		command = "claude"
	}
	fullCommand := buildCommandWithArgs(command, []string{"--resume", session.ID}, terminal)
	return launchInTerminal(ctx, terminal, itermMode, cwd, fullCommand, "", true)
}

func openDirectoryTerminal(ctx context.Context, terminal, itermMode, cwd string) error {
	if runtime.GOOS == "windows" {
		return launchWindowsTerminal(ctx, terminal, cwd, "")
	}
	shell := os.Getenv("SHELL")
	if !filepath.IsAbs(shell) {
		shell = "/bin/zsh"
	}
	return launchInTerminal(ctx, terminal, itermMode, cwd, "exec "+shellQuote(shell)+" -il", "", false)
}

func launchInTerminal(ctx context.Context, terminal, itermMode, cwd, command, setup string, interactiveZsh bool) error {
	info, err := os.Stat(cwd)
	if !filepath.IsAbs(cwd) || err != nil || !info.IsDir() {
		return fmt.Errorf("working directory is unavailable")
	}
	if runtime.GOOS == "windows" {
		return launchWindowsTerminal(ctx, terminal, cwd, command)
	}
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("terminal launch is not supported on %s", runtime.GOOS)
	}
	var script strings.Builder
	script.WriteString("#!/bin/sh\n")
	pathEnv, hasPath := os.LookupEnv("PATH")
	if interactiveZsh {
		// Load the user's aliases and functions before interpreting the command.
		script.WriteString("if [ \"${1-}\" != --agent-shell ]; then\n")
		if hasPath {
			fmt.Fprintf(&script, "  export PATH=%s\n", shellQuote(pathEnv))
		}
		if zdotdir, ok := os.LookupEnv("ZDOTDIR"); ok {
			fmt.Fprintf(&script, "  export ZDOTDIR=%s\n", shellQuote(zdotdir))
		}
		script.WriteString("  exec /bin/zsh -il \"$0\" --agent-shell\nfi\n")
	} else if hasPath {
		// The npm launcher needs the panel's Node path in a GUI terminal.
		fmt.Fprintf(&script, "export PATH=%s\n", shellQuote(pathEnv))
	}
	script.WriteString("/bin/rm -f \"$0\"\n")
	if home, ok := os.LookupEnv("CODEX_HOME"); ok {
		fmt.Fprintf(&script, "export CODEX_HOME=%s\n", shellQuote(home))
	}
	script.WriteString(setup)
	fmt.Fprintf(&script, "if cd %s; then\n  %s\n  status=$?\nelse\n  status=1\nfi\n",
		shellQuote(cwd), command)
	script.WriteString("if [ \"$status\" -ne 0 ]; then\n")
	script.WriteString("  printf '\\n启动命令退出（状态 %s）。请查看上方报错。\\n' \"$status\" >&2\n")
	script.WriteString("  exec /bin/zsh -il\nfi\n")
	// Give the terminal a simple path so its command parser never handles session data.
	file, err := os.CreateTemp("/tmp", "codex-session-launch-*.command")
	if err != nil {
		return err
	}
	path := file.Name()
	if _, err := file.WriteString(script.String()); err != nil {
		_ = file.Close()
		_ = os.Remove(path)
		return err
	}
	if terminal == "terminal" {
		if err := file.Chmod(0700); err != nil {
			_ = file.Close()
			_ = os.Remove(path)
			return err
		}
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(path)
		return err
	}
	if !isValidITermMode(itermMode) {
		itermMode = "window"
	}
	var launch *exec.Cmd
	if terminal == "terminal" {
		launch = exec.CommandContext(ctx, "/usr/bin/open", "-b", "com.apple.Terminal", path)
	} else {
		cachedWinID := ""
		if itermMode == "by-directory" {
			itermWindowsMu.Lock()
			cachedWinID = itermWindows[cwd]
			itermWindowsMu.Unlock()
		}
		launch = exec.CommandContext(ctx, "/usr/bin/osascript", "-e", openITermScript, "--", "/bin/sh "+path, itermMode, cwd, cachedWinID)
	}
	output, err := launch.CombinedOutput()
	if err != nil {
		_ = os.Remove(path)
		return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
	}
	if terminal == "iterm2" && itermMode == "by-directory" {
		if winID := strings.TrimSpace(string(output)); winID != "" {
			itermWindowsMu.Lock()
			itermWindows[cwd] = winID
			itermWindowsMu.Unlock()
		}
	}
	time.AfterFunc(time.Minute, func() { _ = os.Remove(path) })
	return nil
}

func findPowerShell() string {
	if p, err := exec.LookPath("pwsh.exe"); err == nil {
		return p
	}
	if p, err := exec.LookPath("pwsh"); err == nil {
		return p
	}
	return "powershell.exe"
}

func launchWindowsTerminal(ctx context.Context, terminal, cwd, command string) error {
	ps := findPowerShell()
	switch terminal {
	case "wt":
		wtBin, err := exec.LookPath("wt.exe")
		if err != nil {
			wtBin, err = exec.LookPath("wt")
		}
		if err != nil {
			// Fall back to PowerShell if Windows Terminal is not installed.
			return launchWindowsTerminal(ctx, "powershell", cwd, command)
		}
		args := []string{"-d", cwd}
		if command != "" {
			args = append(args, ps, "-NoExit", "-Command", command)
		} else {
			args = append(args, ps, "-NoExit")
		}
		cmd := exec.CommandContext(ctx, wtBin, args...)
		cmd.Dir = cwd
		if err := cmd.Start(); err != nil {
			return err
		}
		return nil
	case "cmd":
		var cmdLine string
		if command != "" {
			cmdLine = fmt.Sprintf("cd /d %s && %s", cmdQuote(cwd), command)
		} else {
			cmdLine = fmt.Sprintf("cd /d %s", cmdQuote(cwd))
		}
		cmd := exec.CommandContext(ctx, "cmd.exe", "/c", "start", "", "cmd.exe", "/K", cmdLine)
		cmd.Dir = cwd
		output, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
		}
		return nil
	default: // powershell
		psCmd := fmt.Sprintf("Set-Location -LiteralPath %s", psQuote(cwd))
		if command != "" {
			psCmd += "; " + command
		}
		cmd := exec.CommandContext(ctx, "cmd.exe", "/c", "start", "", ps, "-NoExit", "-Command", psCmd)
		cmd.Dir = cwd
		output, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
		}
		return nil
	}
}

func buildCommandWithArgs(command string, args []string, terminal string) string {
	quoted := make([]string, len(args))
	for i, arg := range args {
		if runtime.GOOS == "windows" {
			if terminal == "cmd" {
				quoted[i] = cmdQuote(arg)
			} else {
				quoted[i] = psQuote(arg)
			}
		} else {
			quoted[i] = shellQuote(arg)
		}
	}
	return command + " " + strings.Join(quoted, " ")
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

func psQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "''") + "'"
}

func cmdQuote(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}
