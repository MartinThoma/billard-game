# Billiards

8-ball pool as a progressive web app: installable, playable completely offline,
and it updates itself. No dependencies, no framework, no build tool apart from
a small shell script.

**Play:** https://martin-thoma.com/billard-game/

## Features

- 8-ball for two players on one device, and a training mode for a single player
- Aiming guide: the path of the cue ball up to the first ball, the direction of
  the object ball and the path of the cue ball afterwards. In "Full" mode the
  shot is calculated in advance, exactly, with the current power and spin (it
  runs the same deterministic physics as the real shot).
- Physics with sliding and rolling (follow, draw, stun shots), cushions with
  pocket jaws
- Results, per-player statistics and the current game are stored locally
  (`localStorage`)
- "?" dialog with version, build, a link to the repository and the rules
- Portrait and landscape, mouse, touch and keyboard

## Development

```bash
make run     # build and serve; prints the URL with the LAN IP (e.g. for your phone)
make dev     # serve the sources directly (no service worker, edits show up on reload)
make test    # physics and rules tests (Node.js), or open tests/index.html in a browser
make build   # build only, into _site/
```

The port can be changed with `make run PORT=9000`. Via the network IP the game
works, but offline mode and installing the app do not: browsers only allow
service workers over https or on `localhost`.

The PNG icons are generated from `icons/icon.svg` with `make icons` (headless
Chrome).

## Deployment

Every push to `main` is tested, built and published via GitHub Actions
(`.github/workflows/deploy.yml`). Once, in the repository settings under
*Settings → Pages → Build and deployment → Source*, choose "GitHub Actions".
The repository has to be called `billard-game` for the site to appear at
`martin-thoma.com/billard-game/`. All paths are relative, so the app works
under any path.

The version number is in `VERSION`. Each build also gets the commit id as its
build id; it is written into `index.html`, `version.json` and `js/version.js`.

### Automatic updates despite CDN caching

1. On start, when the tab becomes visible again and every 30 minutes the app
   requests `version.json?t=<timestamp>`. Because of the unique query string the
   response never comes from the Cloudflare cache.
2. The service worker is registered as `sw.js?v=<build>`. A new build id means a
   new script URL, so the browser installs a new worker, and there is no stale
   CDN copy of that either.
3. The new worker downloads all files with `?v=<build>` into its own cache,
   takes control immediately and deletes the old caches.
4. The page saves the game and reloads (never in the middle of a shot).

This requires Cloudflare to treat the query string as part of the cache key.
That is the default ("Caching Level: Standard"). With "Ignore Query String" the
mechanism does not work.

## Structure

| File | Contents |
| --- | --- |
| `js/physics.js` | Table geometry, ball physics, shot prediction |
| `js/rules.js` | 8-ball rules and training mode |
| `js/render.js` | Canvas rendering |
| `js/main.js` | Input, game loop, HUD, dialogs |
| `js/audio.js` | Sound effects (Web Audio, synthesised) |
| `js/storage.js` | Storage of settings, current game and results |
| `js/update.js` | Service worker registration and update checks |
| `sw.js` | Offline cache |
