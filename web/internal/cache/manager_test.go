package cache

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"movie-night/web/internal/github"
)

func testAPK(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	for _, name := range []string{"AndroidManifest.xml", "classes.dex"} {
		file, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = file.Write([]byte("test"))
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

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

func TestManagerStoresUploadedAPKImmediately(t *testing.T) {
	content := testAPK(t)
	manager := NewManager(t.TempDir(), "https://movie.example.com", 3, time.Minute, nil)
	asset := github.Asset{Name: "Movie-Night-v1.2.3.apk", Size: 999}

	state, err := manager.StoreUploaded(context.Background(), "1.2.3", asset, bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	if state.Status != StatusCached || state.Bytes != int64(len(content)) {
		t.Fatalf("uploaded state = %+v", state)
	}
	if status := manager.Status("1.2.3", asset); status.Status != StatusCached {
		t.Fatalf("status after upload = %+v", status)
	}
	path, ok := manager.LocalPath("1.2.3", asset.Name)
	if !ok {
		t.Fatal("uploaded APK missing")
	}
	stored, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(stored, content) {
		t.Fatalf("stored APK mismatch: err=%v", err)
	}
}

func TestManagerRejectsInvalidUploadWithoutReplacingCache(t *testing.T) {
	content := testAPK(t)
	manager := NewManager(t.TempDir(), "https://movie.example.com", 3, time.Minute, nil)
	asset := github.Asset{Name: "Movie-Night-v1.2.3.apk", Size: int64(len(content))}

	if _, err := manager.StoreUploaded(context.Background(), "1.2.3", asset, bytes.NewReader(content)); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.StoreUploaded(context.Background(), "1.2.3", asset, bytes.NewReader([]byte("not an apk"))); err == nil {
		t.Fatal("invalid APK upload unexpectedly succeeded")
	}
	path, ok := manager.LocalPath("1.2.3", asset.Name)
	if !ok {
		t.Fatal("original cache was removed")
	}
	stored, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(stored, content) {
		t.Fatalf("original cache changed: err=%v", err)
	}
}

func TestLocalPathRejectsNonAPK(t *testing.T) {
	dir := t.TempDir()
	manager := NewManager(dir, "http://localhost", 2, time.Minute, &http.Client{})
	versionDir := filepath.Join(dir, "versions", "1.2.3")
	if err := os.MkdirAll(versionDir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"app.apk", "app.apk.part", "app.apk.upload.part", "app.apk.meta.json", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(versionDir, name), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
		_, ok := manager.LocalPath("1.2.3", name)
		if ok != (name == "app.apk") {
			t.Fatalf("LocalPath(%q) ok = %v", name, ok)
		}
	}
}

func TestEnsureRejectsUnsafeSegments(t *testing.T) {
	manager := NewManager(t.TempDir(), "https://x", 1, time.Second, nil)
	for _, tc := range []struct{ version, name string }{
		{"../evil", "app.apk"},
		{"1.0.0", "../app.apk"},
		{"", "app.apk"},
		{"1.0.0", ".."},
	} {
		if _, err := manager.Ensure(tc.version, github.Asset{Name: tc.name}, false); err == nil {
			t.Fatalf("Ensure(%q, %q) accepted unsafe input", tc.version, tc.name)
		}
	}
}

func TestPruneSkipsActiveAndCurrentVersions(t *testing.T) {
	dir := t.TempDir()
	manager := NewManager(dir, "https://x", 1, time.Second, nil)
	root := filepath.Join(dir, "versions")
	base := time.Now().Add(-time.Hour)
	for i, v := range []string{"1.0.0", "1.1.0", "1.2.0", "1.3.0"} {
		path := filepath.Join(root, v)
		if err := os.MkdirAll(path, 0o755); err != nil {
			t.Fatal(err)
		}
		mod := base.Add(time.Duration(i) * time.Minute)
		if err := os.Chtimes(path, mod, mod); err != nil {
			t.Fatal(err)
		}
	}
	manager.jobs[jobKey("1.0.0", "app.apk")] = &job{state: State{Version: "1.0.0", AssetName: "app.apk", Status: StatusDownloading}}
	manager.prune("1.1.0")
	for v, want := range map[string]bool{"1.0.0": true, "1.1.0": true, "1.2.0": false, "1.3.0": true} {
		_, err := os.Stat(filepath.Join(root, v))
		if got := err == nil; got != want {
			t.Fatalf("version %s exists=%v want %v", v, got, want)
		}
	}
}
