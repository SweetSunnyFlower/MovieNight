package state

import "testing"

func TestForceUpdateResetsWhenVersionChanges(t *testing.T) {
	store, err := NewStore(t.TempDir() + "/state.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SetForceUpdate("1.0.0", true); err != nil {
		t.Fatal(err)
	}
	force, err := store.ForceUpdate("1.0.0")
	if err != nil || !force {
		t.Fatalf("expected forced latest version, force=%v err=%v", force, err)
	}
	force, err = store.ForceUpdate("1.1.0")
	if err != nil {
		t.Fatal(err)
	}
	if force {
		t.Fatal("force update must reset when latest version changes")
	}
}
