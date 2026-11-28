package cache

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"movie-night/web/internal/github"
)

type Status string

const (
	StatusMissing     Status = "missing"
	StatusDownloading Status = "downloading"
	StatusCached      Status = "cached"
	StatusFailed      Status = "failed"
)

const (
	cacheSourceDownload = "download"
	cacheSourceUpload   = "upload"
)

const MaxUploadBytes int64 = 200 << 20

type State struct {
	Version    string     `json:"version"`
	AssetName  string     `json:"assetName"`
	Status     Status     `json:"status"`
	Bytes      int64      `json:"bytes"`
	TotalBytes int64      `json:"totalBytes"`
	Error      string     `json:"error,omitempty"`
	LocalURL   string     `json:"localUrl,omitempty"`
	CachedAt   *time.Time `json:"cachedAt,omitempty"`
}

type CachedVersion struct {
	Version   string    `json:"version"`
	AssetName string    `json:"assetName"`
	Size      int64     `json:"size"`
	Digest    string    `json:"digest,omitempty"`
	Source    string    `json:"source,omitempty"`
	CachedAt  time.Time `json:"cachedAt"`
	LocalURL  string    `json:"localUrl"`
}

type job struct {
	state State
}

type Manager struct {
	dir       string
	baseURL   string
	retention int
	timeout   time.Duration
	client    *http.Client
	mu        sync.Mutex
	jobs      map[string]*job
}

func NewManager(dir, baseURL string, retention int, timeout time.Duration, client *http.Client) *Manager {
	if client == nil {
		client = &http.Client{}
	}
	return &Manager{
		dir:       dir,
		baseURL:   strings.TrimRight(baseURL, "/"),
		retention: retention,
		timeout:   timeout,
		client:    client,
		jobs:      make(map[string]*job),
	}
}

func (m *Manager) Status(version string, asset github.Asset) State {
	key := jobKey(version, asset.Name)
	m.mu.Lock()
	current, hasJob := m.jobs[key]
	var currentState State
	if hasJob {
		currentState = current.state
	}
	m.mu.Unlock()

	if hasJob && currentState.Status == StatusDownloading {
		return currentState
	}
	if valid, info := m.localState(version, asset); valid {
		return info
	}
	if hasJob && currentState.Status != StatusCached {
		return currentState
	}
	return State{
		Version:    version,
		AssetName:  asset.Name,
		Status:     StatusMissing,
		TotalBytes: asset.Size,
	}
}

// UserError is a validation failure whose message is safe to show to admins.
type UserError struct{ msg string }

func (e *UserError) Error() string { return e.msg }

func userErr(msg string) error { return &UserError{msg: msg} }

func (m *Manager) Ensure(version string, asset github.Asset, force bool) (State, error) {
	if !safeSegment(version) || !safeSegment(asset.Name) {
		return State{}, fmt.Errorf("invalid release version %q or asset name %q", version, asset.Name)
	}
	key := jobKey(version, asset.Name)
	m.mu.Lock()
	if existing, exists := m.jobs[key]; exists {
		if existing.state.Status == StatusDownloading {
			state := existing.state
			m.mu.Unlock()
			return state, nil
		}
		if existing.state.Status == StatusFailed && !force {
			state := existing.state
			m.mu.Unlock()
			return state, nil
		}
		if existing.state.Status == StatusCached && !force {
			if state, ok := m.localStateLocked(version, asset); ok {
				m.mu.Unlock()
				return state, nil
			}
		}
		delete(m.jobs, key)
	}
	if !force {
		if state, ok := m.localStateLocked(version, asset); ok {
			m.mu.Unlock()
			return state, nil
		}
	}
	newJob := &job{state: State{
		Version:    version,
		AssetName:  asset.Name,
		Status:     StatusDownloading,
		TotalBytes: asset.Size,
	}}
	m.jobs[key] = newJob
	m.mu.Unlock()

	go m.download(context.Background(), key, version, asset)
	return newJob.state, nil
}

