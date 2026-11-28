package webassets

import "embed"

// Frontend contains the built React application.
//
//go:embed frontend/dist
var Frontend embed.FS
