// Command fichero-printer-app runs the web app as a desktop app.
//
// The app talks to the printer through WebUSB and Web Bluetooth, both of which
// need a Chromium browser on a secure origin, so this binary does not try to be
// a browser: it serves the built files from web/dist on a fixed localhost port
// and opens them in an Edge/Chrome app window. localhost is a secure context, so
// the printer permission dialogs work exactly as they do in the browser, and
// keeping the port fixed keeps the browser's device grants across launches.
package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

//go:embed all:dist
var embedded embed.FS

const (
	defaultPort = 46821
	appName     = "fichero-printer"
)

func main() {
	port := flag.Int("port", defaultPort, "localhost port; device grants are kept per origin, so keep it fixed")
	profile := flag.String("profile", "", "browser profile directory (default: <local app data>/"+appName+"/profile)")
	serveOnly := flag.Bool("no-browser", false, "serve without opening a window")
	flag.Parse()

	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	url := fmt.Sprintf("http://%s/", addr)

	listener, err := net.Listen("tcp", addr)

	if err != nil {
		// Another copy of this app owns the port, so all that is left to do is
		// show a window on it.
		if httpOk(addr) {
			log.Printf("another instance is serving %s, opening a window", url)

			if err := openWindow(url, profileDir(*profile)); err != nil {
				log.Fatalf("opening a window: %v", err)
			}

			return
		}

		log.Fatalf("cannot listen on %s: that port is in use by something else (try --port)", addr)
	}

	sub, err := fs.Sub(embedded, "dist")

	if err != nil {
		listener.Close()
		log.Fatalf("no app embedded: %v", err)
	}

	currentServer = &http.Server{Handler: fileServer(sub)}

	watchSignals()

	go func() {
		if err := currentServer.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Fatalf("serving %s: %v", addr, err)
		}
	}()

	log.Printf("Fichero label printer app on %s", url)

	if *serveOnly {
		log.Print("--no-browser set, press Ctrl+C to stop")
		select {}
	}

	err = openWindow(url, profileDir(*profile))

	if err != nil {
		log.Printf("could not start a browser window: %v", err)
		log.Printf("open %s in Edge or Chrome by hand, Ctrl+C stops the server", url)
		select {}
	}

	log.Print("window open; closing it or pressing Ctrl+C stops the app")
	select {}
}

// profileDir uses a dedicated browser profile so the app window runs in its own
// browser process: that is what lets the server notice the window closing.
func profileDir(flagValue string) string {
	if flagValue != "" {
		return flagValue
	}

	base, err := os.UserCacheDir()

	if err != nil {
		base = os.TempDir()
	}

	return filepath.Join(base, appName, "profile")
}

// fileServer serves the built app with the content types right, falling back to
// index.html so the single page app can be reloaded from any path.
func fileServer(root fs.FS) http.Handler {
	mime := map[string]string{
		".html":        "text/html; charset=utf-8",
		".js":          "text/javascript; charset=utf-8",
		".css":         "text/css; charset=utf-8",
		".json":        "application/json; charset=utf-8",
		".svg":         "image/svg+xml",
		".png":         "image/png",
		".jpg":         "image/jpeg",
		".gif":         "image/gif",
		".ico":         "image/x-icon",
		".woff":        "font/woff",
		".woff2":       "font/woff2",
		".ttf":         "font/ttf",
		".webmanifest": "application/manifest+json",
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			w.Header().Set("Cache-Control", "no-store")
			_, _ = w.Write([]byte("ok"))

			return
		}

		name := filepath.ToSlash(strings.TrimPrefix(r.URL.Path, "/"))

		if name == "" {
			name = "index.html"
		}

		if info, err := fs.Stat(root, name); err != nil || info.IsDir() {
			name = "index.html"
		}

		if kind, known := mime[strings.ToLower(filepath.Ext(name))]; known {
			w.Header().Set("Content-Type", kind)
		}

		// Asset file names carry their content hash, index.html does not, so
		// index.html must not be cached or a new build stays invisible.
		if name == "index.html" {
			w.Header().Set("Cache-Control", "no-store")
		}

		http.ServeFileFS(w, r, root, name)
	})
}

func httpOk(addr string) bool {
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get("http://" + addr + "/healthz")

	if err != nil {
		return false
	}

	defer resp.Body.Close()

	return resp.StatusCode == http.StatusOK
}
