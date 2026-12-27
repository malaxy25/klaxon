# Klaxon — Wartung (Libraries, Node, Deploy aktuell halten)

Faustregel: **nicht staendig updaten, sondern bewusst 1-2x pro Jahr** - und **immer
lokal bauen + einmal durchspielen, bevor du pushst** (Render deployt sonst kaputten Code).

## Die goldene Regel
Nach JEDER Aenderung an Abhaengigkeiten oder Node:
```
npm run build:shared && npm run build:server && npm run build -w @klaxon/client
```
Dann lokal starten (`npm run dev:server` + `npm run dev:client`) und mit `?debug`
(Events/Hazards/Solve) einmal durchtesten. Erst danach committen und pushen.

## Was ist veraltet? / Sicherheit
```
npm outdated        # zeigt aktuell / gewuenscht / neuste Version je Paket
npm audit           # bekannte Sicherheitsluecken
npm audit fix       # sichere Fixes automatisch
```

## Updaten
- **Sanft** (innerhalb erlaubter Ranges, empfohlen als Erstes):
  ```
  npm update
  ```
- **Grosse Spruenge** (neue Major-Version, z. B. Colyseus 0.18 -> 0.19, Svelte 5 -> 6,
  Vite 8 -> 9): **einzeln** und getestet, nie alles auf einmal:
  ```
  npm install colyseus@latest @colyseus/core@latest @colyseus/schema@latest @colyseus/sdk@latest
  # danach IMMER: bauen + durchspielen (goldene Regel)
  ```
  Bei Majors kann es Breaking Changes geben - vorher den CHANGELOG/Migrationsguide des
  Pakets lesen (oder eine KI mit dem Diff drueberschauen lassen). Colyseus und Svelte
  haben in der Vergangenheit API-Aenderungen gehabt (z. B. defineServer/Runes) - dort
  besonders vorsichtig.

## package-lock.json
- Muss **committet** sein. Render baut den Server mit `npm ci`, was exakt die Versionen
  aus dem Lock installiert -> gleiche Builds lokal wie in Produktion.
- Nach einem Update aendert sich das Lock automatisch (`npm install`/`update`) -> mit
  committen.

## Node-Version
- Der Server-Container nutzt die Node-Version aus dem **Dockerfile** (Repo-Root):
  ```
  FROM node:26-alpine
  ```
  Wenn ein Build ploetzlich streikt, ist die Node-Version der erste Verdacht. Zum
  Aendern nur diese Zeile anpassen (z. B. auf `node:26-alpine`) und lokal mit derselben
  Node-Version testen. Deine lokale Version pruefen: `node -v`.
- Vite/Svelte/Colyseus vertragen aktuelle LTS-Versionen; bei einem Sprung die erste
  Render-Deploy-Log-Ausgabe im Auge behalten.

## Aktuelle gepinnte Kernversionen (Stand dieses Release)
- @colyseus/core 0.18.31, @colyseus/ws-transport 0.18.5, @colyseus/schema 5.0.53, @colyseus/sdk 0.18.11
- svelte 5.63.0, vite 8.4.6, typescript 7.1.2, qrcode 1.5.4
- Node im Container: 26 (alpine)
- **Nicht** das Sammelpaket `colyseus` installieren: es zieht auth, monitor und playground mit (ungenutzt, mit offenen Luecken).

## Deploy & Verifikation
- Push auf `main` -> beide Render-Dienste deployen automatisch (Server aus Dockerfile,
  Client als Static Site). Details: `docs/DEPLOY.md`, Variablen: `docs/ENV.md`.
- **Nach dem Deploy pruefen:** Release auf GitHub erstellt (Footer zeigt es nach ein paar Minuten); Server-Logs im
  Render-Dashboard ohne Fehler; kurz eine Runde mit zwei Geraeten testen.
- **Cold Start:** Der Free-Tier-Server "schlaeft" nach Leerlauf ein; der erste Zugriff
  dauert ~30-60 s (Client zeigt ein Reconnect/Connecting-Overlay). Fuer eine Party den
  Server vorher einmal aufwecken (Server-URL im Browser oeffnen).

## Rollback (falls ein Deploy kaputt ist)
- Schnell: im Render-Dashboard beim Dienst "Rollback" auf ein frueheres Deploy.
- Sauber: den letzten Commit ruecknehmen und pushen:
  ```
  git revert HEAD
  git push
  ```
