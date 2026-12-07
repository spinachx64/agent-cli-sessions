package main

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const openITermScript = `on run argv
	set resumeCommand to item 1 of argv
	tell application id "com.googlecode.iterm2"
		create window with default profile command resumeCommand
		activate
	end tell
end run`

func openTerminal(ctx context.Context, binary string, session session, terminal, profileOverride, cwdOverride string) error {
	codex, err := exec.LookPath(binary)
	if err != nil {
		return err
	}
	codex, err = filepath.Abs(codex)
	if err != nil {
		return err
	}
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	provider := session.Provider
	if profileOverride != "" {
		provider = profileOverride
	}

	args := []string{codex, "resume"}
	// The company provider is configured via the user's company profile.
	if provider == "company" {
		args = append(args, "--profile", "company")
	}
	args = append(args, "-C", cwd, "--", session.ID)
	for i, arg := range args {
		args[i] = shellQuote(arg)
	}
	setup := ""
	if provider == "openai" {
		setup = "if ! p_on; then\n" +
			"  printf 'p_on 未能启用代理，请检查上方报错。\\n' >&2\n" +
			"  exec /bin/zsh -il\nfi\n"
	}
	return launchInTerminal(ctx, terminal, cwd, strings.Join(args, " "), setup, setup != "")
}

func openAgyTerminal(ctx context.Context, binary string, session session, terminal, cwdOverride string) error {
	agy, err := exec.LookPath(binary)
	if err != nil {
		return err
	}
	agy, err = filepath.Abs(agy)
	if err != nil {
		return err
	}
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	args := []string{agy, "--dangerously-skip-permissions", "--resume", session.ID}
	for i, arg := range args {
		args[i] = shellQuote(arg)
	}
	setup := "if ! p_on; then\n" +
		"  printf 'p_on 未能启用代理，请检查上方报错。\\n' >&2\n" +
		"  exec /bin/zsh -il\nfi\n"
	return launchInTerminal(ctx, terminal, cwd, strings.Join(args, " "), setup, true)
}

func openPiTerminal(ctx context.Context, binary string, session session, terminal, cwdOverride string) error {
	piBin, err := exec.LookPath(binary)
	if err != nil {
		return err
	}
	piBin, err = filepath.Abs(piBin)
	if err != nil {
		return err
	}
	cwd := session.CWD
	if cwdOverride != "" {
		cwd = cwdOverride
	}
	target := session.Path
	if target == "" {
		target = session.ID
	}
	args := []string{piBin, "--session", target}
	for i, arg := range args {
		args[i] = shellQuote(arg)
	}
	return launchInTerminal(ctx, terminal, cwd, strings.Join(args, " "), "", true)
}

func openDirectoryTerminal(ctx context.Context, terminal, cwd string) error {
	shell := os.Getenv("SHELL")
	if !filepath.IsAbs(shell) {
		shell = "/bin/zsh"
	}
	return launchInTerminal(ctx, terminal, cwd, "exec "+shellQuote(shell)+" -il", "", false)
}

func launchInTerminal(ctx context.Context, terminal, cwd, command, setup string, interactiveZsh bool) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("terminal launch requires macOS")
	}
	info, err := os.Stat(cwd)
	if !filepath.IsAbs(cwd) || err != nil || !info.IsDir() {
		return fmt.Errorf("working directory is unavailable")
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
		// The npm Codex launcher needs the panel's Node path in a GUI terminal.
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
	var launch *exec.Cmd
	if terminal == "terminal" {
		launch = exec.CommandContext(ctx, "/usr/bin/open", "-b", "com.apple.Terminal", path)
	} else {
		launch = exec.CommandContext(ctx, "/usr/bin/osascript", "-e", openITermScript, "--", "/bin/sh "+path)
	}
	output, err := launch.CombinedOutput()
	if err != nil {
		_ = os.Remove(path)
		return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
	}
	time.AfterFunc(time.Minute, func() { _ = os.Remove(path) })
	return nil
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}
