//go:build !windows

package main

import (
	"os"
	"os/exec"
	"runtime"
)

// openWindow hands the url to the desktop's default browser. No browser process
// of our own is involved, so the server keeps running until Ctrl+C; a Chromium
// browser is still required for WebUSB and Web Bluetooth.
func openWindow(url, _ string) error {
	opener := "xdg-open"

	if runtime.GOOS == "darwin" {
		opener = "open"
	}

	path, err := exec.LookPath(opener)

	if err != nil {
		return err
	}

	cmd := exec.Command(path, url)
	cmd.Stdout = os.Stderr
	cmd.Stderr = os.Stderr

	return cmd.Start()
}
