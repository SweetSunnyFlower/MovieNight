package sitesource

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestCrawlerExtractsValidatedAPIBase(t *testing.T) {
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			fmt.Fprintf(w, `<html><body><i id="term-6"></i>
				<a href="%s/sites/760.html">site</a>
				<i id="term-5"></i></body></html>`, server.URL)
		case "/sites/760.html":
			fmt.Fprintf(w, `<html><head><meta name="description" content="影视采集"></head><body>
				<h1 class="site-name h3 my-3">巨量资源</h1>
				<a href="/archives/favorites/filmtelevisionresources">影视资源</a>
				<p>%s/api/provide/vod/?ac=list</p>
				</body></html>`, server.URL)
		case "/api/provide/vod/":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"class":[{"type_id":1,"type_name":"电影"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	crawler := New(server.URL, filepath.Join(t.TempDir(), "sources.json"), time.Hour, server.Client())
	result, err := crawler.List(context.Background(), true)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Items) != 1 {
		t.Fatalf("items = %d", len(result.Items))
	}
	item := result.Items[0]
	if item.Name != "巨量资源" || !item.Valid {
		t.Fatalf("unexpected item: %+v", item)
	}
	if item.APIBase != server.URL+"/api/provide/vod/" {
		t.Fatalf("api base = %q", item.APIBase)
	}
}

func TestParseHomepageEntriesSelectsXSection(t *testing.T) {
	content := `<i id="term-6"></i><a href="/sites/760.html"></a>
		<i id="term-5"></i><a href="/sites/814.html"></a>
		<i id="term-52"></i>`
	entries := parseHomepageEntries(content, "https://example.com", "term-5")
	if len(entries) != 1 || entries[0].ID != "814" {
		t.Fatalf("entries = %+v", entries)
	}
}
