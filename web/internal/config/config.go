package config

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Server   ServerConfig   `yaml:"server"`
	GitHub   GitHubConfig   `yaml:"github"`
	Cache    CacheConfig    `yaml:"cache"`
	Admin    AdminConfig    `yaml:"admin"`
	State    StateConfig    `yaml:"state"`
	Database DatabaseConfig `yaml:"database"`
}

type ServerConfig struct {
	Listen        string `yaml:"listen"`
	PublicBaseURL string `yaml:"publicBaseURL"`
}

type GitHubConfig struct {
	Owner    string `yaml:"owner"`
	Repo     string `yaml:"repo"`
	TokenEnv string `yaml:"tokenEnv"`
}

type CacheConfig struct {
	Dir               string `yaml:"dir"`
	ReleaseTTL        string `yaml:"releaseTTL"`
	RetentionVersions int    `yaml:"retentionVersions"`
	Timeout           string `yaml:"timeout"`
}

type AdminConfig struct {
	Username         string `yaml:"username"`
	Password         string `yaml:"password"`
	SessionSecretEnv string `yaml:"sessionSecretEnv"`
	SessionTTL       string `yaml:"sessionTTL"`
}

type StateConfig struct {
	Path string `yaml:"path"`
}

type DatabaseConfig struct {
	Path string `yaml:"path"`
}

type Resolved struct {
	Config
	ReleaseTTL      time.Duration
	DownloadTimeout time.Duration
	SessionTTL      time.Duration
	GitHubToken     string
	SessionSecret   []byte
}

func Load(path string) (*Resolved, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}
	applyDefaults(&cfg)
	if err := validate(cfg); err != nil {
		return nil, err
	}

	releaseTTL, err := time.ParseDuration(cfg.Cache.ReleaseTTL)
	if err != nil {
		return nil, fmt.Errorf("cache.releaseTTL: %w", err)
	}
	downloadTimeout, err := time.ParseDuration(cfg.Cache.Timeout)
	if err != nil {
		return nil, fmt.Errorf("cache.timeout: %w", err)
	}
	sessionTTL, err := time.ParseDuration(cfg.Admin.SessionTTL)
	if err != nil {
		return nil, fmt.Errorf("admin.sessionTTL: %w", err)
	}
	token := os.Getenv(cfg.GitHub.TokenEnv)
	secret := os.Getenv(cfg.Admin.SessionSecretEnv)
	if len(secret) < 32 {
		return nil, fmt.Errorf("%s must contain at least 32 characters", cfg.Admin.SessionSecretEnv)
	}

	return &Resolved{
		Config:          cfg,
		ReleaseTTL:      releaseTTL,
		DownloadTimeout: downloadTimeout,
		SessionTTL:      sessionTTL,
		GitHubToken:     token,
		SessionSecret:   []byte(secret),
	}, nil
}

func applyDefaults(cfg *Config) {
	if cfg.Server.Listen == "" {
		cfg.Server.Listen = "0.0.0.0:8080"
	}
	cfg.Server.PublicBaseURL = strings.TrimRight(cfg.Server.PublicBaseURL, "/")
	if cfg.GitHub.Owner == "" {
		cfg.GitHub.Owner = "SweetSunnyFlower"
	}
	if cfg.GitHub.Repo == "" {
		cfg.GitHub.Repo = "MovieNight"
	}
	if cfg.GitHub.TokenEnv == "" {
		cfg.GitHub.TokenEnv = "GITHUB_TOKEN"
	}
	if cfg.Cache.Dir == "" {
		cfg.Cache.Dir = "./data/cache"
	}
	if cfg.Cache.ReleaseTTL == "" {
		cfg.Cache.ReleaseTTL = "5m"
	}
	if cfg.Cache.RetentionVersions <= 0 {
		cfg.Cache.RetentionVersions = 3
	}
	if cfg.Cache.Timeout == "" {
		cfg.Cache.Timeout = "30m"
	}
	if cfg.Admin.SessionSecretEnv == "" {
		cfg.Admin.SessionSecretEnv = "SESSION_SECRET"
	}
	if cfg.Admin.SessionTTL == "" {
		cfg.Admin.SessionTTL = "12h"
	}
	if cfg.State.Path == "" {
		cfg.State.Path = "./data/state.json"
	}
	if cfg.Database.Path == "" {
		cfg.Database.Path = "./data/site-sources.db"
	}
}

func validate(cfg Config) error {
	if cfg.Server.PublicBaseURL == "" || !strings.HasPrefix(cfg.Server.PublicBaseURL, "http") {
		return errors.New("server.publicBaseURL must be an http(s) URL")
	}
	if cfg.Admin.Username == "" {
		return errors.New("admin.username is required")
	}
	if cfg.Admin.Password == "" {
		return errors.New("admin.password is required")
	}
	if cfg.Cache.RetentionVersions < 1 {
		return errors.New("cache.retentionVersions must be at least 1")
	}
	return nil
}
