PORT ?= 8000

.PHONY: run dev build test icons clean

## run: build the site and serve it on all interfaces (shows the LAN IP)
run: build
	python3 -u scripts/serve.py _site $(PORT)

## dev: serve the sources directly (no service worker, edits show up on reload)
dev:
	python3 -u scripts/serve.py . $(PORT)

build:
	./scripts/build.sh

test:
	node tests/run-node.js

icons:
	./scripts/make-icons.sh

clean:
	rm -rf _site
