import { Room, Client, matchMaker } from "@colyseus/core";
import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";
import { KlaxonGame, GameEvent } from "@klaxon/shared";
import { postStat } from "../stats";
import { recordRun, countsForLeaderboard, leaderboardEnabled, saveFeedback } from "../leaderboard";

function genCode(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

class ControlSchema extends Schema {
  @type("string") id = "";
  @type("string") kind = "";
  @type("string") label = "";
  @type("string") value = "";
  @type("number") min = 0;
  @type("number") max = 0;
  @type(["string"]) options = new ArraySchema<string>();
  @type("number") w = 1;
  @type("number") h = 1;
  @type("string") hazard = "";
  @type("string") ownerId = "";
}

class PlayerSchema extends Schema {
  @type("string") id = "";
  @type("string") name = "";
  @type("boolean") connected = true;
  @type("boolean") host = false;
  @type("boolean") ready = false;
  @type([ControlSchema]) panel = new ArraySchema<ControlSchema>();
  @type("string") instructionText = "";
  @type("number") statCompleted = 0;
  @type("number") statExpired = 0;
  @type("boolean") eventDone = false;
  // Training: Infobox pro Spieler
  @type("string") coachRole = "";
  @type("string") coachText = "";
  @type("boolean") coachAck = false;
  @type("boolean") coachAcked = false;
  @type("string") hlControlId = "";
  // nur mit DEBUG_TARGETS=1 befüllt (für automatisierte Tests):
  @type("string") dbgTargetControlId = "";
  @type("string") dbgTargetValue = "";
}

class GameState extends Schema {
  @type("string") phase = "lobby";
  @type("number") level = 0;
  @type("number") health = 50;
  @type("number") deathLimit = 0;
  @type("number") startLevel = 3;
  @type("string") code = "";
  @type("string") eventType = "";
  @type("number") eventMs = 0;
  @type("boolean") intermission = false;
  @type("number") intermissionMs = 0;
  @type("boolean") tutorial = false;
  @type("number") tutStep = 0;
  @type("number") tutTotal = 0;
  @type("string") tutTitle = "";
  @type("number") cmdMs = 0; // Training: Timer-Dauer pro Befehl, 0 = kein Timer
  @type("boolean") paused = false; // Debug-Pause (im HUD sichtbar)
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
}

export class KlaxonRoom extends Room {
  state = new GameState();
  maxClients = 8;
  private kicked = new Set<string>();
  private game!: KlaxonGame;
  private debug = process.env.DEBUG_TARGETS === "1";
  private reveal = false;
  private debugKey = process.env.DEBUG_KEY || "";
  private createdAt = 0;
  private startedAt = 0;
  private endLogged = false;
  private peak = 0;
  private motionPlayers = new Set<string>();
  private debugAuthed = new Set<string>();
  private tutorialAborted = false;
  private tutorialStepSeen = 0;
  // Leaderboard: crew size at the start; tainted = debug tools used in this game (does not count).
  private startCrew = 0;
  private tainted = false;
  private devMode = this.debug || process.env.SINGLE_PLAYER === "1" || !!process.env.FORCE_EVENT;

  onCreate(options: any) {
    this.game = new KlaxonGame({ singlePlayer: process.env.SINGLE_PLAYER === "1" });
    const code = String(options?.code || genCode()).toUpperCase().slice(0, 6);
    this.setMetadata({ code });
    this.state.code = code;
    this.game.forceEvent = process.env.FORCE_EVENT || "";
    if (options?.training === true) this.game.setStartLevel(0); // neue Hosts: Training vorgewaehlt
    this.createdAt = Date.now();

    this.onMessage("setName", (client, name: string) => {
      const p = this.game.players.get(client.sessionId);
      if (p) p.name = String(name ?? "").slice(0, 20) || p.name;
      this.syncFull();
    });
    this.onMessage("ready", (client, ready: boolean) => {
      this.game.setReady(client.sessionId, !!ready);
      this.syncFull();
    });
    this.onMessage("start", (client) => {
      const p = this.game.players.get(client.sessionId);
      if (p?.host && this.game.start()) { this.lock(); this.syncFull(); this.startedAt = Date.now(); this.endLogged = false; this.startCrew = this.game.players.size; this.tainted = this.devMode || this.reveal; this.tutorialAborted = false; this.tutorialStepSeen = 1; postStat({ event: "start", rid: this.roomId, room: this.state.code, players: this.game.players.size, startSector: this.game.startLevel, motion: [...this.game.players.values()].filter((pl) => this.motionPlayers.has(pl.id)).length }); }
    });
    this.onMessage("playAgain", (client) => {
      const p = this.game.players.get(client.sessionId);
      if (p?.host && this.game.backToLobby()) { this.unlock(); this.syncFull(); }
    });
    this.onMessage("clearHazard", (client, controlId: string) => {
      const events = this.game.clearHazard(client.sessionId, String(controlId));
      if (events.length) { events.forEach((e) => this.emitEvent(e)); this.syncFull(); }
    });
    this.onMessage("motion", (client, on: boolean) => {
      if (on) this.motionPlayers.add(client.sessionId); else this.motionPlayers.delete(client.sessionId);
    });
    this.onMessage("tutorialAck", (client) => {
      emitSync(this.game.ackTutorial(client.sessionId));
    });
    this.onMessage("tutorialSkip", (client) => {
      if (isHost(client)) emitSync(this.game.skipTutorialStep());
    });
    this.onMessage("tutorialEnd", (client) => {
      if (isHost(client)) { this.tutorialAborted = true; emitSync(this.game.endTutorial()); }
    });
    this.onMessage("eventAction", (client) => {
      const events = this.game.markEventDone(client.sessionId);
      events.forEach((e) => this.emitEvent(e));
      this.syncFull();
    });
    this.onMessage("continueSector", () => {
      const events = this.game.continueSector();
      if (events.length) { events.forEach((e) => this.emitEvent(e)); this.syncFull(); }
    });
    const isHost = (client: Client) => !!this.game.players.get(client.sessionId)?.host;
    const debugOk = (client: Client) => isHost(client) && (!this.debugKey || this.debugAuthed.has(client.sessionId));
    // Debug tools that change the game: allowed, but the game no longer counts for the leaderboard.
    const cheat = (client: Client) => { if (!debugOk(client)) return false; this.tainted = true; return true; };
    const emitSync = (events: GameEvent[]) => { events.forEach((e) => this.emitEvent(e)); this.syncFull(); };
    this.onMessage("debug:event", (client, type: string) => { if (cheat(client)) emitSync(this.game.forceStartEvent(String(type))); });
    this.onMessage("debug:hazard", (client, kind: string) => { if (cheat(client)) emitSync(this.game.debugHazard(String(kind || "broken"))); });
    this.onMessage("debug:clearHazards", (client) => { if (cheat(client)) { this.game.debugClearHazards(); this.syncFull(); } });
    this.onMessage("debug:health", (client, delta: number) => { if (cheat(client)) { this.game.debugHealth(Number(delta) || 0); this.syncFull(); } });
    this.onMessage("debug:nextLevel", (client) => { if (cheat(client)) emitSync(this.game.debugNextLevel()); });
    this.onMessage("debug:gameOver", (client) => { if (cheat(client)) emitSync(this.game.debugGameOver()); });
    this.onMessage("debug:solve", (client, all: boolean) => { if (cheat(client)) emitSync(this.game.debugSolve(client.sessionId, !!all)); });
    this.onMessage("debug:forceStart", (client) => { if (cheat(client) && this.game.start(true)) { this.lock(); this.syncFull(); this.startedAt = Date.now(); this.endLogged = false; this.startCrew = this.game.players.size; } });
    this.onMessage("debug:reveal", (client, on: boolean) => { if (cheat(client)) { this.reveal = !!on; this.syncFull(); } });
    this.onMessage("debug:pause", (client, on: boolean) => { if (cheat(client)) { this.game.paused = !!on; this.syncFull(); } });
    this.onMessage("debug:stats", async (client) => {
      if (!debugOk(client)) return;
      try {
        const rooms = await matchMaker.query({ name: "klaxon" });
        const players = rooms.reduce((n: number, r: any) => n + (r.clients || 0), 0);
        const mem = process.memoryUsage();
        client.send("debug:stats", {
          rooms: rooms.length,
          players,
          uptime: Math.round(process.uptime()),
          rssMB: Math.round(mem.rss / 1048576),
          heapMB: Math.round(mem.heapUsed / 1048576),
          ts: Date.now(),
        });
      } catch (e) {
        client.send("debug:stats", { error: String(e) });
      }
    });
    this.onMessage("kick", (client, targetId: string) => {
      const host = this.game.players.get(client.sessionId);
      if (!host?.host || client.sessionId === targetId) return;
      this.kicked.add(String(targetId));
      const events = this.game.removePlayer(String(targetId));
      events.forEach((e) => this.emitEvent(e));
      this.syncFull();
      const target = this.clients.find((c) => c.sessionId === targetId);
      if (target) { try { target.leave(1000); } catch { /* ignore */ } }
    });
    this.onMessage("setDifficulty", (client, level: number) => {
      const p = this.game.players.get(client.sessionId);
      if (p?.host && this.game.phase === "lobby") { this.game.setStartLevel(Number(level)); this.syncFull(); }
    });
    this.onMessage("feedback", (client, m: unknown) => {
      const p = this.game.players.get(client.sessionId);
      const o = (typeof m === "object" && m ? m : { text: m }) as { text?: unknown; email?: unknown; contact?: unknown };
      const clean = String(o.text ?? "").slice(0, 500).trim();
      if (!clean) return;
      // Email optional; ungueltig -> verworfen. Geht nur ans Sheet (JSON), nie in ntfy-Text/Logs.
      const rawEmail = String(o.email ?? "").trim().slice(0, 120);
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail) ? rawEmail : "";
      const contact = !!email && o.contact === true;
      const line = `[Klaxon] ${p?.name || "?"} (sector ${this.game.level}, diff ${this.game.startLevel}): ${clean}`;
      console.log("FEEDBACK", line);
      const send = (hook: string) => {
        // ntfy.sh will reinen Text; Discord/Slack/Apps-Script koennen JSON.
        const isText = /ntfy\.sh/i.test(hook);
        const init = isText
          ? { method: "POST", headers: { "Content-Type": "text/plain" }, body: line }
          : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: line, text: line, event: "feedback", rid: this.roomId, room: this.state.code, pid: client.sessionId, msg: clean, email, contact: contact ? "yes" : "no" }) };
        fetch(hook, init).catch((e) => console.error("feedback webhook failed:", e));
      };
      const hooks = [process.env.FEEDBACK_WEBHOOK, process.env.FEEDBACK_WEBHOOK_2]
        .filter(Boolean)
        .flatMap((h) => String(h).split(/[\s,]+/))
        .filter(Boolean);
      for (const h of hooks) send(h);
      saveFeedback({ rid: this.roomId, room: this.state.code, pid: client.sessionId, sector: this.game.level,
        difficulty: this.game.startLevel, msg: clean, email, contact })
        .catch((e) => console.error("feedback db failed:", e));
      client.send("feedbackAck", true);
    });
    this.onMessage("setControl", (client, m: { controlId: string; value: string }) => {
      const res = this.game.handleControlChange(client.sessionId, m?.controlId, String(m?.value ?? ""));
      res.events.forEach((e) => this.emitEvent(e));
      this.syncFull();
    });

    // Zeitschritt: Drain/Ablauf
    this.clock.setInterval(() => {
      const events = this.game.tick();
      if (events.length) {
        events.forEach((e) => this.emitEvent(e));
        this.syncFull();
      } else {
        this.syncDynamic();
      }
    }, 250);
  }

  onJoin(client: Client, options: any) {
    const name = String(options?.name || "Player").slice(0, 20) || "Player";
    const maxTiles = Number(options?.maxTiles) || 6;
    this.game.addPlayer(client.sessionId, name, maxTiles);
    if (this.debugKey && String(options?.debugKey || "") === this.debugKey) this.debugAuthed.add(client.sessionId);
    this.peak = Math.max(this.peak, this.game.players.size);
    postStat({ event: "device", rid: this.roomId, room: this.state.code, pid: client.sessionId,
      os: String(options?.os || ""), w: Number(options?.sw) || "", h: Number(options?.sh) || "", dpr: Number(options?.dpr) || "",
      orient: String(options?.orient || ""), pwa: Number(options?.pwa) || 0 });
    this.syncFull();
  }

  async onLeave(client: Client, code?: number) {
    if (this.kicked.has(client.sessionId)) { this.kicked.delete(client.sessionId); return; }
    const p = this.game.players.get(client.sessionId);
    if (p) { p.connected = false; this.syncFull(); }
    try {
      if (code === 1000) throw new Error("consented");
      await this.allowReconnection(client, 30);
      if (p) { p.connected = true; this.syncFull(); }
    } catch {
      const events = this.game.removePlayer(client.sessionId);
      events.forEach((e) => this.emitEvent(e));
      this.syncFull();
    }
  }

  private emitEvent(e: GameEvent) {
    this.broadcast("evt", e);
    if (e.type === "tutorialStep" && this.game.tutorial) {
      // pro erreichtem Schritt einmal loggen (wo brechen Crews ab?)
      const n = this.game.tutorial.stepNo();
      if (n > this.tutorialStepSeen) {
        this.tutorialStepSeen = n;
        postStat({ event: "tutorial", rid: this.roomId, room: this.state.code, players: this.game.players.size, step: n, total: this.game.tutorial.total(), title: this.game.tutorial.title() });
      }
    }
    if (e.type === "tutorialEnd") {
      postStat({ event: "tutorialEnd", rid: this.roomId, room: this.state.code, players: this.game.players.size, step: this.tutorialStepSeen, aborted: this.tutorialAborted, durationSec: Math.round((Date.now() - this.startedAt) / 1000) });
      this.unlock();
    }
    if (e.type === "gameOver" && !this.endLogged) {
      this.endLogged = true;
      postStat({ event: "end", rid: this.roomId, room: this.state.code, players: this.game.players.size, peakPlayers: this.peak, startSector: this.game.startLevel, endSector: this.game.level, durationSec: Math.round((Date.now() - this.startedAt) / 1000) });
      void this.recordLeaderboard((Date.now() - this.startedAt) / 1000);
    }
  }

  // Saves the finished run and tells the crew where it stands (message "ranking").
  private async recordLeaderboard(durationSec: number) {
    if (!leaderboardEnabled() || this.tainted || this.game.tutorial) return;
    const run = {
      startSector: this.game.startLevel, endSector: this.game.level, crew: this.startCrew, durationSec,
      players: [...this.game.players.values()].map((p) => ({ id: p.id, name: p.name, completed: p.statCompleted, expired: p.statExpired })),
    };
    if (!countsForLeaderboard(run)) return;
    try {
      const ranking = await recordRun(run);
      if (ranking && this.game.phase === "over") this.broadcast("ranking", ranking);
    } catch (e) {
      console.error("leaderboard failed:", e);
    }
  }

  private syncDynamic() {
    this.state.phase = this.game.phase;
    this.state.level = this.game.level;
    this.state.health = Math.round(this.game.health);
    this.state.deathLimit = Math.round(this.game.deathLimit);
    this.state.startLevel = this.game.startLevel;
    this.state.eventType = this.game.event?.type ?? "";
    this.state.eventMs = this.game.event?.ms ?? 0;
    this.state.intermission = !!this.game.intermission;
    this.state.intermissionMs = this.game.intermission ? 10000 : 0;
    const tut = this.game.tutorial;
    this.state.tutorial = !!tut;
    this.state.tutStep = tut ? tut.stepNo() : 0;
    this.state.tutTotal = tut ? tut.total() : 0;
    this.state.tutTitle = tut ? tut.title() : "";
    this.state.cmdMs = tut ? tut.timerMs() : 0;
    this.state.paused = this.game.paused;
  }

  private syncFull() {
    this.syncDynamic();
    // Spieler entfernen, die nicht mehr existieren
    for (const id of [...this.state.players.keys()]) {
      if (!this.game.players.has(id)) this.state.players.delete(id);
    }
    for (const ep of this.game.players.values()) {
      let sp = this.state.players.get(ep.id);
      if (!sp) { sp = new PlayerSchema(); sp.id = ep.id; this.state.players.set(ep.id, sp); }
      sp.name = ep.name;
      sp.connected = ep.connected;
      sp.host = ep.host;
      sp.ready = ep.ready;
      sp.instructionText = ep.instruction?.text ?? "";
      sp.statCompleted = ep.statCompleted;
      sp.statExpired = ep.statExpired;
      sp.eventDone = this.game.event ? this.game.event.done.has(ep.id) : false;
      const coach = this.game.tutorial?.coach(ep.id);
      sp.coachRole = coach?.role ?? "";
      sp.coachText = coach?.text ?? "";
      sp.coachAck = coach?.ack ?? false;
      sp.coachAcked = coach?.acked ?? false;
      sp.hlControlId = coach?.highlight ?? "";
      const showDbg = this.debug || this.reveal;
      sp.dbgTargetControlId = showDbg ? (ep.instruction?.targetControlId ?? "") : "";
      sp.dbgTargetValue = showDbg ? (ep.instruction?.targetValue ?? "") : "";

      // Panel nur neu aufbauen, wenn es sich geändert hat (Start/Level-Up)
      const changed = sp.panel.length !== ep.panel.length ||
        (ep.panel[0] && sp.panel[0] && sp.panel[0].id !== ep.panel[0].id);
      if (changed) {
        sp.panel.clear();
        for (const c of ep.panel) {
          const cs = new ControlSchema();
          cs.id = c.id; cs.kind = c.type; cs.label = c.label; cs.value = c.value;
          cs.min = c.min ?? 0; cs.max = c.max ?? 0; cs.ownerId = c.ownerId;
          cs.w = c.w ?? 1; cs.h = c.h ?? 1; cs.hazard = c.hazard ?? "";
          cs.options = new ArraySchema<string>(...(c.options ?? []));
          sp.panel.push(cs);
        }
      } else {
        // nur Werte aktualisieren
        for (let i = 0; i < ep.panel.length; i++) { sp.panel[i].value = ep.panel[i].value; sp.panel[i].hazard = ep.panel[i].hazard ?? ""; }
      }
    }
  }
}
