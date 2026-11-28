package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"net/url"
	"path"
	"path/filepath"
	"strconv"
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
	siteStore   *sitesource.Store
	frontend    fs.FS
	logins      *loginLimiter
	// publicHost is an extra accepted Origin host (from publicBaseURL), for reverse proxies that rewrite Host.
	publicHost string
}

func New(
	releases *github.Client,
	cacheManager *cache.Manager,
	stateStore *state.Store,
	sessions *auth.SessionManager,
	siteSources map[string]*sitesource.Crawler,
	siteStore *sitesource.Store,
	frontend fs.FS,
) *Server {
	return &Server{
		releases:    releases,
		cache:       cacheManager,
		state:       stateStore,
		sessions:    sessions,
		siteSources: siteSources,
		siteStore:   siteStore,
		frontend:    frontend,
		logins:      newLoginLimiter(),
	}
}

// SetPublicBaseURL registers the public base URL whose host is accepted as a same-origin Origin.
func (s *Server) SetPublicBaseURL(raw string) {
	if parsed, err := url.Parse(raw); err == nil {
		s.publicHost = parsed.Host
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/app/version", s.publicVersion)
	mux.HandleFunc("/api/site-sources", s.publicSiteSources)
	mux.Handle("/api/admin/site-sources", s.requireAdmin(http.HandlerFunc(s.adminSiteSources)))
	mux.Handle("/api/admin/site-sources/sync-stream", s.requireAdmin(http.HandlerFunc(s.adminSiteSourcesStream)))
	mux.Handle("/api/admin/site-sources/", s.requireAdmin(http.HandlerFunc(s.adminSiteSourceItem)))
	mux.HandleFunc("/api/admin/login", s.adminLogin)
	mux.HandleFunc("/api/admin/logout", s.adminLogout)
	mux.Handle("/api/admin/session", s.requireAdmin(http.HandlerFunc(s.adminSession)))
	mux.Handle("/api/admin/release", s.requireAdmin(http.HandlerFunc(s.adminRelease)))
	mux.Handle("/api/admin/release/cache/clear", s.requireAdmin(http.HandlerFunc(s.adminReleaseCacheClear)))
	mux.Handle("/api/admin/cache/retry", s.requireAdmin(http.HandlerFunc(s.adminCacheRetry)))
	mux.Handle("/api/admin/cache/upload", s.requireAdmin(http.HandlerFunc(s.adminCacheUpload)))
	mux.Handle("/api/admin/force-update", s.requireAdmin(http.HandlerFunc(s.adminForceUpdate)))
	mux.HandleFunc("/downloads/", s.downloadAPK)
	mux.HandleFunc("/", s.spa)
	return securityHeaders(logRequests(s.checkOrigin(mux)))
}

func (s *Server) publicSiteSources(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	if s.siteStore == nil {
		writeError(w, http.StatusServiceUnavailable, "站点数据库未启用")
		return
	}
	category := r.URL.Query().Get("category")
	if category == "" {
		category = sitesource.CategoryVideo
	}
	if _, ok := s.siteSources[category]; !ok {
		writeError(w, http.StatusBadRequest, "未知站点分类")
		return
	}
	// 公开接口只读：刷新/抓取会覆盖探测结果，只允许管理员通过 sync-stream 触发。
	records, err := s.siteStore.List(r.Context(), category)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取站点数据失败")
		return
	}
	writeJSON(w, http.StatusOK, buildSiteSourceResult(category, records))
}

type siteSourceItem struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	RootURL      string `json:"rootUrl"`
	APIBase      string `json:"apiBase"`
	Description  string `json:"description"`
	Availability string `json:"availability"`
	Valid        bool   `json:"valid"`
	Error        string `json:"error,omitempty"`
	CheckedAt    int64  `json:"checkedAt,omitempty"`
	SortOrder    int64  `json:"sortOrder"`
}

type siteSourceResponse struct {
	Category  string           `json:"category"`
	Source    string           `json:"source"`
	FetchedAt string           `json:"fetchedAt"`
	Items     []siteSourceItem `json:"items"`
}

func buildSiteSourceResult(category string, records []sitesource.Record) siteSourceResponse {
	items := make([]siteSourceItem, 0, len(records))
	var latest int64
	for _, record := range records {
		if record.UpdatedAt > latest {
			latest = record.UpdatedAt
		}
		items = append(items, buildSiteSourceItem(record))
	}
	result := siteSourceResponse{
		Category: category,
		Source:   sitesource.DefaultSourceURL,
		Items:    items,
	}
	if latest > 0 {
		result.FetchedAt = time.Unix(latest, 0).UTC().Format(time.RFC3339)
	}
	return result
}