func (m *Manager) StoreUploaded(
	ctx context.Context,
	version string,
	asset github.Asset,
	reader io.Reader,
) (State, error) {
	if !safeSegment(version) || !safeSegment(asset.Name) {
		return State{}, userErr("更新包文件名无效")
	}
	key := jobKey(version, asset.Name)
	m.mu.Lock()
	if current, exists := m.jobs[key]; exists && current.state.Status == StatusDownloading {
		m.mu.Unlock()
		return State{}, userErr("当前版本正在缓存，请稍后再上传")
	}
	m.jobs[key] = &job{state: State{
		Version:   version,
		AssetName: asset.Name,
		Status:    StatusDownloading,
	}}
	m.mu.Unlock()

	dir := filepath.Join(m.dir, "versions", version)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		m.fail(key, err)
		return State{}, err
	}
	finalPath := filepath.Join(dir, asset.Name)
	uploadPath := finalPath + ".upload.part"
	file, err := os.Create(uploadPath)
	if err != nil {
		m.fail(key, err)
		return State{}, err
	}
	defer func() {
		_ = file.Close()
		_ = os.Remove(uploadPath)
	}()

	hasher := sha256.New()
	written, err := io.Copy(io.MultiWriter(file, hasher), io.LimitReader(reader, MaxUploadBytes+1))
	if err != nil {
		m.fail(key, err)
		return State{}, err
	}
	if written > MaxUploadBytes {
		err := userErr("APK 超过 200 MB 限制")
		m.fail(key, err)
		return State{}, err
	}
	if written == 0 {
		err := userErr("上传的 APK 为空")
		m.fail(key, err)
		return State{}, err
	}
	if err := ctx.Err(); err != nil {
		m.fail(key, err)
		return State{}, err
	}
	if err := file.Sync(); err != nil {
		m.fail(key, err)
		return State{}, err
	}
	if err := file.Close(); err != nil {
		m.fail(key, err)
		return State{}, err
	}
	if err := validateAPKArchive(uploadPath); err != nil {
		m.fail(key, err)
		return State{}, err
	}
	if err := os.Rename(uploadPath, finalPath); err != nil {
		m.fail(key, err)
		return State{}, err
	}

	now := time.Now().UTC()
	meta := CachedVersion{
		Version:   version,
		AssetName: asset.Name,
		Size:      written,
		Digest:    "sha256:" + hex.EncodeToString(hasher.Sum(nil)),
		Source:    cacheSourceUpload,
		CachedAt:  now,
		LocalURL:  m.localURL(version, asset.Name),
	}
	if err := writeMetaAtomic(finalPath+".meta.json", meta); err != nil {
		m.fail(key, err)
		return State{}, err
	}

	state := State{
		Version:    version,
		AssetName:  asset.Name,
		Status:     StatusCached,
		Bytes:      written,
		TotalBytes: written,
		LocalURL:   meta.LocalURL,
		CachedAt:   &now,
	}
	m.mu.Lock()
	m.jobs[key] = &job{state: state}
	m.mu.Unlock()
	m.prune(version)
	return state, nil
}

func writeMetaAtomic(metaPath string, meta CachedVersion) error {
	raw, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return err
	}
	tempMetaPath := metaPath + ".tmp"
	if err := os.WriteFile(tempMetaPath, raw, 0o600); err != nil {
		_ = os.Remove(tempMetaPath)
		return err
	}
	if err := os.Rename(tempMetaPath, metaPath); err != nil {
		_ = os.Remove(tempMetaPath)
		return err
	}
	return nil
}

func validateAPKArchive(path string) error {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return userErr("文件不是有效的 APK")
	}
	defer archive.Close()
	hasManifest := false
	hasDex := false
	for _, file := range archive.File {
		switch file.Name {
		case "AndroidManifest.xml":
			hasManifest = true
		case "classes.dex", "classes2.dex", "classes3.dex":
			hasDex = true
		}
	}
	if !hasManifest || !hasDex {
		return userErr("APK 缺少 AndroidManifest.xml 或 DEX 文件")
	}
	return nil
}

