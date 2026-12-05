# Klaxon — Backlog (Known Issues & Improvements)

Offene Punkte aus Playtests und Ideen. Wir gehen sie **einzeln** an: pro Punkt steht
hier ein Loesungsplan; bevor gebaut wird, besprechen wir den Ansatz im Chat und
verfeinern ihn. Erledigtes steht in den [Releases](https://github.com/malaxy25/klaxon/releases).

Legende: **Prio** hoch/mittel/niedrig, **Aufwand** S/M/L.

## Stand (05.12.2026)

- **Aktuell v0.10.2 (23.11.2026):** Globales Leaderboard (P9) live, Startbildschirm-Rangliste, Namenfilter,
  Statistik/Feedback in Neon, Sternenfeld hinter dem ganzen Spiel. Seither keine Code-Aenderungen.
- **Offen:** Dependabot-PR #8 (npm minor/patch, CI gruen) wartet auf Merge.
- **Naechster Schritt:** mit Andrea festlegen (offene Punkte unten nach Prio, z. B. Admin-Seite P9).
- **Offene Fragen an Andrea:** keine
- **Voraussetzungen / Startcheck:** vor Deploy `/stats` pruefen (niemand spielt). Push loest ein Release aus.

---

## Gameplay

Erledigt (Plaene im Git-Verlauf von `BACKLOG.md`, Details in den Releases):
**G1** Kaputte Panels / Reparatur (v0.7.0, heute 6 Pannen), **G2** Spezial-Team-Events (v0.8.0, heute 6 Events),
**G3** Training-Modus (19.10.2026, `packages/shared/src/tutorial.ts`).

---

## Audio & Optik

### A2 — Cockpit-Feinschliff weiter   (Prio: mittel, Aufwand: M, iterativ)
> 🔶 **In Arbeit** (v0.7.0: LED-Readouts, Scanline; v0.8.2: Kippschalter, Slider-Ticks). Weiter iterativ.
> ✅ **Paket 2026-10-20:** Befehl tippt sich im Terminal-Stil ein (Cursor), HUD im LED-Look
> (SECTOR 01 / TRAINING 04/24), Warp-Sterne hinter dem HUD (schneller je Sektor, rot bei Alarm),
> rotes Warnlicht bei Alarm, Riss im Bildschirm bei Schaden (nicht im Training), Funken auf
> kaputten/kurzgeschlossenen Controls. Bewusst NICHT: rote Todeslinie in der Hull-Leiste -
> leer = Game Over, voll = naechster Sektor ist einfacher.

**Problem:** Erster Pass ist drin (Metall, Nieten, Glow). Das Original hat mehr:
physische Kippschalter, 7-Segment-Ziffern, Schiff/Starfield-Header, Panel-Fugen.

**Plan:** CSS iterativ - echter Kippschalter-Look, LED-Segment-Ziffern, schmaler
animierter Warp-Header (Vorsicht Hoehe auf dem Mini), Panel-Trennfugen. Nach jedem
Schritt auf dem Geraet pruefen.

**Zu klaeren:** Wie weit Richtung "busy Cockpit" vs. "clean/modern"?

---

## Polish & Infrastruktur

Erledigt: **P1** Reconnect (v0.8.3), **P2** 4-stelliger Raumcode (v0.7.0), **P3** PWA-Installation (v0.8.3;
fuer knackige iOS-Icons spaeter PNGs).

### P4 — Echtes 4x4-Packing   (Prio: niedrig, Aufwand: M)
Statt CSS-`dense` ein echtes Bin-Packing ohne Luecken. Seit "wenige Kacheln" kaum noch
noetig - nur falls Luecken stoeren.

### P6 — Debug-Panel absichern   (Prio: niedrig, jetzt; hoch vor oeffentlichem Launch)
> ✅ **Mechanismus da (v0.8.21):** optionaler Server-Env `DEBUG_KEY`; ist er gesetzt, schaltet nur `?debug=<KEY>` frei. Fuer den oeffentlichen Launch einmal setzen.
Das Debug-Panel (`?debug` / Version 5x tippen) ist nur host-geprueft, nicht passwort-/
serverseitig gesperrt. Fuer den Freundeskreis ok. Vor einem echten oeffentlichen Launch:
serverseitig nur bei gesetztem Debug-Flag erlauben (z. B. Env `ALLOW_DEBUG=1`), sonst
`debug:*`-Messages ignorieren.

### P5 — Kleinkram   (Prio: niedrig, Aufwand: S)
Mehr Technobabble-Vielfalt (Wortlisten erweitern), Feintuning der Schwierigkeitskurve
nach weiteren Playtests, evtl. Spielernamen serverseitig eindeutig machen.

### P7 — Feinschliff aus Okt-Playtests   (Prio: niedrig, Aufwand: S)
- **Insane-Obergrenze:** Schwierigkeit cappt um Sektor ~8-9; falls Insane oben nochmal haerter
  werden soll, Caps in `difficulty.ts` fuer hohe Level anheben (reine Balance).
- **Tuning nach echtem Spiel:** Tap-Fallback-Anzahl (aktuell 10) und Schuld-Toast-Texte
  (Formulierung/Sprache) bei Bedarf anpassen.

### P9 — Globales Leaderboard   (Prio: hoch, Aufwand: M)
> **Gebaut (23.11.2026), aktiv sobald `DATABASE_URL` auf Render gesetzt ist.**

**Problem (Playtest-Feedback):** Spielende wissen nach dem Spiel nicht, wie gut sie waren – «Solid crew»
und der eigene Bestwert sagen nichts ohne Vergleich.

**Loesung:** Neon-Projekt «klaxon» (Frankfurt), Tabellen `runs` und `run_players` (Schema in
`packages/server/src/leaderboard.ts`). Nach Game over speichert der Server das Spiel und schickt
«ranking»: Crew «Better than X% of all crews» + Platz, pro Person Tempo (Befehle/Minute) «faster than
X% of players», Top 10 aller Zeiten mit Usernamen. Prozent erst ab 10 Vergleichswerten.
Zaehlt nicht: Training, allein, unter 30 s, Debug-Werkzeuge im Spiel (auch Reveal), Dev-Modi.
Ohne `DATABASE_URL` bleibt alles wie bisher.

**Live seit 23.11.2026** (`DATABASE_URL` gesetzt, Testspiel geprueft und wieder geloescht).
Dazu: Hinweis unter dem Namen («may appear on the public leaderboard»), Wortfilter (`names.ts`,
gesperrte Namen erscheinen als «Anonymous»), Startbildschirm «Top crews this week / all time»
(`GET /leaderboard`, 5 Min. Cache gegen Neon-Compute). Usage/Devices/Feedback zusaetzlich in Neon
(`events`, `feedback`), Sheet-Daten importiert, Webhooks laufen parallel (siehe `docs/STATS.md`).

**Offen:** Admin-Seite (Vorschlag im Chat 23.11.); Sheet-Webhooks abschalten, wenn Neon passt.

### P8 — TypeScript 7   (Prio: niedrig, Aufwand: M, blockiert)
TS 7 (Go-native) ist da, aber Svelte/Vite-Tooling braucht die TS-API (ab 7.1). Per
Dependabot-Ignore zurueckgestellt; nachziehen, sobald die Tools TS7 unterstuetzen.

---

## Erledigt (Auszug)

Siehe [CHANGELOG](CHANGELOG.md): Namen, Play-again, Sound (Basis), Screenshake,
Level-Banner, Countdown, Cold-Start-Overlay + Retry, How-to-play, Schwierigkeits-Presets,
End-of-game-Stats, In-Game-Feedback (persistent via ntfy/Google Sheet), One-Screen-Fit,
Cockpit-Pass, Alien-Schleim, 8 Spieler, Kick, Offline-Anzeige, Reconnect, PWA, 6 Events (inkl. echtes Wurmloch), In-Game-Debug-Panel (?debug) mit Server-Stats, responsive/kompakte Kacheln + Pro-Geraet-Kachel-Cap, CI-Build-Gate.

**Neuer (ab v0.8.44):** Dependabot + sichere Dep-Updates, **Node 26**, **Rebrand @klaxon/\***,
Teilen-Button + OG-Vorschau + Scan-to-Join-Prefill, **MIT-Lizenz**, animierter Trailer (mit Soundtrack),
Safe-Area-Fix (Notch), groessere Labels, Dial echter Kreis, **Crew-Rang + Bestwert** + Scoreboard-Legende,
**/health** (Keep-warm-Cron) + **/stats** + Live-"crews playing"-Badge, **Motion-first Events** (Tap teurer/klein),
garantierte **Panel-Vielfalt**, **Schuld-Toast** bei verpatzten Events, Boarding-Karte nur bei echtem Kaltstart.