func buildSiteSourceItem(record sitesource.Record) siteSourceItem {
	return siteSourceItem{
		ID:           strconv.FormatInt(record.ID, 10),
		Name:         record.Name,
		RootURL:      record.RootURL,
		APIBase:      record.APIBase,
		Description:  record.Description,
		Availability: string(record.Availability),
		Valid:        record.Availability == sitesource.AvailabilityAvailable,
		Error:        record.Error,
		CheckedAt:    record.CheckedAt,
		SortOrder:    record.SortOrder,
	}
}

type siteSourceMutation struct {
	Category    string `json:"category"`
	Name        string `json:"name"`
	RootURL     string `json:"rootUrl"`
	APIBase     string `json:"apiBase"`
	Description string `json:"description"`
}

func (s *Server) adminSiteSources(w http.ResponseWriter, r *http.Request) {
	if s.siteStore == nil {
		writeError(w, http.StatusServiceUnavailable, "站点数据库未启用")
		return
	}
	if r.Method == http.MethodGet {
		category := r.URL.Query().Get("category")
		if category == "" {
			category = sitesource.CategoryVideo
		}
		records, err := s.siteStore.List(r.Context(), category)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "读取站点数据失败")
			return
		}
		writeJSON(w, http.StatusOK, buildSiteSourceResult(category, records))
		return
	}
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	var body siteSourceMutation
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body) != nil {
		writeError(w, http.StatusBadRequest, "请求格式无效")
		return
	}
	if !validCategory(body.Category) || strings.TrimSpace(body.Name) == "" || strings.TrimSpace(body.APIBase) == "" {
		writeError(w, http.StatusBadRequest, "分类、名称和 API 地址不能为空")
		return
	}
	record, err := s.siteStore.Create(r.Context(), sitesource.Record{
		Category:    body.Category,
		Name:        strings.TrimSpace(body.Name),
		RootURL:     strings.TrimSpace(body.RootURL),
		APIBase:     strings.TrimSpace(body.APIBase),
		Description: strings.TrimSpace(body.Description),
	})
	if err != nil {
		writeError(w, http.StatusConflict, "站点已存在或保存失败")
		return
	}
	writeJSON(w, http.StatusCreated, buildSiteSourceItem(record))
}

type siteSourceStreamStart struct {
	Category string `json:"category"`
	Total    int    `json:"total"`
}

type siteSourceStreamProgress struct {
	Stage     string          `json:"stage"`
	Total     int             `json:"total"`
	Completed int             `json:"completed"`
	Current   string          `json:"current,omitempty"`
	Item      *siteSourceItem `json:"item,omitempty"`
}

type siteSourceStreamDone struct {
	Items int `json:"items"`
	Total int `json:"total"`
}

func (s *Server) adminSiteSourcesStream(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	category := r.URL.Query().Get("category")
	if category == "" {
		category = sitesource.CategoryVideo
	}
	if !validCategory(category) {
		writeError(w, http.StatusBadRequest, "未知站点分类")
		return
	}
	source := s.siteSources[category]
	if source == nil {
		writeError(w, http.StatusServiceUnavailable, "站点抓取服务未启用")
		return
	}
	if s.siteStore == nil {
		writeError(w, http.StatusServiceUnavailable, "站点数据库未启用")
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "服务器不支持流式响应")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	// Long-lived stream: clear the server-wide read deadline so it doesn't cancel the request context.
	_ = http.NewResponseController(w).SetReadDeadline(time.Time{})
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	type crawlResult struct {
		result sitesource.Result
		err    error
	}
	progressCh := make(chan sitesource.Progress)
	resultCh := make(chan crawlResult, 1)
	go func() {
		result, err := source.FetchWithProgress(r.Context(), func(progress sitesource.Progress) {
			select {
			case progressCh <- progress:
			case <-r.Context().Done():
			}
		})
		select {
		case resultCh <- crawlResult{result: result, err: err}:
		case <-r.Context().Done():
		}
	}()

	lastProgress := sitesource.Progress{}
	upserted := 0
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case progress := <-progressCh:
			lastProgress = progress
			if progress.Stage == "start" {
				// The site list was fetched successfully (and we hold the crawler lock),
				// so only now discard old availability; a failed crawl keeps it.
				if err := s.siteStore.ResetAvailability(r.Context(), category); err != nil {
					_ = writeSSEEvent(w, "error", map[string]string{"message": "重置站点状态失败"})
					flusher.Flush()
					return
				}
				if err := writeSSEEvent(w, "reset", map[string]string{"category": category}); err != nil {
					return
				}
				if err := writeSSEEvent(w, "start", siteSourceStreamStart{
					Category: category,
					Total:    progress.Total,
				}); err != nil {
					return
				}
			} else {
				var item *siteSourceItem
				if progress.Item != nil && progress.Item.APIBase != "" {
					record, err := s.siteStore.Upsert(r.Context(), category, *progress.Item)
					if err != nil {
						_ = writeSSEEvent(w, "error", map[string]string{"message": "实时保存站点数据失败"})
						flusher.Flush()
						return
					}
					converted := buildSiteSourceItem(record)
					item = &converted
					upserted++
				}
				if err := writeSSEEvent(w, "progress", siteSourceStreamProgress{
					Stage:     progress.Stage,
					Total:     progress.Total,
					Completed: progress.Completed,
					Current:   progress.Current,
					Item:      item,
				}); err != nil {
					return
				}
			}
			flusher.Flush()
		case crawl := <-resultCh:
			if crawl.err != nil {
				_ = writeSSEEvent(w, "error", map[string]string{
					"message": fmt.Sprintf("抓取资源站失败：%v", crawl.err),
				})
				flusher.Flush()
				return
			}
			if err := writeSSEEvent(w, "done", siteSourceStreamDone{
				Total: lastProgress.Total,
				Items: upserted,
			}); err != nil {
				return
			}
			flusher.Flush()
			return
		case <-heartbeat.C:
			if _, err := io.WriteString(w, ": keep-alive\n\n"); err != nil {
				return
			}
			flusher.Flush()
		case <-r.Context().Done():
			return
		}
	}
}

