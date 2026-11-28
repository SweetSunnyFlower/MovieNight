package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"movie-night/web/internal/auth"
	"movie-night/web/internal/cache"
	"movie-night/web/internal/github"
	"movie-night/web/internal/sitesource"
	"movie-night/web/internal/state"
)

func testUploadedAPK(t *testing.T) []byte {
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

func TestPublicVersionAndAdminFlow(t *testing.T) {
	var githubServer *httptest.Server
	githubServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apk":
			_, _ = w.Write([]byte("apk"))
		default:
			_, _ = w.Write([]byte(`{
				"tag_name":"v1.2.3",
				"name":"Movie Night v1.2.3",
				"body":"release notes",
				"published_at":"2026-11-28T00:00:00Z",
				"assets":[{"name":"app.apk","browser_download_url":"` + githubServer.URL + `/apk","size":3}]
			}`))
		}
	}))
	defer githubServer.Close()

	releases := github.NewClientWithBase("owner", "repo", "", time.Minute, githubServer.Client(), githubServer.URL)
	stateStore, _ := state.NewStore(t.TempDir() + "/state.json")
	cacheManager := cache.NewManager(t.TempDir(), "https://movie.example.com", 3, time.Minute, githubServer.Client())
	sessions := auth.NewSessionManager([]byte("01234567890123456789012345678901"), time.Hour, false, "admin", "secret")
	frontend := fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("<html>admin</html>")}}
	handler := New(releases, cacheManager, stateStore, sessions, nil, nil, fs.FS(frontend)).Handler()

	response := perform(handler, http.MethodGet, "/api/app/version", "", nil)
	if response.Code != http.StatusOK {
		t.Fatalf("public version status = %d body=%s", response.Code, response.Body.String())
	}
	var version appVersionResponse
	if err := json.Unmarshal(response.Body.Bytes(), &version); err != nil {
		t.Fatal(err)
	}
	if version.LatestVersion != "1.2.3" || version.UpdateURL != githubServer.URL+"/apk" {
		t.Fatalf("unexpected public response: %+v", version)
	}

	response = perform(handler, http.MethodGet, "/api/admin/release", "", nil)
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated admin status = %d", response.Code)
	}

	response = perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"wrong"}`, nil)
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("wrong login status = %d", response.Code)
	}
	response = perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"secret"}`, nil)
	if response.Code != http.StatusOK {
		t.Fatalf("login status = %d body=%s", response.Code, response.Body.String())
	}
	cookies := response.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("login did not set cookie")
	}

	response = perform(handler, http.MethodGet, "/api/admin/release", "", cookies[0])
	if response.Code != http.StatusOK {
		t.Fatalf("admin release status = %d body=%s", response.Code, response.Body.String())
	}

	response = perform(handler, http.MethodPut, "/api/admin/force-update", `{"enabled":true}`, cookies[0])
	if response.Code != http.StatusOK {
		t.Fatalf("force update status = %d body=%s", response.Code, response.Body.String())
	}
	response = perform(handler, http.MethodGet, "/api/app/version", "", nil)
	if err := json.Unmarshal(response.Body.Bytes(), &version); err != nil {
		t.Fatal(err)
	}
	if !version.ForceUpdate {
		t.Fatal("force update was not exposed publicly")
	}

	// APKs are only cached after an admin upload; the public API keeps returning
	// the GitHub asset URL until then.
	response = perform(handler, http.MethodGet, "/api/admin/release", "", cookies[0])
	var admin adminReleaseResponse
	if err := json.Unmarshal(response.Body.Bytes(), &admin); err != nil {
		t.Fatal(err)
	}
	if admin.Cache.Status != cache.StatusMissing {
		t.Fatalf("cache should be missing before upload, got %+v", admin.Cache)
	}
	response = perform(handler, http.MethodGet, "/api/app/version", "", nil)
	if err := json.Unmarshal(response.Body.Bytes(), &version); err != nil {
		t.Fatal(err)
	}
	if version.UpdateURL != githubServer.URL+"/apk" {
		t.Fatalf("unexpected update URL before upload: %q", version.UpdateURL)
	}

	uploadedAPK := testUploadedAPK(t)
	response = performMultipart(
		handler,
		"/api/admin/cache/upload",
		"file",
		"custom-upload.apk",
		uploadedAPK,
		cookies[0],
	)
	if response.Code != http.StatusCreated {
		t.Fatalf("upload cache status = %d body=%s", response.Code, response.Body.String())
	}
	var uploaded cache.State
	if err := json.Unmarshal(response.Body.Bytes(), &uploaded); err != nil {
		t.Fatal(err)
	}
	if uploaded.Status != cache.StatusCached || uploaded.AssetName != "app.apk" {
		t.Fatalf("uploaded cache state = %+v", uploaded)
	}

	response = perform(handler, http.MethodGet, "/downloads/1.2.3/app.apk", "", nil)
	if response.Code != http.StatusOK || !bytes.Equal(response.Body.Bytes(), uploadedAPK) {
		t.Fatalf("download route failed: %d %q", response.Code, response.Body.String())
	}

	response = perform(handler, http.MethodGet, "/api/app/version", "", nil)
	if err := json.Unmarshal(response.Body.Bytes(), &version); err != nil {
		t.Fatal(err)
	}
	if version.UpdateURL != "https://movie.example.com/downloads/1.2.3/app.apk" {
		t.Fatalf("cached update URL = %q", version.UpdateURL)
	}

	response = perform(handler, http.MethodGet, "/", "", nil)
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "admin") {
		t.Fatalf("SPA fallback failed: %d %s", response.Code, response.Body.String())
	}
	response = perform(handler, http.MethodGet, "/api/unknown", "", nil)
	if response.Code != http.StatusNotFound {
		t.Fatalf("unknown API status = %d", response.Code)
	}
}

