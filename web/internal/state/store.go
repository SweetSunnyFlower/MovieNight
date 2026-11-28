package state

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

type Data struct {
	LatestVersion string `json:"latestVersion"`
	ForceUpdate   bool   `json:"forceUpdate"`
}

type Store struct {
	path string
	mu   sync.Mutex
	data Data
}

func NewStore(path string) (*Store, error) {
	store := &Store{path: path}
	raw, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return store, nil
		}
		return nil, fmt.Errorf("read state: %w", err)
	}
	if err := json.Unmarshal(raw, &store.data); err != nil {
		return nil, fmt.Errorf("parse state: %w", err)
	}
	return store, nil
}

func (s *Store) ForceUpdate(latestVersion string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.data.LatestVersion != latestVersion {
		s.data = Data{LatestVersion: latestVersion, ForceUpdate: false}
		if err := s.saveLocked(); err != nil {
			return false, err
		}
	}
	return s.data.ForceUpdate, nil
}

func (s *Store) SetForceUpdate(latestVersion string, enabled bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data = Data{LatestVersion: latestVersion, ForceUpdate: enabled}
	return s.saveLocked()
}

func (s *Store) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}
	raw, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	temp := s.path + ".tmp"
	if err := os.WriteFile(temp, raw, 0o600); err != nil {
		return fmt.Errorf("write state: %w", err)
	}
	if err := os.Rename(temp, s.path); err != nil {
		_ = os.Remove(temp)
		return fmt.Errorf("replace state: %w", err)
	}
	return nil
}
