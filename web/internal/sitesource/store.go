package sitesource

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

type Availability string

const (
	AvailabilityUnknown     Availability = "unknown"
	AvailabilityAvailable   Availability = "available"
	AvailabilityUnavailable Availability = "unavailable"
)

type Record struct {
	ID           int64        `json:"id"`
	Category     string       `json:"category"`
	Name         string       `json:"name"`
	RootURL      string       `json:"rootUrl"`
	APIBase      string       `json:"apiBase"`
	Description  string       `json:"description"`
	Availability Availability `json:"availability"`
	Error        string       `json:"error,omitempty"`
	CheckedAt    int64        `json:"checkedAt"`
	SortOrder    int64        `json:"sortOrder"`
	CreatedAt    int64        `json:"createdAt"`
	UpdatedAt    int64        `json:"updatedAt"`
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
			availability TEXT NOT NULL DEFAULT 'unknown',
			error TEXT NOT NULL DEFAULT '',
			checked_at INTEGER NOT NULL DEFAULT 0,
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL,
			UNIQUE(category, api_base)
		);
		CREATE INDEX IF NOT EXISTS idx_site_sources_category ON site_sources(category);
	`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("init site source database: %w", err)
	}
	columns, err := db.Query(`PRAGMA table_info(site_sources)`)
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("inspect site source database: %w", err)
	}
	existing := make(map[string]bool)
	for columns.Next() {
		var cid int
		var name, columnType string
		var notNull, primaryKey int
		var defaultValue any
		if err := columns.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &primaryKey); err != nil {
			_ = columns.Close()
			_ = db.Close()
			return nil, fmt.Errorf("inspect site source database: %w", err)
		}
		existing[name] = true
	}
	if err := columns.Close(); err != nil {
		_ = db.Close()
		return nil, err
	}
	if !existing["availability"] {
		if _, err := db.Exec(`ALTER TABLE site_sources ADD COLUMN availability TEXT NOT NULL DEFAULT 'unknown'`); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate site source availability: %w", err)
		}
	}
	if !existing["checked_at"] {
		if _, err := db.Exec(`ALTER TABLE site_sources ADD COLUMN checked_at INTEGER NOT NULL DEFAULT 0`); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate site source checked time: %w", err)
		}
	}
	if !existing["sort_order"] {
		if _, err := db.Exec(`ALTER TABLE site_sources ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate site source sort order: %w", err)
		}
		if _, err := db.Exec(`UPDATE site_sources SET sort_order = id`); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("initialize site source sort order: %w", err)
		}
	}
	if _, err := db.Exec(`
		UPDATE site_sources
		SET error = '', checked_at = 0
		WHERE availability = 'unknown'
	`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("normalize unknown site source status: %w", err)
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) List(ctx context.Context, category string) ([]Record, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at
		FROM site_sources WHERE category = ? ORDER BY sort_order ASC, id ASC
	`, category)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make([]Record, 0)
	for rows.Next() {
		item, err := scanRecord(rows)
		if err != nil {
			return nil, err
		}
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
	if _, err := tx.ExecContext(ctx, `
		UPDATE site_sources
		SET availability = ?, error = '', checked_at = 0, updated_at = ?
		WHERE category = ?
	`, AvailabilityUnknown, now, category); err != nil {
		return err
	}
	for _, item := range items {
		if item.APIBase == "" {
			continue
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO site_sources
				(category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, '', 0, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM site_sources WHERE category = ?), ?, ?)
			ON CONFLICT(category, api_base) DO UPDATE SET
				name = excluded.name,
				root_url = excluded.root_url,
				description = excluded.description,
				availability = excluded.availability,
				error = '',
				checked_at = 0,
				updated_at = excluded.updated_at
		`, category, item.Name, item.RootURL, item.APIBase, item.Description, AvailabilityUnknown, category, now, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ErrNotFound is returned when the target site source does not exist.
var ErrNotFound = errors.New("站点不存在")

// ErrDuplicateAPIBase is returned when another site in the same category already uses the API base.
var ErrDuplicateAPIBase = errors.New("api_base 已存在")

func isUniqueViolation(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}

func (s *Store) Upsert(ctx context.Context, category string, item Item) (Record, error) {
	if item.APIBase == "" {
		return Record{}, errors.New("API 地址为空")
	}
	now := time.Now().Unix()
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO site_sources
			(category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, '', 0, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM site_sources WHERE category = ?), ?, ?)
		ON CONFLICT(category, api_base) DO UPDATE SET
			name = excluded.name,
			root_url = excluded.root_url,
			description = excluded.description,
			availability = excluded.availability,
			error = '',
			checked_at = 0,
			updated_at = excluded.updated_at
	`, category, item.Name, item.RootURL, item.APIBase, item.Description, AvailabilityUnknown, category, now, now); err != nil {
		return Record{}, err
	}
	return s.GetByAPIBase(ctx, category, item.APIBase)
}

func (s *Store) Get(ctx context.Context, id int64) (Record, error) {
	return scanRecord(s.db.QueryRowContext(ctx, `
		SELECT id, category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at
		FROM site_sources WHERE id = ?
	`, id))
}

func (s *Store) GetByAPIBase(ctx context.Context, category, apiBase string) (Record, error) {
	return scanRecord(s.db.QueryRowContext(ctx, `
		SELECT id, category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at
		FROM site_sources WHERE category = ? AND api_base = ?
	`, category, apiBase))
}

func (s *Store) SetAvailability(ctx context.Context, id int64, availability Availability, probeError string) (Record, error) {
	result, err := s.db.ExecContext(ctx, `
		UPDATE site_sources
		SET availability = ?, error = ?, checked_at = ?
		WHERE id = ?
	`, availability, probeError, time.Now().Unix(), id)
	if err != nil {
		return Record{}, err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return Record{}, err
	}
	if changed == 0 {
		return Record{}, ErrNotFound
	}
	return s.Get(ctx, id)
}

func (s *Store) ResetAvailability(ctx context.Context, category string) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE site_sources
		SET availability = ?, error = '', checked_at = 0, updated_at = ?
		WHERE category = ?
	`, AvailabilityUnknown, time.Now().Unix(), category)
	return err
}

