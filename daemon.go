package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const daemonEnvKey = "AGENT_CLI_SESSIONS_DAEMON"

type daemonState struct {
	PID     int    `json:"pid"`
	Addr    string `json:"addr"`
	LogFile string `json:"logFile,omitempty"`
}

func daemonStateDir() (string, error) {
	if dir, err := os.UserConfigDir(); err == nil && dir != "" {
		return filepath.Join(dir, "agent-cli-sessions"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".config", "agent-cli-sessions"), nil
}

func daemonPaths() (pidFile, logFile string, err error) {
	dir, err := daemonStateDir()
	if err != nil {
		return "", "", err
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", "", err
	}
	return filepath.Join(dir, "server.pid"), filepath.Join(dir, "server.log"), nil
}

func readDaemonState() (daemonState, string, error) {
	pidFile, _, err := daemonPaths()
	if err != nil {
		return daemonState{}, "", err
	}
	raw, err := os.ReadFile(pidFile)
	if err != nil {
		return daemonState{}, pidFile, err
	}
	var st daemonState
	if err := json.Unmarshal(raw, &st); err != nil {
		return daemonState{}, pidFile, err
	}
	return st, pidFile, nil
}

func writeDaemonState(addr string) error {
	pidFile, logFile, err := daemonPaths()
	if err != nil {
		return err
	}
	raw, err := json.Marshal(daemonState{
		PID:     os.Getpid(),
		Addr:    addr,
		LogFile: logFile,
	})
	if err != nil {
		return err
	}
	return os.WriteFile(pidFile, raw, 0644)
}

func removeDaemonStateIfSelf() {
	st, pidFile, err := readDaemonState()
	if err == nil && st.PID == os.Getpid() {
		_ = os.Remove(pidFile)
	}
}

func filterDaemonFlags(args []string) []string {
	out := make([]string, 0, len(args))
	for _, arg := range args {
		switch arg {
		case "-d", "--d", "-daemon", "--daemon", "-d=true", "--d=true", "-daemon=true", "--daemon=true":
			continue
		default:
			out = append(out, arg)
		}
	}
	return out
}

func startDaemon() error {
	if st, pidFile, err := readDaemonState(); err == nil {
		if st.PID > 0 && processAlive(st.PID) {
			fmt.Printf("Agent CLI Sessions 已在后台运行 (PID %d)\n访问地址: http://%s\n", st.PID, st.Addr)
			return nil
		}
		_ = os.Remove(pidFile)
	}

	exe, err := os.Executable()
	if err != nil {
		return fmt.Errorf("locate executable: %w", err)
	}
	pidFile, logFile, err := daemonPaths()
	if err != nil {
		return err
	}
	logHandle, err := os.OpenFile(logFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err != nil {
		return fmt.Errorf("open log file %s: %w", logFile, err)
	}
	defer logHandle.Close()

	childArgs := filterDaemonFlags(os.Args[1:])
	cmd := exec.Command(exe, childArgs...)
	cmd.Stdout = logHandle
	cmd.Stderr = logHandle
	cmd.Env = append(os.Environ(), daemonEnvKey+"=1")
	cmd.SysProcAttr = detachProcAttr()

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start background process: %w", err)
	}
	childPID := cmd.Process.Pid
	_ = cmd.Process.Release()

	// Wait briefly for the child to bind the listener and write server.pid.
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		if raw, err := os.ReadFile(pidFile); err == nil {
			var st daemonState
			if json.Unmarshal(raw, &st) == nil && st.PID == childPID && st.Addr != "" {
				fmt.Printf("已在后台启动 Agent CLI Sessions %s (PID %d)\n", version, st.PID)
				fmt.Printf("访问地址: http://%s\n", st.Addr)
				fmt.Printf("日志文件: %s\n", logFile)
				fmt.Printf("停止命令: %s -stop\n", filepath.Base(exe))
				return nil
			}
		}
		if !processAlive(childPID) {
			return fmt.Errorf("后台进程启动后立即退出，请查看日志: %s", logFile)
		}
		time.Sleep(100 * time.Millisecond)
	}
	fmt.Printf("已启动后台进程 (PID %d)，日志: %s\n", childPID, logFile)
	return nil
}

func stopDaemon() error {
	st, pidFile, err := readDaemonState()
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			fmt.Println("当前没有后台运行的 Agent CLI Sessions。")
			return nil
		}
		return err
	}
	if st.PID <= 0 || !processAlive(st.PID) {
		_ = os.Remove(pidFile)
		fmt.Println("后台进程已不在运行，已清理旧 PID 文件。")
		return nil
	}
	if err := stopProcess(st.PID); err != nil {
		return fmt.Errorf("停止进程 %d 失败: %w", st.PID, err)
	}
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		if !processAlive(st.PID) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	_ = os.Remove(pidFile)
	fmt.Printf("已停止 Agent CLI Sessions (PID %d)\n", st.PID)
	return nil
}

func printDaemonStatus() error {
	st, pidFile, err := readDaemonState()
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			fmt.Println("Agent CLI Sessions 未在后台运行。")
			return nil
		}
		return err
	}
	if st.PID <= 0 || !processAlive(st.PID) {
		_ = os.Remove(pidFile)
		fmt.Println("Agent CLI Sessions 未在后台运行。")
		return nil
	}
	fmt.Printf("Agent CLI Sessions 运行中 (PID %d)\n", st.PID)
	if strings.TrimSpace(st.Addr) != "" {
		fmt.Printf("访问地址: http://%s\n", st.Addr)
	}
	if strings.TrimSpace(st.LogFile) != "" {
		fmt.Printf("日志文件: %s\n", st.LogFile)
	}
	return nil
}
