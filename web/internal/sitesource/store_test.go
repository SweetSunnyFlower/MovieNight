package sitesource

import (
	"context"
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
		{Name: "A", APIBase: "https://a.example/api/provide/vod/", Valid: true},
		{Name: "B", APIBase: "https://b.example/api/provide/vod/", Valid: false, Error: "down"},
	}); err != nil {
		t.Fatal(err)
	}
	items, err := store.List(ctx, CategoryVideo)
	if err != nil || len(items) != 2 {
		t.Fatalf("list items=%d err=%v", len(items), err)
	}

	created, err := store.Create(ctx, Record{
		Category: CategoryX,
		Name:     "C",
		APIBase:  "https://c.example/api/provide/vod/",
		Valid:    true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Update(ctx, created.ID, Record{
		Name:    "C2",
		APIBase: created.APIBase,
		Valid:   true,
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.Delete(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	xItems, err := store.List(ctx, CategoryX)
	if err != nil || len(xItems) != 0 {
		t.Fatalf("x items=%d err=%v", len(xItems), err)
	}
}
