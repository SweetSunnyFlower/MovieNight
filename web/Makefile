.PHONY: frontend build test run dev docker clean

frontend:
	cd frontend && npm install && npm run build

build: frontend
	go build -o web-server ./cmd/server

test:
	go test ./...
	cd frontend && npm run build

run: build
	./web-server -config config.yaml

dev:
	@echo "Run 'go run ./cmd/server -config config.yaml' and 'cd frontend && npm run dev' in separate terminals."

docker:
	docker build -t movie-night-version-admin .

clean:
	rm -rf web-server frontend/dist
