package sitesource

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const DefaultSourceURL = "https://www.zzzypro.com"
const sourceURL = DefaultSourceURL
const crawlConcurrency = 10
const crawlMaxAttempts = 3
const crawlRetryBaseDelay = 500 * time.Millisecond
const crawlRetryMaxDelay = 5 * time.Second

const (
	CategoryVideo = "video"
	CategoryX     = "x"
)

var (
	userAgent     = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36"
	siteLinkRe    = regexp.MustCompile(`/sites/(\d+)\.html`)
	nameRe        = regexp.MustCompile(`(?is)<h1[^>]*class="[^"]*site-name[^"]*"[^>]*>(.*?)</h1>`)
	descriptionRe = regexp.MustCompile(`(?is)<meta[^>]+name="description"[^>]+content="([^"]*)"`)
	apiBaseRe     = regexp.MustCompile(`https?://[^\s<>"']+/api(?:\.php)?/provide/vod/`)
	tagRe         = regexp.MustCompile(`<[^>]+>`)
	spaceRe       = regexp.MustCompile(`\s+`)
)

type Item struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	RootURL     string `json:"rootUrl"`
	APIBase     string `json:"apiBase"`
	Description string `json:"description"`
	Valid       bool   `json:"valid"`
	Error       string `json:"error,omitempty"`
}

type Result struct {
	Category  string    `json:"category"`
	Source    string    `json:"source"`
	FetchedAt time.Time `json:"fetchedAt"`
	Items     []Item    `json:"items"`
}

type Progress struct {
	Stage     string `json:"stage"`
	Total     int    `json:"total"`
	Completed int    `json:"completed"`
	Valid     int    `json:"valid"`
	Invalid   int    `json:"invalid"`
	Current   string `json:"current,omitempty"`
}

type Crawler struct {
	baseURL        string
	client         *http.Client
	category       string
	sectionID      string
	categorySlug   string
	mu             sync.Mutex
	maxAttempts    int
	retryBaseDelay time.Duration
}

func New(baseURL string, client *http.Client) *Crawler {
	return NewCategory(baseURL, CategoryVideo, client)
}

func NewCategory(baseURL, category string, client *http.Client) *Crawler {
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	sectionID := "term-6"
	categorySlug := "filmtelevisionresources"
	if category == CategoryX {
		sectionID = "term-5"
		categorySlug = "xwebsiteresources"
	}
	return &Crawler{
		baseURL:        strings.TrimRight(baseURL, "/"),
		client:         client,
		category:       category,
		sectionID:      sectionID,
		categorySlug:   categorySlug,
		maxAttempts:    crawlMaxAttempts,
		retryBaseDelay: crawlRetryBaseDelay,
	}
}

func (c *Crawler) Fetch(ctx context.Context) (Result, error) {
	return c.FetchWithProgress(ctx, nil)
}

func (c *Crawler) FetchWithProgress(ctx context.Context, onProgress func(Progress)) (Result, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.crawl(ctx, onProgress)
}

func (c *Crawler) crawl(ctx context.Context, onProgress func(Progress)) (Result, error) {
	homepage, err := c.get(ctx, c.baseURL+"/")
	if err != nil {
		return Result{}, fmt.Errorf("fetch zzzypro homepage: %w", err)
	}
	entries := parseHomepageEntries(homepage, c.baseURL, c.sectionID)
	if len(entries) == 0 {
		entries, err = c.entriesFromSitemap(ctx)
		if err != nil {
			return Result{}, err
		}
	}

	if onProgress != nil {
		onProgress(Progress{Stage: "start", Total: len(entries)})
	}
	items := make([]Item, len(entries))
	sem := make(chan struct{}, crawlConcurrency)
	var wg sync.WaitGroup
	var progressMu sync.Mutex
	completed, valid, invalid := 0, 0, 0
	for index, entry := range entries {
		index, entry := index, entry
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			items[index] = c.crawlDetail(ctx, entry)
			if onProgress != nil {
				progressMu.Lock()
				completed++
				if items[index].Valid {
					valid++
				} else {
					invalid++
				}
				progress := Progress{
					Stage:     "progress",
					Total:     len(entries),
					Completed: completed,
					Valid:     valid,
					Invalid:   invalid,
					Current:   items[index].Name,
				}
				progressMu.Unlock()
				onProgress(progress)
			}
		}()
	}
	wg.Wait()

	filtered := items[:0]
	for _, item := range items {
		if item.APIBase != "" {
			filtered = append(filtered, item)
		}
	}
	return Result{
		Category:  c.category,
		Source:    sourceURL,
		FetchedAt: time.Now().UTC(),
		Items:     filtered,
	}, nil
}

type homepageEntry struct {
	ID        string
	DetailURL string
}

func parseHomepageEntries(content, baseURL, sectionID string) []homepageEntry {
	marker := fmt.Sprintf(`id="%s"`, sectionID)
	start := strings.Index(content, marker)
	if start < 0 {
		return nil
	}
	rest := content[start+len(marker):]
	end := strings.Index(rest, `id="term-`)
	if end < 0 {
		end = len(rest)
	}
	section := rest[:end]
	matches := siteLinkRe.FindAllStringSubmatch(section, -1)
	seen := make(map[string]bool)
	result := make([]homepageEntry, 0, len(matches))
	for _, match := range matches {
		if len(match) < 2 || seen[match[1]] {
			continue
		}
		seen[match[1]] = true
		result = append(result, homepageEntry{
			ID:        match[1],
			DetailURL: fmt.Sprintf("%s/sites/%s.html", baseURL, match[1]),
		})
	}
	return result
}

