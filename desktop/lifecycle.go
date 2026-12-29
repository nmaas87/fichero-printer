package main

import (
	"log"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"
)

var (
	currentServer *http.Server
	shutOnce      sync.Once
)

// shutdown stops serving and leaves. The window is the app: once it is gone
// there is nothing left to talk to the printer.
func shutdown(reason string) {
	shutOnce.Do(func() {
		log.Print(reason)

		if currentServer != nil {
			_ = currentServer.Close()
		}

		os.Exit(0)
	})
}

func watchSignals() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)

	go func() {
		<-stop
		shutdown("interrupted")
	}()
}

// keepServingAfterEarlyExit decides whether a browser process that vanished
// right after launch opened a window somewhere else (an Edge instance already
// running on this profile) instead of closing one. In that case the server has
// to stay up, because the window shown is being served by it.
func keepServingAfterEarlyExit(started time.Time) bool {
	return time.Since(started) < 3*time.Second
}
