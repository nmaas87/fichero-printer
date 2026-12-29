//go:build windows

package main

import (
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

// openWindow starts Edge (or Chrome) in app mode: a window with no browser
// chrome, on a profile of its own, which puts the window in its own browser
// process so this server can follow it and stop when it closes.
func openWindow(url, profile string) error {
	exe, err := findBrowser()

	if err != nil {
		return err
	}

	if err := os.MkdirAll(profile, 0o700); err != nil {
		return err
	}

	cmd := exec.Command(exe,
		"--app="+url,
		"--user-data-dir="+profile,
		"--no-first-run",
		"--no-default-browser-check",
	)
	// Deliberately not wired to our console: Edge writes its own mojo and
	// updater complaints there, which would read as app errors.

	started := time.Now()

	if err := cmd.Start(); err != nil {
		return err
	}

	go func() {
		err := cmd.Wait()

		if keepServingAfterEarlyExit(started) {
			log.Printf("browser passed the window to an instance already using %s", profile)
			log.Printf("close that window and start again, or pass --profile for a separate one")

			if err != nil {
				log.Printf("browser exit: %v", err)
			}

			return
		}

		shutdown("window closed")
	}()

	return nil
}

// findBrowser prefers Edge, which is on every Windows install, then Chrome.
// FICHERO_BROWSER overrides the search with a path to a browser executable.
func findBrowser() (string, error) {
	if fromEnv := os.Getenv("FICHERO_BROWSER"); fromEnv != "" {
		if _, err := os.Stat(fromEnv); err == nil {
			return fromEnv, nil
		}

		return "", os.ErrNotExist
	}

	var roots []string

	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		if base := os.Getenv(env); base != "" {
			roots = append(roots, base)
		}
	}

	installPaths := []string{
		filepath.Join("Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join("Google", "Chrome", "Application", "chrome.exe"),
	}

	for _, root := range roots {
		for _, install := range installPaths {
			candidate := filepath.Join(root, install)

			if _, err := os.Stat(candidate); err == nil {
				return candidate, nil
			}
		}
	}

	for _, name := range []string{"msedge", "chrome"} {
		if found, err := exec.LookPath(name); err == nil {
			return found, nil
		}
	}

	return "", os.ErrNotExist
}
