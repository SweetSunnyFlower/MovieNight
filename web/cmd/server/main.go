package main

import (
	"context"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	webassets "movie-night/web"
	"movie-night/web/internal/api"
	"movie-night/web/internal/auth"
	"movie-night/web/internal/cache"
	"movie-night/web/internal/config"
	"movie-night/web/internal/github"
	"movie-night/web/internal/sitesource"
	"movie-night/web/internal/state"
)

func main() {
	configPath := flag.String("config", "config.yaml", "path to config file")
	flag.Parse()

	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Fatal(err)
	}
	stateStore, err := state.NewStore(cfg.State.Path)
	if err != nil {
		log.Fatal(err)
	}
	frontend, err := fs.Sub(webassets.Frontend, "frontend/dist")
	if err != nil {
		log.Fatal(err)
	}

	releaseClient := github.NewClient(
		cfg.GitHub.Owner,
		cfg.GitHub.Repo,
		cfg.GitHubToken,
		cfg.ReleaseTTL,
		&http.Client{Timeout: 20 * time.Second},
	)
	cacheManager := cache.NewManager(
		cfg.Cache.Dir,
		cfg.Server.PublicBaseURL,
		cfg.Cache.RetentionVersions,
		cfg.DownloadTimeout,
		&http.Client{},
	)
	sourceClient := &http.Client{Timeout: 30 * time.Second}
	sourceDir := filepath.Dir(cfg.State.Path)
	siteSources := map[string]*sitesource.Crawler{
		sitesource.CategoryVideo: sitesource.NewCategory(
			sitesource.DefaultSourceURL,
			sitesource.CategoryVideo,
			filepath.Join(sourceDir, "site-sources-video.json"),
			12*time.Hour,
			sourceClient,
		),
		sitesource.CategoryX: sitesource.NewCategory(
			sitesource.DefaultSourceURL,
			sitesource.CategoryX,
			filepath.Join(sourceDir, "site-sources-x.json"),
			12*time.Hour,
			sourceClient,
		),
	}
	sessions := auth.NewSessionManager(
		cfg.SessionSecret,
		cfg.SessionTTL,
		strings.HasPrefix(cfg.Server.PublicBaseURL, "https://"),
		cfg.Admin.Username,
		cfg.Admin.Password,
	)
	server := api.New(releaseClient, cacheManager, stateStore, sessions, siteSources, frontend)

	httpServer := &http.Server{
		Addr:              cfg.Server.Listen,
		Handler:           server.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("version admin listening on %s", cfg.Server.Listen)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}