func TestAdminClearReleaseCache(t *testing.T) {
	version := "1.0.0"
	githubServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{
			"tag_name":"v` + version + `",
			"name":"Movie Night v` + version + `",
			"assets":[{"name":"app.apk","browser_download_url":"https://example.com/app.apk","size":3}]
		}`))
	}))
	defer githubServer.Close()

	releases := github.NewClientWithBase("owner", "repo", "", time.Hour, githubServer.Client(), githubServer.URL)
	stateStore, _ := state.NewStore(t.TempDir() + "/state.json")
	cacheManager := cache.NewManager(t.TempDir(), "https://movie.example.com", 3, time.Minute, githubServer.Client())
	sessions := auth.NewSessionManager([]byte("01234567890123456789012345678901"), time.Hour, false, "admin", "secret")
	frontend := fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("<html>admin</html>")}}
	handler := New(releases, cacheManager, stateStore, sessions, nil, nil, fs.FS(frontend)).Handler()

	response := perform(handler, http.MethodPost, "/api/admin/release/cache/clear", "", nil)
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated clear status = %d", response.Code)
	}

	response = perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"secret"}`, nil)
	if response.Code != http.StatusOK {
		t.Fatalf("login status = %d body=%s", response.Code, response.Body.String())
	}
	cookies := response.Result().Cookies()

	response = perform(handler, http.MethodGet, "/api/admin/release", "", cookies[0])
	if response.Code != http.StatusOK {
		t.Fatalf("initial release status = %d body=%s", response.Code, response.Body.String())
	}
	var release adminReleaseResponse
	if err := json.Unmarshal(response.Body.Bytes(), &release); err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.0.0" {
		t.Fatalf("initial version = %q", release.Version)
	}

	version = "1.1.0"
	response = perform(handler, http.MethodPost, "/api/admin/release/cache/clear", "", cookies[0])
	if response.Code != http.StatusOK {
		t.Fatalf("clear status = %d body=%s", response.Code, response.Body.String())
	}

	response = perform(handler, http.MethodGet, "/api/admin/release", "", cookies[0])
	if response.Code != http.StatusOK {
		t.Fatalf("refreshed release status = %d body=%s", response.Code, response.Body.String())
	}
	if err := json.Unmarshal(response.Body.Bytes(), &release); err != nil {
		t.Fatal(err)
	}
	if release.Version != "1.1.0" {
		t.Fatalf("refreshed version = %q", release.Version)
	}
}

