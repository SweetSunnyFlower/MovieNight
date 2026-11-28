package sitesource

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCrawlerExtractsAPIBase(t *testing.T) {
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

	crawler := New(server.URL, server.Client())
	var progressMu sync.Mutex
	progresses := make([]Progress, 0)
	result, err := crawler.FetchWithProgress(context.Background(), func(progress Progress) {
		progressMu.Lock()
		progresses = append(progresses, progress)
		progressMu.Unlock()
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Items) != 1 {
		t.Fatalf("items = %d", len(result.Items))
	}
	item := result.Items[0]
	if item.Name != "巨量资源" {
		t.Fatalf("unexpected item: %+v", item)
	}
	if item.APIBase != server.URL+"/api/provide/vod/" {
		t.Fatalf("api base = %q", item.APIBase)
	}
	if len(progresses) != 2 || progresses[0].Stage != "start" || progresses[1].Completed != 1 || progresses[1].Item == nil {
		t.Fatalf("progresses = %+v", progresses)
	}
}

func TestCrawlerDoesNotProbeAPIBaseDuringSync(t *testing.T) {
	var apiCalls atomic.Int32
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			fmt.Fprintf(w, `<html><body><i id="term-6"></i>
				<a href="%s/sites/760.html">site</a>
				<i id="term-5"></i></body></html>`, server.URL)
		case "/sites/760.html":
			fmt.Fprintf(w, `<html><head><meta name="description" content="影视采集"></head><body>
				<h1 class="site-name">待探测资源</h1>
				<a href="/archives/favorites/filmtelevisionresources">影视资源</a>
				<p>%s/api/provide/vod/?ac=list</p>
				</body></html>`, server.URL)
		case "/api/provide/vod/":
			apiCalls.Add(1)
			http.Error(w, "probe should not run", http.StatusInternalServerError)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	crawler := New(server.URL, server.Client())
	var progressWithItem *Progress
	result, err := crawler.FetchWithProgress(context.Background(), func(progress Progress) {
		if progress.Item != nil {
			copied := progress
			progressWithItem = &copied
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if apiCalls.Load() != 0 {
		t.Fatalf("API was probed %d times during sync", apiCalls.Load())
	}
	if len(result.Items) != 1 || result.Items[0].APIBase != server.URL+"/api/provide/vod/" {
		t.Fatalf("items = %+v", result.Items)
	}
	if progressWithItem == nil || progressWithItem.Item == nil || progressWithItem.Item.Name != "待探测资源" {
		t.Fatalf("progress item = %+v", progressWithItem)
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

func TestCrawlerRunsAtMostTenSiteChecksConcurrently(t *testing.T) {
	const total = 12
	release := make(chan struct{})
	var releaseOnce sync.Once
	unblock := func() { releaseOnce.Do(func() { close(release) }) }
	reachedLimit := make(chan struct{})
	var reachedOnce sync.Once
	var active atomic.Int32
	var maximum atomic.Int32

	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			var links strings.Builder
			links.WriteString(`<html><body><i id="term-6"></i>`)
			for index := 0; index < total; index++ {
				fmt.Fprintf(&links, `<a href="%s/sites/%d.html">site</a>`, server.URL, index)
			}
			links.WriteString(`<i id="term-5"></i></body></html>`)
			_, _ = w.Write([]byte(links.String()))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/sites/") {
			current := active.Add(1)
			for {
				previous := maximum.Load()
				if current <= previous || maximum.CompareAndSwap(previous, current) {
					break
				}
			}
			if current == 10 {
				reachedOnce.Do(func() { close(reachedLimit) })
			}
			<-release
			active.Add(-1)
			fmt.Fprintf(w, `<html><head><meta name="description" content="影视采集"></head><body>
				<h1 class="site-name">站点 %s</h1>
				<a href="/archives/favorites/filmtelevisionresources">影视资源</a>
				<p>%s/api/provide/vod/?ac=list</p>
				</body></html>`, strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/sites/"), ".html"), server.URL)
			return
		}
		if r.URL.Path == "/api/provide/vod/" {
			_, _ = w.Write([]byte(`{"class":[{"type_id":1,"type_name":"电影"}]}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer server.Close()
	defer unblock()

	crawler := New(server.URL, server.Client())
	done := make(chan error, 1)
	go func() {
		_, err := crawler.Fetch(context.Background())
		done <- err
	}()

	select {
	case <-reachedLimit:
	case <-time.After(2 * time.Second):
		t.Fatalf("crawler did not reach concurrency limit; active=%d", active.Load())
	}
	if got := maximum.Load(); got != 10 {
		t.Fatalf("maximum concurrency = %d, want 10", got)
	}
	unblock()

	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("crawler did not finish")
	}
	if got := maximum.Load(); got > 10 {
		t.Fatalf("maximum concurrency exceeded limit: %d", got)
	}
}

func TestCrawlerRetriesTransientSourceErrors(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			w.Header().Set("Retry-After", "0")
			http.Error(w, "rate limited", http.StatusTooManyRequests)
			return
		}
		_, _ = w.Write([]byte("ok"))
	}))
	defer server.Close()

	crawler := New(server.URL, server.Client())
	crawler.maxAttempts = 2
	crawler.retryBaseDelay = time.Millisecond

	body, err := crawler.get(context.Background(), server.URL)
	if err != nil {
		t.Fatal(err)
	}
	if body != "ok" {
		t.Fatalf("body = %q", body)
	}
	if calls.Load() != 2 {
		t.Fatalf("calls = %d, want 2", calls.Load())
	}
}