func writeSSEEvent(w io.Writer, event string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
	return err
}

func (s *Server) adminSiteSourceItem(w http.ResponseWriter, r *http.Request) {
	if s.siteStore == nil {
		writeError(w, http.StatusServiceUnavailable, "站点数据库未启用")
		return
	}
	rest := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/admin/site-sources/"), "/")
	parts := strings.Split(rest, "/")
	id, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "站点 ID 无效")
		return
	}
	if len(parts) == 2 && parts[1] == "probe" {
		s.adminSiteSourceProbe(w, r, id)
		return
	}
	if len(parts) == 2 && parts[1] == "top" {
		s.adminSiteSourceTop(w, r, id)
		return
	}
	if len(parts) != 1 {
		writeError(w, http.StatusNotFound, "站点操作不存在")
		return
	}
	switch r.Method {
	case http.MethodPut:
		var body siteSourceMutation
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body) != nil {
			writeError(w, http.StatusBadRequest, "请求格式无效")
			return
		}
		if strings.TrimSpace(body.Name) == "" || strings.TrimSpace(body.APIBase) == "" {
			writeError(w, http.StatusBadRequest, "名称和 API 地址不能为空")
			return
		}
		if err := s.siteStore.Update(r.Context(), id, sitesource.Record{
			Name:        strings.TrimSpace(body.Name),
			RootURL:     strings.TrimSpace(body.RootURL),
			APIBase:     strings.TrimSpace(body.APIBase),
			Description: strings.TrimSpace(body.Description),
		}); err != nil {
			writeSiteStoreError(w, "update site source", err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	case http.MethodDelete:
		if err := s.siteStore.Delete(r.Context(), id); err != nil {
			writeSiteStoreError(w, "delete site source", err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	default:
		methodNotAllowed(w)
	}
}

func (s *Server) adminSiteSourceTop(w http.ResponseWriter, r *http.Request, id int64) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	record, err := s.siteStore.Get(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, "站点不存在")
		return
	}
	if err := s.siteStore.SetTop(r.Context(), record.Category, id); err != nil {
		writeError(w, http.StatusInternalServerError, "置顶站点失败")
		return
	}
	records, err := s.siteStore.List(r.Context(), record.Category)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取站点数据失败")
		return
	}
	writeJSON(w, http.StatusOK, buildSiteSourceResult(record.Category, records))
}

func (s *Server) adminSiteSourceProbe(w http.ResponseWriter, r *http.Request, id int64) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	record, err := s.siteStore.Get(r.Context(), id)
	if err != nil {
		if err == sql.ErrNoRows {
			writeError(w, http.StatusNotFound, "站点不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "读取站点失败")
		return
	}
	source := s.siteSources[record.Category]
	if source == nil {
		writeError(w, http.StatusServiceUnavailable, "站点探测服务未启用")
		return
	}

	probeCtx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	probeErr := source.Probe(probeCtx, record.APIBase)
	if r.Context().Err() != nil {
		return
	}
	availability := sitesource.AvailabilityAvailable
	message := ""
	if probeErr != nil {
		availability = sitesource.AvailabilityUnavailable
		message = probeErr.Error()
		if errors.Is(probeCtx.Err(), context.DeadlineExceeded) {
			message = "探测超时（2 分钟）"
		}
	}
	updated, err := s.siteStore.SetAvailability(r.Context(), id, availability, message)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存探测结果失败")
		return
	}
	writeJSON(w, http.StatusOK, buildSiteSourceItem(updated))
}