func TestAdminSiteSourcesStreamReportsProgressAndPersistsRows(t *testing.T) {
	var apiProbeCalls int
	var sourceServer *httptest.Server
	sourceServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			fmt.Fprintf(w, `<html><body><i id="term-6"></i>
				<a href="%s/sites/760.html">site</a>
				<i id="term-5"></i></body></html>`, sourceServer.URL)
		case "/sites/760.html":
			fmt.Fprintf(w, `<html><head><meta name="description" content="影视采集"></head><body>
				<h1 class="site-name h3 my-3">巨量资源</h1>
				<a href="/archives/favorites/filmtelevisionresources">影视资源</a>
				<p>%s/api/provide/vod/?ac=list</p>
				</body></html>`, sourceServer.URL)
		case "/api/provide/vod/":
			apiProbeCalls++
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"class":[{"type_id":1,"type_name":"电影"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer sourceServer.Close()

	crawler := sitesource.NewCategory(sourceServer.URL, sitesource.CategoryVideo, sourceServer.Client())
	store, err := sitesource.OpenStore(filepath.Join(t.TempDir(), "sources.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	sessions := auth.NewSessionManager([]byte("01234567890123456789012345678901"), time.Hour, false, "admin", "secret")
	server := New(
		nil,
		nil,
		nil,
		sessions,
		map[string]*sitesource.Crawler{sitesource.CategoryVideo: crawler},
		store,
		fs.FS(fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("<html>admin</html>")}}),
	)
	handler := server.Handler()

	login := perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"secret"}`, nil)
	if login.Code != http.StatusOK {
		t.Fatalf("login status = %d body=%s", login.Code, login.Body.String())
	}
	cookies := login.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("login did not set cookie")
	}

	response := perform(
		handler,
		http.MethodGet,
		"/api/admin/site-sources/sync-stream?category=video",
		"",
		cookies[0],
	)
	if response.Code != http.StatusOK {
		t.Fatalf("stream status = %d body=%s", response.Code, response.Body.String())
	}
	if contentType := response.Header().Get("Content-Type"); !strings.HasPrefix(contentType, "text/event-stream") {
		t.Fatalf("content type = %q", contentType)
	}
	body := response.Body.String()
	for _, expected := range []string{
		"event: start",
		`"total":1`,
		"event: progress",
		`"completed":1`,
		`"current":"巨量资源"`,
		`"availability":"unknown"`,
		`"item":{"id":"1","name":"巨量资源"`,
		"event: done",
	} {
		if !strings.Contains(body, expected) {
			t.Fatalf("stream body missing %q:\n%s", expected, body)
		}
	}

	records, err := store.List(context.Background(), sitesource.CategoryVideo)
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 || records[0].Name != "巨量资源" || records[0].Availability != sitesource.AvailabilityUnknown {
		t.Fatalf("persisted records = %+v", records)
	}
	if apiProbeCalls != 0 {
		t.Fatalf("sync probed the API %d times", apiProbeCalls)
	}

	response = perform(
		handler,
		http.MethodPost,
		fmt.Sprintf("/api/admin/site-sources/%d/probe", records[0].ID),
		"",
		cookies[0],
	)
	if response.Code != http.StatusOK {
		t.Fatalf("probe status = %d body=%s", response.Code, response.Body.String())
	}
	var probed siteSourceItem
	if err := json.Unmarshal(response.Body.Bytes(), &probed); err != nil {
		t.Fatal(err)
	}
	if probed.Availability != string(sitesource.AvailabilityAvailable) || apiProbeCalls != 1 {
		t.Fatalf("probe response = %+v, calls=%d", probed, apiProbeCalls)
	}

	response = perform(
		handler,
		http.MethodPost,
		"/api/admin/site-sources",
		`{"category":"video","name":"置顶资源","apiBase":"https://top.example/api/provide/vod/"}`,
		cookies[0],
	)
	if response.Code != http.StatusCreated {
		t.Fatalf("create site status = %d body=%s", response.Code, response.Body.String())
	}
	var created siteSourceItem
	if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	response = perform(
		handler,
		http.MethodPost,
		fmt.Sprintf("/api/admin/site-sources/%s/top", created.ID),
		"",
		cookies[0],
	)
	if response.Code != http.StatusOK {
		t.Fatalf("top site status = %d body=%s", response.Code, response.Body.String())
	}
	var ordered siteSourceResponse
	if err := json.Unmarshal(response.Body.Bytes(), &ordered); err != nil {
		t.Fatal(err)
	}
	if len(ordered.Items) != 2 || ordered.Items[0].Name != "置顶资源" {
		t.Fatalf("ordered sites = %+v", ordered.Items)
	}
}

func performMultipart(
	handler http.Handler,
	pathName string,
	fieldName string,
	fileName string,
	content []byte,
	cookie *http.Cookie,
) *httptest.ResponseRecorder {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile(fieldName, fileName)
	if err != nil {
		panic(err)
	}
	_, _ = part.Write(content)
	_ = writer.Close()

	request := httptest.NewRequest(http.MethodPost, pathName, &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	if cookie != nil {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func perform(handler http.Handler, method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	request := httptest.NewRequest(method, path, reader)
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if cookie != nil {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func newAuthOnlyServer() http.Handler {
	sessions := auth.NewSessionManager([]byte("01234567890123456789012345678901"), time.Hour, false, "admin", "secret")
	return New(nil, nil, nil, sessions, nil, nil, fstest.MapFS{}).Handler()
}

func TestAdminLoginRateLimit(t *testing.T) {
	handler := newAuthOnlyServer()
	for i := 0; i < loginMaxFailures; i++ {
		if code := perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"x"}`, nil).Code; code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d", i, code)
		}
	}
	if code := perform(handler, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"secret"}`, nil).Code; code != http.StatusTooManyRequests {
		t.Fatalf("blocked status = %d", code)
	}
}

func TestAdminRejectsCrossOriginAndLogoutRevokes(t *testing.T) {
	handler := newAuthOnlyServer()
	request := httptest.NewRequest(http.MethodPost, "/api/admin/login", strings.NewReader(`{"username":"admin","password":"secret"}`))
	request.Header.Set("Origin", "https://evil.example")
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("cross-origin login status = %d", recorder.Code)
	}

	request = httptest.NewRequest(http.MethodPost, "/api/admin/login", strings.NewReader(`{"username":"admin","password":"secret"}`))
	request.Header.Set("Origin", "http://"+request.Host)
	recorder = httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("same-origin login status = %d", recorder.Code)
	}
	cookie := recorder.Result().Cookies()[0]
	if code := perform(handler, http.MethodGet, "/api/admin/session", "", cookie).Code; code != http.StatusOK {
		t.Fatalf("session status = %d", code)
	}
	if code := perform(handler, http.MethodPost, "/api/admin/logout", "", cookie).Code; code != http.StatusOK {
		t.Fatalf("logout status = %d", code)
	}
	if code := perform(handler, http.MethodGet, "/api/admin/session", "", cookie).Code; code != http.StatusUnauthorized {
		t.Fatalf("session after logout status = %d", code)
	}
}