func (c *Crawler) entriesFromSitemap(ctx context.Context) ([]homepageEntry, error) {
	raw, err := c.get(ctx, c.baseURL+"/wp-sitemap-posts-sites-1.xml")
	if err != nil {
		return nil, fmt.Errorf("fetch zzzypro sitemap: %w", err)
	}
	var sitemap struct {
		URLs []struct {
			Loc string `xml:"loc"`
		} `xml:"url"`
	}
	if err := xml.Unmarshal([]byte(raw), &sitemap); err != nil {
		return nil, fmt.Errorf("parse zzzypro sitemap: %w", err)
	}
	seen := make(map[string]bool)
	entries := make([]homepageEntry, 0)
	for _, item := range sitemap.URLs {
		match := siteLinkRe.FindStringSubmatch(item.Loc)
		if len(match) < 2 || seen[match[1]] {
			continue
		}
		seen[match[1]] = true
		entries = append(entries, homepageEntry{ID: match[1], DetailURL: item.Loc})
	}
	return entries, nil
}

func (c *Crawler) crawlDetail(ctx context.Context, entry homepageEntry) Item {
	content, err := c.get(ctx, entry.DetailURL)
	if err != nil {
		return Item{ID: entry.ID, RootURL: entry.DetailURL, Valid: false, Error: err.Error()}
	}
	name := firstMatch(nameRe, content)
	name = cleanText(name)
	description := cleanText(firstMatch(descriptionRe, content))
	bases := uniqueStrings(apiBaseRe.FindAllString(content, -1))
	item := Item{
		ID:          entry.ID,
		Name:        name,
		RootURL:     entry.DetailURL,
		Description: description,
	}
	if c.categorySlug != "" && !strings.Contains(content, "/archives/favorites/"+c.categorySlug) {
		item.Error = "站点分类不匹配"
		return item
	}
	if len(bases) == 0 {
		item.Error = "没有找到 JSON 资源接口"
		return item
	}
	for _, base := range bases {
		if base = normalizeAPIBase(base); base == "" {
			continue
		}
		item.APIBase = base
		if err := c.validate(ctx, base); err == nil {
			item.Valid = true
			item.Error = ""
			return item
		} else {
			item.Error = err.Error()
		}
	}
	return item
}

func (c *Crawler) validate(ctx context.Context, base string) error {
	raw, err := c.get(ctx, base+"?ac=list")
	if err != nil {
		return err
	}
	var payload struct {
		Class []json.RawMessage `json:"class"`
	}
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return fmt.Errorf("接口不是 JSON")
	}
	if len(payload.Class) == 0 {
		return fmt.Errorf("接口没有分类数据")
	}
	return nil
}

func (c *Crawler) get(ctx context.Context, url string) (string, error) {
	var lastErr error
	for attempt := 1; attempt <= c.maxAttempts; attempt++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("User-Agent", userAgent)
		req.Header.Set("Accept", "text/html,application/xml,application/json,*/*")
		response, err := c.client.Do(req)
		if err == nil {
			if response.StatusCode == http.StatusOK {
				raw, readErr := io.ReadAll(io.LimitReader(response.Body, 4<<20))
				_ = response.Body.Close()
				return string(raw), readErr
			}

			retryAfter := parseRetryAfter(response.Header.Get("Retry-After"))
			_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 32<<10))
			_ = response.Body.Close()
			lastErr = fmt.Errorf("HTTP %d", response.StatusCode)
			if !retryableStatus(response.StatusCode) || attempt == c.maxAttempts {
				return "", lastErr
			}
			if err := waitForRetry(ctx, c.nextRetryDelay(attempt, retryAfter)); err != nil {
				return "", err
			}
			continue
		}

		lastErr = err
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if attempt == c.maxAttempts {
			return "", lastErr
		}
		if err := waitForRetry(ctx, c.nextRetryDelay(attempt, 0)); err != nil {
			return "", err
		}
	}
	return "", lastErr
}

func retryableStatus(status int) bool {
	switch status {
	case http.StatusRequestTimeout, http.StatusTooEarly, http.StatusTooManyRequests:
		return true
	default:
		return status >= http.StatusInternalServerError
	}
}

func parseRetryAfter(value string) time.Duration {
	seconds, err := strconv.Atoi(strings.TrimSpace(value))
	if err != nil || seconds <= 0 {
		return 0
	}
	return time.Duration(seconds) * time.Second
}

func (c *Crawler) nextRetryDelay(attempt int, retryAfter time.Duration) time.Duration {
	delay := c.retryBaseDelay * time.Duration(1<<(attempt-1))
	if retryAfter > delay {
		delay = retryAfter
	}
	if delay > crawlRetryMaxDelay {
		return crawlRetryMaxDelay
	}
	return delay
}

func waitForRetry(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func normalizeAPIBase(value string) string {
	value = strings.TrimSpace(html.UnescapeString(value))
	value = strings.SplitN(value, "?", 2)[0]
	value = strings.SplitN(value, "#", 2)[0]
	if !strings.HasSuffix(value, "/") {
		value += "/"
	}
	return value
}

func cleanText(value string) string {
	value = tagRe.ReplaceAllString(value, " ")
	value = html.UnescapeString(value)
	return strings.TrimSpace(spaceRe.ReplaceAllString(value, " "))
}

func firstMatch(re *regexp.Regexp, value string) string {
	match := re.FindStringSubmatch(value)
	if len(match) < 2 {
		return ""
	}
	return match[1]
}

func uniqueStrings(values []string) []string {
	seen := make(map[string]bool)
	result := make([]string, 0, len(values))
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result
}