func validCategory(value string) bool {
	return value == sitesource.CategoryVideo || value == sitesource.CategoryX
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
		if _, err := s.cache.Ensure(release.Version, release.Asset, false); err != nil {
			log.Printf("ensure cache: %v", err)
		}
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
	ip := clientIP(r)
	if s.logins.Blocked(ip) {
		w.Header().Set("Retry-After", strconv.Itoa(int(loginWindow.Seconds())))
		writeError(w, http.StatusTooManyRequests, "登录失败次数过多，请 15 分钟后再试")
		return
	}
	var body loginRequest
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body) != nil {
		writeError(w, http.StatusBadRequest, "请求格式无效")
		return
	}
	if !s.sessions.Authenticate(body.Username, body.Password) {
		s.logins.Fail(ip)
		writeError(w, http.StatusUnauthorized, "用户名或密码错误")
		return
	}
	if err := s.sessions.Issue(w, body.Username); err != nil {
		writeError(w, http.StatusInternalServerError, "登录失败")
		return
	}
	s.logins.Reset(ip)
	writeJSON(w, http.StatusOK, map[string]string{"username": body.Username})
}

func (s *Server) adminLogout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	// Bumps the session epoch: every outstanding admin session is revoked (single-admin app).
	s.sessions.Revoke()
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

func (s *Server) adminReleaseCacheClear(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	s.releases.InvalidateCache()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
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
	state, err := s.cache.Ensure(release.Version, release.Asset, true)
	if err != nil {
		log.Printf("ensure cache: %v", err)
		writeError(w, http.StatusBadGateway, "GitHub Release 版本或文件名无效")
		return
	}
	writeJSON(w, http.StatusAccepted, state)
}

func (s *Server) adminCacheUpload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	// Large APK uploads over slow links need far more than the server-wide ReadTimeout.
	controller := http.NewResponseController(w)
	_ = controller.SetReadDeadline(time.Now().Add(30 * time.Minute))
	_ = controller.SetWriteDeadline(time.Now().Add(31 * time.Minute))
	release, err := s.releases.Latest(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "无法获取 GitHub Release")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, cache.MaxUploadBytes+(1<<20))
	reader, err := r.MultipartReader()
	if err != nil {
		writeError(w, http.StatusBadRequest, "上传请求格式无效")
		return
	}
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeError(w, http.StatusBadRequest, "读取上传文件失败")
			return
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}
		if !strings.EqualFold(filepath.Ext(part.FileName()), ".apk") {
			_ = part.Close()
			writeError(w, http.StatusBadRequest, "只允许上传 APK 文件")
			return
		}
		state, err := s.cache.StoreUploaded(r.Context(), release.Version, release.Asset, part)
		_ = part.Close()
		if err != nil {
			var userErr *cache.UserError
			if errors.As(err, &userErr) {
				writeError(w, http.StatusBadRequest, userErr.Error())
				return
			}
			log.Printf("store uploaded apk: %v", err)
			writeError(w, http.StatusInternalServerError, "保存上传文件失败")
			return
		}
		writeJSON(w, http.StatusCreated, state)
		return
	}
	writeError(w, http.StatusBadRequest, "没有找到上传的 APK 文件")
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
	// Slow clients may take long to fetch an APK; don't let ReadTimeout cancel the request.
	_ = http.NewResponseController(w).SetReadDeadline(time.Time{})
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

// checkOrigin rejects cross-origin state-changing requests to the admin API.
// Requests without an Origin header (non-browser clients) are allowed; the
// SameSite=Lax cookie covers older browsers that omit Origin.
func (s *Server) checkOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
			if strings.HasPrefix(r.URL.Path, "/api/admin/") && !s.sameOrigin(r) {
				writeError(w, http.StatusForbidden, "跨站请求被拒绝")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) sameOrigin(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Host, r.Host) ||
		(s.publicHost != "" && strings.EqualFold(parsed.Host, s.publicHost))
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

func writeSiteStoreError(w http.ResponseWriter, op string, err error) {
	switch {
	case errors.Is(err, sitesource.ErrNotFound):
		writeError(w, http.StatusNotFound, "站点不存在")
	case errors.Is(err, sitesource.ErrDuplicateAPIBase):
		writeError(w, http.StatusConflict, "该分类下 API 地址已存在")
	default:
		log.Printf("%s: %v", op, err)
		writeError(w, http.StatusInternalServerError, "保存站点失败")
	}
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
