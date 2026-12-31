// dilovod.exe: opens the setup wizard or the control panel (start.ps1 next to it) without a
// console window. The Windows tasks («dilovod daily copy», «dilovod status») run through it too:
// powershell.exe itself flashes a console even with -WindowStyle Hidden.
//
// Everything after the name goes to start.ps1: dilovod.exe -Status. start.cmd stays for a
// computer whose antivirus or policy does not let an unsigned .exe run.
//
// Icon and manifest: rsrc_windows_amd64.syso, made by make_rsrc.py; go build takes it by itself.
package main

import (
	"bytes"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const createNoWindow = 0x08000000

func main() {
	self, err := os.Executable()
	if err != nil {
		say(err.Error())
		os.Exit(1)
	}
	dir := filepath.Dir(self)
	script := filepath.Join(dir, "start.ps1")
	if _, err := os.Stat(script); err != nil {
		// opened from inside the zip: Windows takes out this one file only
		say("Поруч немає файлу start.ps1.\n\nСпочатку розпакуйте весь архів (права кнопка → «Витягти все…»), потім запустіть dilovod.exe з розпакованої папки.")
		os.Exit(1)
	}
	shell := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	args := append([]string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script}, os.Args[1:]...)
	cmd := exec.Command(shell, args...)
	cmd.Dir = dir
	// no HideWindow here: it would hide the panel's own window as well
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	cmd.WaitDelay = 2 * time.Second // what the panel started may still hold its stderr
	err = cmd.Run()
	if err == nil || errors.Is(err, exec.ErrWaitDelay) {
		return
	}
	if !background(os.Args[1:]) {
		say("Діловод не запустився. Спробуйте start.cmd у цій самій папці.\n\n" + reason(stderr.String(), err))
	}
	os.Exit(1)
}

// background: a Windows task, nobody is there to press «OK».
func background(args []string) bool {
	for _, a := range args {
		if strings.EqualFold(a, "-Status") || strings.EqualFold(a, "-DailyCopy") {
			return true
		}
	}
	return false
}

func reason(stderr string, err error) string {
	text := []rune(strings.TrimSpace(strings.ToValidUTF8(stderr, "?")))
	if len(text) == 0 {
		return err.Error()
	}
	if len(text) > 800 {
		text = text[:800]
	}
	return string(text)
}

func say(text string) {
	const iconWarning = 0x30
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString("Діловод")
	_, _, _ = syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), iconWarning)
}
