package api

import (
	"encoding/json"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"path"
	"strings"
	"time"

	"movie-night/web/internal/auth"
	"movie-night/web/internal/cache"
	"movie-night/web/internal/github"
	"movie-night/web/internal/sitesource"
	"movie-night/web/internal/state"
)

type Server struct {
	releases    *github.Client
	cache       *cache.Manager
	state       *state.Store
	sessions    *auth.SessionManager
	siteSources map[string]*sitesource.Crawler
	frontend    fs.FS
}

func New(
	releases *github.Client,
	cacheManager *cache.Manager,
	stateStore *state.Store,
	sessions *auth.SessionManager,
	siteSources map[string]*sitesource.Crawler,
	frontend fs.FS,
) *Server {
	return &Server{
		releases:    releases,
		cache:       cacheManager,
		state:       stateStore,
		sessions:    sessions,
		siteSources: siteSources,
		frontend:    frontend,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/app/version", s.publicVersion)
	mux.HandleFunc("/api/site-sources", s.publicSiteSources)
	mux.HandleFunc("/api/admin/login", s.adminLogin)
	mux.HandleFunc("/api/admin/logout", s.adminLogout)
	mux.Handle("/api/admin/session", s.requireAdmin(http.HandlerFunc(s.adminSession)))
	mux.Handle("/api/admin/release", s.requireAdmin(http.HandlerFunc(s.adminRelease)))
	mux.Handle("/api/admin/cache/retry", s.requireAdmin(http.HandlerFunc(s.adminCacheRetry)))
	mux.Handle("/api/admin/force-update", s.requireAdmin(http.HandlerFunc(s.adminForceUpdate)))
	mux.HandleFunc("/downloads/", s.downloadAPK)
	mux.HandleFunc("/", s.spa)
	return securityHeaders(logRequests(mux))
}

func (s *Server) publicSiteSources(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	if s.siteSources == nil {
		writeError(w, http.StatusServiceUnavailable, "站点抓取服务未启用")
		return
	}
	category := r.URL.Query().Get("category")
	if category == "" {
		category = sitesource.CategoryVideo
	}
	source, ok := s.siteSources[category]
	if !ok {
		writeError(w, http.StatusBadRequest, "未知站点分类")
		return
	}
	result, err := source.List(r.Context(), r.URL.Query().Get("refresh") == "1")
	if err != nil {
		writeError(w, http.StatusBadGateway, "抓取资源站失败")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type appVersionResponse struct {
	LatestVersion string `json:"latestVersion"`
	ForceUpdate   bool   `json:"forceUpdate"`
	UpdateURL     string `json:"updateUrl"`
	ReleaseNotes  string `json:"releaseNotes,omitempty"`
	Size          int64  `json:"size,omitempty"`
}

func (s *Server) publicVersion(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	release, err := s.releases.Latest(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "无法获取最新版本")
		return
	}
	force, err := s.state.ForceUpdate(release.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取更新状态失败")
		return
	}
	cacheState := s.cache.Status(release.Version, release.Asset)
	updateURL := release.Asset.URL
	if cacheState.Status == cache.StatusCached {
		updateURL = cacheState.LocalURL
	} else {
		s.cache.Ensure(release.Version, release.Asset, false)
	}
	writeJSON(w, http.StatusOK, appVersionResponse{
		LatestVersion: release.Version,
		ForceUpdate:   force,
		UpdateURL:     updateURL,
		ReleaseNotes:  release.Notes,
		Size:          release.Asset.Size,
	})
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) adminLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	var body loginRequest
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body) != nil {
		writeError(w, http.StatusBadRequest, "请求格式无效")
		return
	}
	if !s.sessions.Authenticate(body.Username, body.Password) {
		writeError(w, http.StatusUnauthorized, "用户名或密码错误")
		return
	}
	if err := s.sessions.Issue(w, body.Username); err != nil {
		writeError(w, http.StatusInternalServerError, "登录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": body.Username})
}

func (s *Server) adminLogout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	s.sessions.Clear(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminSession(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": s.sessions.Username()})
}

type adminReleaseResponse struct {
	Version     string                `json:"version"`
	Tag         string                `json:"tag"`
	Name        string                `json:"name"`
	Notes       string                `json:"notes"`
	PublishedAt time.Time             `json:"publishedAt"`
	ForceUpdate bool                  `json:"forceUpdate"`
	Asset       adminAsset            `json:"asset"`
	Cache       cache.State           `json:"cache"`
	Recent      []cache.CachedVersion `json:"recent"`
}

type adminAsset struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	Size int64  `json:"size"`
}

func (s *Server) adminRelease(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	release, err := s.releases.Latest(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "无法获取 GitHub Release")
		return
	}
	force, err := s.state.ForceUpdate(release.Version)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取更新状态失败")
		return
	}
	writeJSON(w, http.StatusOK, adminReleaseResponse{
		Version:     release.Version,
		Tag:         release.Tag,
		Name:        release.Name,
		Notes:       release.Notes,
		PublishedAt: release.PublishedAt,
		ForceUpdate: force,
		Asset:       adminAsset{Name: release.Asset.Name, URL: release.Asset.URL, Size: release.Asset.Size},
		Cache:       s.cache.Status(release.Version, release.Asset),
		Recent:      s.cache.ListCached(),
	})
}

func (s *Server) adminCacheRetry(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	release, err := s.releases.Latest(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "无法获取 GitHub Release")
		return
	}
	writeJSON(w, http.StatusAccepted, s.cache.Ensure(release.Version, release.Asset, true))
}

func (s *Server) adminForceUpdate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		methodNotAllowed(w)
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&body) != nil {
		writeError(w, http.StatusBadRequest, "请求格式无效")
		return
	}
	release, err := s.releases.Latest(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "无法获取 GitHub Release")
		return
	}
	if err := s.state.SetForceUpdate(release.Version, body.Enabled); err != nil {
		writeError(w, http.StatusInternalServerError, "保存更新状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"forceUpdate": body.Enabled})
}

func (s *Server) downloadAPK(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		methodNotAllowed(w)
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/downloads/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 {
		http.NotFound(w, r)
		return
	}
	filePath, ok := s.cache.LocalPath(parts[0], parts[1])
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.android.package-archive")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	http.ServeFile(w, r, filePath)
}

func (s *Server) spa(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		methodNotAllowed(w)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/") {
		http.NotFound(w, r)
		return
	}
	requestPath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if requestPath == "" {
		requestPath = "index.html"
	}
	content, err := fs.ReadFile(s.frontend, requestPath)
	if err != nil {
		requestPath = "index.html"
		content, err = fs.ReadFile(s.frontend, requestPath)
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType(requestPath))
	if requestPath == "index.html" {
		w.Header().Set("Cache-Control", "no-cache")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	if r.Method == http.MethodHead {
		return
	}
	_, _ = w.Write(content)
}

func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.sessions.Valid(r) {
			writeError(w, http.StatusUnauthorized, "请先登录")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func methodNotAllowed(w http.ResponseWriter) {
	writeError(w, http.StatusMethodNotAllowed, "method not allowed")
}

func contentType(name string) string {
	if value := mime.TypeByExtension(path.Ext(name)); value != "" {
		return value
	}
	return "application/octet-stream"
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(started).Round(time.Millisecond))
	})
}
