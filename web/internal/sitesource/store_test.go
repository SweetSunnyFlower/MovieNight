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
