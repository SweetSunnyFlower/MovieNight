package cache

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"movie-night/web/internal/github"
)

func TestManagerCachesAPKAndReturnsLocalURL(t *testing.T) {
	content := []byte("apk-content")
	sum := sha256.Sum256(content)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(content)
	}))
	defer server.Close()

	baseURL := "https://movie.example.com"
	manager := NewManager(t.TempDir(), baseURL, 3, 5*time.Second, server.Client())
	asset := github.Asset{
		Name:   "app.apk",
		URL:    server.URL,
		Size:   int64(len(content)),
		Digest: "sha256:" + fmt.Sprintf("%x", sum),
	}
	manager.Ensure("1.2.3", asset, false)

	deadline := time.Now().Add(2 * time.Second)
	for {
		status := manager.Status("1.2.3", asset)
		if status.Status == StatusCached {
			if status.LocalURL != baseURL+"/downloads/1.2.3/app.apk" {
				t.Fatalf("local URL = %q", status.LocalURL)
			}
			break
		}
		if status.Status == StatusFailed {
			t.Fatal(status.Error)
		}
		if time.Now().After(deadline) {
			t.Fatalf("cache did not finish: %+v", status)
		}
		time.Sleep(10 * time.Millisecond)
	}
	path, ok := manager.LocalPath("1.2.3", "app.apk")
	if !ok {
		t.Fatal("cached file missing")
	}
	info, err := os.Stat(path)
	if err != nil || info.Size() != int64(len(content)) {
		t.Fatalf("cached file invalid: info=%v err=%v", info, err)
	}
}