func (m *Manager) LocalPath(version, assetName string) (string, bool) {
	if !safeSegment(version) || !safeSegment(assetName) || !servableAPKName(assetName) {
		return "", false
	}
	path := filepath.Join(m.dir, "versions", version, assetName)
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return "", false
	}
	return path, true
}

// servableAPKName allows only finished APK files, never temp or metadata files.
func servableAPKName(name string) bool {
	lower := strings.ToLower(name)
	return strings.HasSuffix(lower, ".apk") &&
		!strings.HasSuffix(lower, ".part") &&
		!strings.HasSuffix(lower, ".meta.json")
}

func (m *Manager) ListCached() []CachedVersion {
	root := filepath.Join(m.dir, "versions")
	entries, err := os.ReadDir(root)
	if err != nil {
		return []CachedVersion{}
	}
	result := make([]CachedVersion, 0)
	for _, entry := range entries {
		if !entry.IsDir() || !safeSegment(entry.Name()) {
			continue
		}
		dir := filepath.Join(root, entry.Name())
		metaFiles, _ := filepath.Glob(filepath.Join(dir, "*.meta.json"))
		for _, metaPath := range metaFiles {
			var item CachedVersion
			raw, err := os.ReadFile(metaPath)
			if err != nil || json.Unmarshal(raw, &item) != nil || item.AssetName == "" {
				continue
			}
			if path, ok := m.LocalPath(item.Version, item.AssetName); ok {
				if info, statErr := os.Stat(path); statErr == nil && info.Size() == item.Size {
					result = append(result, item)
				}
			}
		}
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].CachedAt.After(result[j].CachedAt)
	})
	return result
}

func (m *Manager) download(ctx context.Context, key, version string, asset github.Asset) {
	timeoutCtx, cancel := context.WithTimeout(ctx, m.timeout)
	defer cancel()

	dir := filepath.Join(m.dir, "versions", version)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		m.fail(key, fmt.Errorf("create cache dir: %w", err))
		return
	}
	finalPath := filepath.Join(dir, asset.Name)
	partPath := finalPath + ".part"
	file, err := os.Create(partPath)
	if err != nil {
		m.fail(key, fmt.Errorf("create partial file: %w", err))
		return
	}
	defer func() {
		_ = file.Close()
		_ = os.Remove(partPath)
	}()

	req, err := http.NewRequestWithContext(timeoutCtx, http.MethodGet, asset.URL, nil)
	if err != nil {
		m.fail(key, err)
		return
	}
	res, err := m.client.Do(req)
	if err != nil {
		m.fail(key, fmt.Errorf("download apk: %w", err))
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		m.fail(key, fmt.Errorf("download apk: HTTP %d", res.StatusCode))
		return
	}

	hasher := sha256.New()
	written, err := io.Copy(io.MultiWriter(file, hasher), &progressReader{
		reader: res.Body,
		onRead: func(n int64) { m.progress(key, n) },
	})
	if err != nil {
		m.fail(key, fmt.Errorf("write apk: %w", err))
		return
	}
	if err := file.Sync(); err != nil {
		m.fail(key, fmt.Errorf("sync apk: %w", err))
		return
	}
	if err := file.Close(); err != nil {
		m.fail(key, fmt.Errorf("close apk: %w", err))
		return
	}
	if asset.Size > 0 && written != asset.Size {
		m.fail(key, fmt.Errorf("apk size mismatch: got %d want %d", written, asset.Size))
		return
	}
	sum := hex.EncodeToString(hasher.Sum(nil))
	if asset.Digest != "" && !strings.EqualFold(asset.Digest, "sha256:"+sum) {
		m.fail(key, fmt.Errorf("apk digest mismatch"))
		return
	}
	if err := os.Rename(partPath, finalPath); err != nil {
		m.fail(key, fmt.Errorf("finalize apk: %w", err))
		return
	}
	now := time.Now().UTC()
	meta := CachedVersion{
		Version:   version,
		AssetName: asset.Name,
		Size:      written,
		Digest:    "sha256:" + sum,
		Source:    cacheSourceDownload,
		CachedAt:  now,
		LocalURL:  m.localURL(version, asset.Name),
	}
	if err := writeMetaAtomic(finalPath+".meta.json", meta); err != nil {
		m.fail(key, fmt.Errorf("write metadata: %w", err))
		return
	}

	m.mu.Lock()
	m.jobs[key] = &job{state: State{
		Version:    version,
		AssetName:  asset.Name,
		Status:     StatusCached,
		Bytes:      written,
		TotalBytes: written,
		LocalURL:   meta.LocalURL,
		CachedAt:   &now,
	}}
	m.mu.Unlock()
	m.prune(version)
}

