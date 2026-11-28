package sitesource

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func TestStoreSyncAndCRUD(t *testing.T) {
	store, err := OpenStore(filepath.Join(t.TempDir(), "sources.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()

	if err := store.Sync(ctx, CategoryVideo, []Item{
		{Name: "A", APIBase: "https://a.example/api/provide/vod/"},
	}); err != nil {
		t.Fatal(err)
	}
	items, err := store.List(ctx, CategoryVideo)
	if err != nil || len(items) != 1 {
		t.Fatalf("list items=%d err=%v", len(items), err)
	}
	if items[0].Availability != AvailabilityUnknown || items[0].CheckedAt != 0 {
		t.Fatalf("sync item status = %+v", items[0])
	}

	created, err := store.Create(ctx, Record{
		Category: CategoryX,
		Name:     "C",
		APIBase:  "https://c.example/api/provide/vod/",
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.Availability != AvailabilityUnknown {
		t.Fatalf("created availability = %q", created.Availability)
	}
	available, err := store.SetAvailability(ctx, created.ID, AvailabilityAvailable, "")
	if err != nil {
		t.Fatal(err)
	}
	if available.Availability != AvailabilityAvailable || available.CheckedAt == 0 {
		t.Fatalf("probed record = %+v", available)
	}
	if err := store.Update(ctx, created.ID, Record{
		Name:    "C2",
		APIBase: created.APIBase,
	}); err != nil {
		t.Fatal(err)
	}
	updated, err := store.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Name != "C2" || updated.Availability != AvailabilityUnknown || updated.CheckedAt != 0 {
		t.Fatalf("updated record = %+v", updated)
	}
	if err := store.Delete(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	xItems, err := store.List(ctx, CategoryX)
	if err != nil || len(xItems) != 0 {
		t.Fatalf("x items=%d err=%v", len(xItems), err)
	}
}

func TestStoreSetTopChangesListOrder(t *testing.T) {
	store, err := OpenStore(filepath.Join(t.TempDir(), "sources.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()

	if err := store.Sync(ctx, CategoryVideo, []Item{
		{Name: "First", APIBase: "https://first.example/api/provide/vod/"},
		{Name: "Second", APIBase: "https://second.example/api/provide/vod/"},
		{Name: "Third", APIBase: "https://third.example/api/provide/vod/"},
	}); err != nil {
		t.Fatal(err)
	}
	items, err := store.List(ctx, CategoryVideo)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 || items[0].Name != "First" {
		t.Fatalf("initial order = %+v", items)
	}

	if err := store.SetTop(ctx, CategoryVideo, items[2].ID); err != nil {
		t.Fatal(err)
	}
	items, err = store.List(ctx, CategoryVideo)
	if err != nil {
		t.Fatal(err)
	}
	if got := []string{items[0].Name, items[1].Name, items[2].Name}; got[0] != "Third" || got[1] != "First" || got[2] != "Second" {
		t.Fatalf("order after top = %v", got)
	}
}

func TestStoreUpdateSentinelErrors(t *testing.T) {
	store, err := OpenStore(filepath.Join(t.TempDir(), "sources.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := context.Background()
	a, err := store.Create(ctx, Record{Category: CategoryVideo, Name: "A", APIBase: "https://a.example/"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Create(ctx, Record{Category: CategoryVideo, Name: "B", APIBase: "https://b.example/"}); err != nil {
		t.Fatal(err)
	}
	if err := store.Update(ctx, a.ID, Record{Name: "A", APIBase: "https://b.example/"}); !errors.Is(err, ErrDuplicateAPIBase) {
		t.Fatalf("duplicate update err = %v", err)
	}
	if err := store.Update(ctx, 9999, Record{Name: "X", APIBase: "https://x.example/"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing update err = %v", err)
	}
	if err := store.Delete(ctx, 9999); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing delete err = %v", err)
	}
}
