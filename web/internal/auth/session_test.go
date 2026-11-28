package auth

import (
	"net/http/httptest"
	"testing"
	"time"
)

func TestSessionLifecycle(t *testing.T) {
	manager := NewSessionManager([]byte("01234567890123456789012345678901"), time.Hour, false, "admin", "secret")
	if manager.Authenticate("admin", "wrong") {
		t.Fatal("wrong password accepted")
	}
	if !manager.Authenticate("admin", "secret") {
		t.Fatal("correct password rejected")
	}
	recorder := httptest.NewRecorder()
	if err := manager.Issue(recorder, "admin"); err != nil {
		t.Fatal(err)
	}
	response := recorder.Result()
	cookies := response.Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies = %d", len(cookies))
	}
	request := httptest.NewRequest("GET", "/", nil)
	request.AddCookie(cookies[0])
	if !manager.Valid(request) {
		t.Fatal("issued session is invalid")
	}
	manager.Revoke()
	if manager.Valid(request) {
		t.Fatal("revoked session still valid")
	}
}