func (m *Manager) progress(key string, delta int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if job, ok := m.jobs[key]; ok {
		job.state.Bytes += delta
	}
}

func (m *Manager) fail(key string, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if job, ok := m.jobs[key]; ok {
		job.state.Status = StatusFailed
		job.state.Error = err.Error()
	}
}

func (m *Manager) localState(version string, asset github.Asset) (bool, State) {
	path, ok := m.LocalPath(version, asset.Name)
	if !ok {
		return false, State{}
	}
	info, err := os.Stat(path)
	if err != nil {
		return false, State{}
	}
	var meta CachedVersion
	raw, err := os.ReadFile(path + ".meta.json")
	if err != nil || json.Unmarshal(raw, &meta) != nil {
		return false, State{}
	}
	if meta.Version != version || meta.AssetName != asset.Name || meta.Size != info.Size() {
		return false, State{}
	}
	if meta.Source != cacheSourceUpload && asset.Digest != "" {
		if meta.Digest == "" || !strings.EqualFold(strings.TrimSpace(meta.Digest), strings.TrimSpace(asset.Digest)) {
			return false, State{}
		}
	}
	meta.LocalURL = m.localURL(version, asset.Name)
	return true, State{
		Version:    version,
		AssetName:  asset.Name,
		Status:     StatusCached,
		Bytes:      info.Size(),
		TotalBytes: info.Size(),
		LocalURL:   meta.LocalURL,
		CachedAt:   &meta.CachedAt,
	}
}

func (m *Manager) localStateLocked(version string, asset github.Asset) (State, bool) {
	ok, state := m.localState(version, asset)
	return state, ok
}

func (m *Manager) localURL(version, assetName string) string {
	return fmt.Sprintf("%s/downloads/%s/%s", m.baseURL, url.PathEscape(version), url.PathEscape(assetName))
}

// prune removes old version dirs beyond retention, never touching keepVersion
// or any version with an in-progress job.
func (m *Manager) prune(keepVersion string) {
	root := filepath.Join(m.dir, "versions")
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	active := map[string]bool{keepVersion: true}
	m.mu.Lock()
	for _, current := range m.jobs {
		if current.state.Status == StatusDownloading {
			active[current.state.Version] = true
		}
	}
	m.mu.Unlock()
	type versionDir struct {
		name string
		mod  time.Time
	}
	dirs := make([]versionDir, 0)
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		info, statErr := entry.Info()
		if statErr == nil {
			dirs = append(dirs, versionDir{name: entry.Name(), mod: info.ModTime()})
		}
	}
	sort.Slice(dirs, func(i, j int) bool { return dirs[i].mod.After(dirs[j].mod) })
	for index := m.retention; index < len(dirs); index++ {
		if active[dirs[index].name] {
			continue
		}
		_ = os.RemoveAll(filepath.Join(root, dirs[index].name))
	}
}

type progressReader struct {
	reader io.Reader
	onRead func(int64)
}

func (p *progressReader) Read(buf []byte) (int, error) {
	n, err := p.reader.Read(buf)
	if n > 0 {
		p.onRead(int64(n))
	}
	return n, err
}

func jobKey(version, assetName string) string {
	return version + "/" + assetName
}

func safeSegment(value string) bool {
	return value != "" && value != "." && value != ".." && !strings.ContainsAny(value, `/\`)
}