func (s *Store) Create(ctx context.Context, item Record) (Record, error) {
	now := time.Now().Unix()
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO site_sources
			(category, name, root_url, api_base, description, availability, error, checked_at, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, '', 0, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM site_sources WHERE category = ?), ?, ?)
	`, item.Category, item.Name, item.RootURL, item.APIBase, item.Description, AvailabilityUnknown, item.Category, now, now)
	if err != nil {
		return Record{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return Record{}, err
	}
	item.ID = id
	item.Availability = AvailabilityUnknown
	item.Error = ""
	item.CheckedAt = 0
	item.CreatedAt = now
	item.UpdatedAt = now
	var sortOrder int64
	if err := s.db.QueryRowContext(ctx, `SELECT sort_order FROM site_sources WHERE id = ?`, id).Scan(&sortOrder); err != nil {
		return Record{}, err
	}
	item.SortOrder = sortOrder
	return item, nil
}

func (s *Store) Update(ctx context.Context, id int64, item Record) error {
	result, err := s.db.ExecContext(ctx, `
		UPDATE site_sources SET
			name = ?, root_url = ?, api_base = ?, description = ?,
			availability = ?, error = '', checked_at = 0, updated_at = ?
		WHERE id = ?
	`, item.Name, item.RootURL, item.APIBase, item.Description, AvailabilityUnknown, time.Now().Unix(), id)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrDuplicateAPIBase
		}
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if changed == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) SetTop(ctx context.Context, category string, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var exists int
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM site_sources WHERE id = ? AND category = ?
	`, id, category).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE site_sources
		SET sort_order = (
			SELECT COALESCE(MIN(sort_order), 0) - 1
			FROM site_sources
			WHERE category = ?
		), updated_at = ?
		WHERE id = ? AND category = ?
	`, category, time.Now().Unix(), id, category); err != nil {
		return err
	}
	return tx.Commit()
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
		return ErrNotFound
	}
	return nil
}

type recordScanner interface {
	Scan(dest ...any) error
}

func scanRecord(scanner recordScanner) (Record, error) {
	var item Record
	var availability string
	err := scanner.Scan(
		&item.ID,
		&item.Category,
		&item.Name,
		&item.RootURL,
		&item.APIBase,
		&item.Description,
		&availability,
		&item.Error,
		&item.CheckedAt,
		&item.SortOrder,
		&item.CreatedAt,
		&item.UpdatedAt,
	)
	if err != nil {
		return Record{}, err
	}
	switch Availability(availability) {
	case AvailabilityAvailable, AvailabilityUnavailable:
		item.Availability = Availability(availability)
	default:
		item.Availability = AvailabilityUnknown
	}
	return item, nil
}

func ensureDir(path string) error {
	return os.MkdirAll(filepath.Dir(path), 0o755)
}
