package api

import (
	"net"
	"net/http"
	"sync"
	"time"
)

const (
	loginMaxFailures = 5
	loginWindow      = 15 * time.Minute
	loginMaxEntries  = 10000
)

type loginAttempt struct {
	failures int
	first    time.Time
}

// loginLimiter tracks failed login attempts per client IP in memory.
type loginLimiter struct {
	mu       sync.Mutex
	attempts map[string]*loginAttempt
	now      func() time.Time
}

func newLoginLimiter() *loginLimiter {
	return &loginLimiter{attempts: make(map[string]*loginAttempt), now: time.Now}
}

// Blocked reports whether the IP has exhausted its failures in the current window.
func (l *loginLimiter) Blocked(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.attempts[ip]
	if !ok {
		return false
	}
	if l.now().Sub(entry.first) >= loginWindow {
		delete(l.attempts, ip)
		return false
	}
	return entry.failures >= loginMaxFailures
}

func (l *loginLimiter) Fail(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	entry, ok := l.attempts[ip]
	if !ok || now.Sub(entry.first) >= loginWindow {
		if len(l.attempts) >= loginMaxEntries {
			l.pruneLocked(now)
		}
		l.attempts[ip] = &loginAttempt{failures: 1, first: now}
		return
	}
	entry.failures++
}

func (l *loginLimiter) Reset(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.attempts, ip)
}

func (l *loginLimiter) pruneLocked(now time.Time) {
	for ip, entry := range l.attempts {
		if now.Sub(entry.first) >= loginWindow {
			delete(l.attempts, ip)
		}
	}
	// Still full after pruning expired entries: drop arbitrary entries to bound memory.
	for ip := range l.attempts {
		if len(l.attempts) < loginMaxEntries {
			break
		}
		delete(l.attempts, ip)
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
