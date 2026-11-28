package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const defaultAPIBase = "https://api.github.com"

type Asset struct {
	Name   string
	URL    string
	Size   int64
	Digest string
}

type Release struct {
	Tag         string
	Version     string
	Name        string
	Notes       string
	PublishedAt time.Time
	Asset       Asset
}

type Client struct {
	owner     string
	repo      string
	token     string
	ttl       time.Duration
	apiBase   string
	http      *http.Client
	mu        sync.Mutex
	cached    *Release
	fetchedAt time.Time
}

func NewClient(owner, repo, token string, ttl time.Duration, client *http.Client) *Client {
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	return &Client{
		owner:   owner,
		repo:    repo,
		token:   token,
		ttl:     ttl,
		apiBase: defaultAPIBase,
		http:    client,
	}
}

func NewClientWithBase(owner, repo, token string, ttl time.Duration, client *http.Client, apiBase string) *Client {
	instance := NewClient(owner, repo, token, ttl, client)
	instance.apiBase = strings.TrimRight(apiBase, "/")
	return instance
}

func (c *Client) Latest(ctx context.Context) (*Release, error) {
	c.mu.Lock()
	if c.cached != nil && time.Since(c.fetchedAt) < c.ttl {
		cached := *c.cached
		c.mu.Unlock()
		return &cached, nil
	}
	c.mu.Unlock()

	url := fmt.Sprintf("%s/repos/%s/%s/releases/latest", c.apiBase, c.owner, c.repo)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "MovieNight-Version-Admin")
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return c.fallback(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(res.Body, 512))
		return c.fallback(fmt.Errorf("github release HTTP %d: %s", res.StatusCode, strings.TrimSpace(string(body))))
	}
	var payload struct {
		TagName     string    `json:"tag_name"`
		Name        string    `json:"name"`
		Body        string    `json:"body"`
		PublishedAt time.Time `json:"published_at"`
		Draft       bool      `json:"draft"`
		Prerelease  bool      `json:"prerelease"`
		Assets      []struct {
			Name               string `json:"name"`
			BrowserDownloadURL string `json:"browser_download_url"`
			Size               int64  `json:"size"`
			Digest             string `json:"digest"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(res.Body).Decode(&payload); err != nil {
		return c.fallback(fmt.Errorf("decode github release: %w", err))
	}
	if payload.Draft || payload.Prerelease {
		return c.fallback(errors.New("latest github release is not stable"))
	}
	release := &Release{
		Tag:         payload.TagName,
		Version:     strings.TrimPrefix(strings.TrimSpace(payload.TagName), "v"),
		Name:        payload.Name,
		Notes:       payload.Body,
		PublishedAt: payload.PublishedAt,
	}
	for _, item := range payload.Assets {
		if !strings.HasSuffix(strings.ToLower(item.Name), ".apk") || item.BrowserDownloadURL == "" {
			continue
		}
		asset := Asset{Name: item.Name, URL: item.BrowserDownloadURL, Size: item.Size, Digest: item.Digest}
		if release.Asset.Name == "" || asset.Size > release.Asset.Size {
			release.Asset = asset
		}
	}
	if release.Tag == "" || release.Asset.Name == "" {
		return c.fallback(errors.New("latest github release has no apk asset"))
	}

	c.mu.Lock()
	c.cached = release
	c.fetchedAt = time.Now()
	c.mu.Unlock()
	copy := *release
	return &copy, nil
}

func (c *Client) InvalidateCache() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.cached = nil
	c.fetchedAt = time.Time{}
}

func (c *Client) fallback(err error) (*Release, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cached != nil {
		cached := *c.cached
		return &cached, nil
	}
	return nil, err
}
