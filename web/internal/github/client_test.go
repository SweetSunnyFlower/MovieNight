package github

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestLatestNormalizesVersionAndSelectsLargestAPK(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"tag_name":"v1.2.3",
			"name":"Movie Night v1.2.3",
			"body":"notes",
			"published_at":"2026-11-28T00:00:00Z",
			"draft":false,
			"prerelease":false,
			"assets":[
				{"name":"small.apk","browser_download_url":"https://example.com/small.apk","size":10,"digest":"sha256:abc"},
				{"name":"notes.txt","browser_download_url":"https://example.com/notes.txt","size":100},
				{"name":"large.apk","browser_download_url":"https://example.com/large.apk","size":20,"digest":"sha256:def"}
			]
		}`))
	}))
	defer server.Close()

	client := NewClientWithBase("owner", "repo", "", time.Minute, server.Client(), server.URL)
	release, err := client.Latest(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.2.3" {
		t.Fatalf("version = %q", release.Version)
	}
	if release.Asset.Name != "large.apk" || release.Asset.Size != 20 {
		t.Fatalf("unexpected asset: %+v", release.Asset)
	}
}

func TestLatestFallsBackToCachedRelease(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if calls > 1 {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		_, _ = w.Write([]byte(`{
			"tag_name":"v1.0.0",
			"assets":[{"name":"app.apk","browser_download_url":"https://example.com/app.apk","size":12}]
		}`))
	}))
	defer server.Close()

	client := NewClientWithBase("owner", "repo", "", 0, server.Client(), server.URL)
	if _, err := client.Latest(context.Background()); err != nil {
		t.Fatal(err)
	}
	release, err := client.Latest(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.0.0" {
		t.Fatalf("unexpected fallback release: %+v", release)
	}
}

func TestInvalidateCacheFetchesLatestRelease(t *testing.T) {
	version := "1.0.0"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{
			"tag_name":"v` + version + `",
			"assets":[{"name":"app.apk","browser_download_url":"https://example.com/app.apk","size":12}]
		}`))
	}))
	defer server.Close()

	client := NewClientWithBase("owner", "repo", "", time.Hour, server.Client(), server.URL)
	release, err := client.Latest(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.0.0" {
		t.Fatalf("first version = %q", release.Version)
	}

	version = "1.1.0"
	release, err = client.Latest(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.0.0" {
		t.Fatalf("cached version = %q", release.Version)
	}

	client.InvalidateCache()
	release, err = client.Latest(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.1.0" {
		t.Fatalf("refreshed version = %q", release.Version)
	}
}
