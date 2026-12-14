export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      if (req.headers.get("Upgrade") !== "websocket")
        return new Response("Expected websocket", { status: 400 });
      if (env.IRAQ_ONLY === "true" && req.cf?.country !== "IQ")
        return new Response("Iraq only", { status: 403 });
      return env.LOBBY.get(env.LOBBY.idFromName("main")).fetch(req);
    }
    return new Response("Not found", { status: 404 });
  },
};

export class Lobby {
  constructor() {
    this.all = new Set();
    this.waiting = null;
  }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  count() { for (const w of this.all) this.send(w, { t: "count", n: this.all.size }); }
  unpair(ws, notify = true) {
    if (this.waiting === ws) this.waiting = null;
    const p = ws.p;
    ws.p = null;
    if (p) { p.p = null; if (notify) this.send(p, { t: "ended" }); }
  }
  find(ws) {
    this.unpair(ws);
    const w = this.waiting;
    if (w && w !== ws) {
      this.waiting = null;
      ws.p = w; w.p = ws;
      this.send(ws, { t: "matched" });
      this.send(w, { t: "matched" });
    } else {
      this.waiting = ws;
      this.send(ws, { t: "waiting" });
    }
  }
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.p = null;
    server.last = 0;
    this.all.add(server);
    this.count();
    server.addEventListener("message", (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      const now = Date.now();
      if (m.t === "find") this.find(server);
      else if (m.t === "leave") this.unpair(server);
      else if (m.t === "msg" && server.p && typeof m.text === "string") {
        if (now - server.last < 300) return;
        server.last = now;
        const text = m.text.trim().slice(0, 500);
        if (text) this.send(server.p, { t: "msg", text });
      } else if (m.t === "typing" && server.p) this.send(server.p, { t: "typing" });
    });
    const bye = () => { this.unpair(server); this.all.delete(server); this.count(); };
    server.addEventListener("close", bye);
    server.addEventListener("error", bye);
    return new Response(null, { status: 101, webSocket: client });
  }
}
