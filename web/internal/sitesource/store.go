package sitesource

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

type Record struct {
	ID          int64  `json:"id"`
	Category    string `json:"category"`
	Name        string `json:"name"`
	RootURL     string `json:"rootUrl"`
	APIBase     string `json:"apiBase"`
	Description string `json:"description"`
	Valid       bool   `json:"valid"`
	Error       string `json:"error,omitempty"`
	CreatedAt   int64  `json:"createdAt"`
	UpdatedAt   int64  `json:"updatedAt"`
}

type Store struct {
	db *sql.DB
}

func OpenStore(path string) (*Store, error) {
	if err := ensureDir(path); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`
		PRAGMA journal_mode = WAL;
		CREATE TABLE IF NOT EXISTS site_sources (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			category TEXT NOT NULL,
			name TEXT NOT NULL,
			root_url TEXT NOT NULL DEFAULT '',
			api_base TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			valid INTEGER NOT NULL DEFAULT 0,
			error TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL,
			UNIQUE(category, api_base)
		);
		CREATE INDEX IF NOT EXISTS idx_site_sources_category ON site_sources(category);
	`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("init site source database: %w", err)
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) List(ctx context.Context, category string) ([]Record, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, category, name, root_url, api_base, description, valid, error, created_at, updated_at
		FROM site_sources WHERE category = ? ORDER BY name COLLATE NOCASE ASC
	`, category)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make([]Record, 0)
	for rows.Next() {
		var item Record
		var valid int
		if err := rows.Scan(
			&item.ID, &item.Category, &item.Name, &item.RootURL, &item.APIBase,
			&item.Description, &valid, &item.Error, &item.CreatedAt, &item.UpdatedAt,
		); err != nil {
			return nil, err
		}
		item.Valid = valid == 1
		result = append(result, item)
	}
	return result, rows.Err()
}

func (s *Store) Sync(ctx context.Context, category string, items []Item) error {
	now := time.Now().Unix()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, item := range items {
		if item.APIBase == "" {
			continue
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO site_sources
				(category, name, root_url, api_base, description, valid, error, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(category, api_base) DO UPDATE SET
				name = excluded.name,
				root_url = excluded.root_url,
				description = excluded.description,
				valid = excluded.valid,
				error = excluded.error,
				updated_at = excluded.updated_at
		`, category, item.Name, item.RootURL, item.APIBase, item.Description, boolInt(item.Valid), item.Error, now, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Create(ctx context.Context, item Record) (Record, error) {
	now := time.Now().Unix()
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO site_sources
			(category, name, root_url, api_base, description, valid, error, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, item.Category, item.Name, item.RootURL, item.APIBase, item.Description, boolInt(item.Valid), item.Error, now, now)
	if err != nil {
		return Record{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return Record{}, err
	}
	item.ID = id
	item.CreatedAt = now
	item.UpdatedAt = now
	return item, nil
}

func (s *Store) Update(ctx context.Context, id int64, item Record) error {
	result, err := s.db.ExecContext(ctx, `
		UPDATE site_sources SET
			name = ?, root_url = ?, api_base = ?, description = ?, valid = ?, error = ?, updated_at = ?
		WHERE id = ?
	`, item.Name, item.RootURL, item.APIBase, item.Description, boolInt(item.Valid), item.Error, time.Now().Unix(), id)
	if err != nil {
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if changed == 0 {
		return errors.New("站点不存在")
	}
	return nil
}

func (s *Store) Delete(ctx context.Context, id int64) error {
	result, err := s.db.ExecContext(ctx, `DELETE FROM site_sources WHERE id = ?`, id)
	if err != nil {
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if changed == 0 {
		return errors.New("站点不存在")
	}
	return nil
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

func ensureDir(path string) error {
	return os.MkdirAll(filepath.Dir(path), 0o755)
}
