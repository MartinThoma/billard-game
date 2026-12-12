# Billard

8-Ball-Billard als Progressive Web App: installierbar, komplett offline spielbar,
aktualisiert sich selbst. Keine Abhängigkeiten, kein Framework, kein Build-Tool
außer einem kleinen Shell-Skript.

**Spielen:** https://martin-thoma.com/billard-game/

## Funktionen

- 8-Ball für zwei Spieler an einem Gerät und ein Trainingsmodus für eine Person
- Hilfslinie: Weg der Weißen bis zur ersten Kugel, Richtung der getroffenen
  Kugel und Weg der Weißen danach. Im Modus „Voll“ wird der Stoß mit der
  aktuellen Kraft und dem Effet exakt vorausberechnet (dieselbe deterministische
  Physik wie beim echten Stoß).
- Physik mit Gleiten und Rollen (Nachläufer, Rückläufer, Stoppball), Banden mit
  Taschenbacken
- Ergebnisse, Statistik je Spieler und das laufende Spiel werden lokal
  gespeichert (`localStorage`)
- „?“-Dialog mit Version, Build, Link zum Repository und den Spielregeln
- Hoch- und Querformat, Maus, Touch und Tastatur

## Entwicklung

```bash
make run     # bauen und ausliefern; zeigt die URL mit der IP im lokalen Netz (z. B. fürs Handy)
make dev     # Quellen direkt ausliefern (ohne Service Worker, Änderungen sofort sichtbar)
make test    # Tests für Physik und Regeln (Node.js), alternativ tests/index.html im Browser
make build   # nur bauen, nach _site/
```

Der Port lässt sich ändern: `make run PORT=9000`. Über die Netzwerk-IP läuft das
Spiel, aber Offline-Modus und Installation nicht, denn Browser erlauben Service
Worker nur über https oder `localhost`.

Die PNG-Icons werden mit `./scripts/make-icons.sh` (Headless Chrome) aus
`icons/icon.svg` erzeugt.

## Deployment

Jeder Push auf `main` testet, baut und veröffentlicht die Seite über GitHub
Actions (`.github/workflows/deploy.yml`). Einmalig in den Repository-Einstellungen
unter *Settings → Pages → Build and deployment → Source* „GitHub Actions“ wählen.
Das Repository muss `billard-game` heißen, damit die Seite unter
`martin-thoma.com/billard-game/` erscheint. Alle Pfade sind relativ, die App
funktioniert also unter jedem Pfad.

Die Versionsnummer steht in `VERSION`. Jeder Build bekommt zusätzlich die
Commit-ID als Build-ID; sie wird in `index.html`, `version.json` und
`js/version.js` eingesetzt.

### Automatische Updates trotz CDN-Cache

1. Die App fragt beim Start, beim Zurückkehren in den Tab und alle 30 Minuten
   `version.json?t=<Zeitstempel>` ab. Durch den eindeutigen Query-String kommt die
   Antwort nie aus dem Cloudflare-Cache.
2. Der Service Worker wird als `sw.js?v=<build>` registriert. Eine neue Build-ID
   ergibt eine neue Skript-URL, also installiert der Browser einen neuen Worker,
   und auch dafür gibt es keine veraltete CDN-Kopie.
3. Der neue Worker lädt alle Dateien mit `?v=<build>` in einen eigenen Cache,
   übernimmt sofort die Kontrolle und löscht die alten Caches.
4. Die Seite speichert den Spielstand und lädt neu (nie mitten in einem Stoß).

Voraussetzung ist, dass Cloudflare den Query-String als Teil des Cache-Keys
behandelt. Das ist die Standardeinstellung („Caching Level: Standard“). Mit
„Ignore Query String“ funktioniert der Mechanismus nicht.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `js/physics.js` | Tischgeometrie, Kugelphysik, Vorhersage |
| `js/rules.js` | 8-Ball-Regeln und Trainingsmodus |
| `js/render.js` | Canvas-Darstellung |
| `js/main.js` | Eingabe, Spielschleife, Anzeige, Dialoge |
| `js/audio.js` | Soundeffekte (Web Audio, synthetisch) |
| `js/storage.js` | Speicherung von Einstellungen, Spielstand, Ergebnissen |
| `js/update.js` | Service-Worker-Registrierung und Update-Prüfung |
| `sw.js` | Offline-Cache |
