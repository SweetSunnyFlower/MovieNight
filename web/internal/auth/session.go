package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

const cookieName = "movie_night_admin"

type SessionManager struct {
	secret       []byte
	ttl          time.Duration
	secureCookie bool
	username     string
	password     string
}

type payload struct {
	Subject string `json:"sub"`
	Expires int64  `json:"exp"`
}

func NewSessionManager(secret []byte, ttl time.Duration, secureCookie bool, username, password string) *SessionManager {
	return &SessionManager{
		secret:       secret,
		ttl:          ttl,
		secureCookie: secureCookie,
		username:     username,
		password:     password,
	}
}

func (m *SessionManager) Authenticate(username, password string) bool {
	usernameOK := subtle.ConstantTimeCompare([]byte(username), []byte(m.username)) == 1
	passwordOK := subtle.ConstantTimeCompare([]byte(password), []byte(m.password)) == 1
	return usernameOK && passwordOK
}

func (m *SessionManager) Issue(w http.ResponseWriter, username string) error {
	data := payload{Subject: username, Expires: time.Now().Add(m.ttl).Unix()}
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	token := encoded + "." + m.sign(encoded)
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secureCookie,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(m.ttl.Seconds()),
	})
	return nil
}

func (m *SessionManager) Clear(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secureCookie,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

func (m *SessionManager) Valid(r *http.Request) bool {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return false
	}
	parts := strings.Split(cookie.Value, ".")
	if len(parts) != 2 || !hmac.Equal([]byte(parts[1]), []byte(m.sign(parts[0]))) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false
	}
	var data payload
	if json.Unmarshal(raw, &data) != nil || data.Subject != m.username || data.Expires < time.Now().Unix() {
		return false
	}
	return true
}

func (m *SessionManager) Username() string {
	return m.username
}

func (m *SessionManager) sign(value string) string {
	mac := hmac.New(sha256.New, m.secret)
	_, _ = mac.Write([]byte(value))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
