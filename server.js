import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

class Lobby {
  constructor() {
    this.all = new Set();
    this.waiting = null;
  }

  send(ws, obj) {
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(obj));
      }
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  count() {
    const payload = { t: 'count', n: this.all.size };
    for (const w of this.all) {
      this.send(w, payload);
    }
  }

  unpair(ws, notify = true) {
    if (this.waiting === ws) {
      this.waiting = null;
    }
    const partner = ws.p;
    ws.p = null;
    if (partner) {
      partner.p = null;
      if (notify) {
        this.send(partner, { t: 'ended' });
      }
    }
  }

  find(ws) {
    this.unpair(ws);
    const w = this.waiting;
    if (w && w !== ws && w.readyState === WebSocket.OPEN) {
      this.waiting = null;
      ws.p = w;
      w.p = ws;
      this.send(ws, { t: 'matched' });
      this.send(w, { t: 'matched' });
    } else {
      this.waiting = ws;
      this.send(ws, { t: 'waiting' });
    }
  }

  handleConnection(ws) {
    ws.p = null;
    ws.last = 0;
    this.all.add(ws);
    this.count();

    ws.on('message', (data) => {
      let m;
      try {
        m = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }
      if (!m || typeof m !== 'object') return;

      const now = Date.now();
      if (m.t === 'find') {
        this.find(ws);
      } else if (m.t === 'leave') {
        this.unpair(ws);
      } else if (m.t === 'msg' && ws.p && typeof m.text === 'string') {
        if (now - ws.last < 300) return;
        ws.last = now;
        const text = m.text.trim().slice(0, 500);
        if (text) {
          this.send(ws.p, { t: 'msg', text });
        }
      } else if (m.t === 'typing' && ws.p) {
        this.send(ws.p, { t: 'typing' });
      }
    });

    const bye = () => {
      if (!this.all.has(ws)) return;
      this.unpair(ws);
      this.all.delete(ws);
      this.count();
    };

    ws.on('close', bye);
    ws.on('error', bye);
  }
}

const app = express();
const lobby = new Lobby();

app.get('/ws', (req, res) => {
  res.status(400).send('Expected websocket');
});

app.use(express.static(path.join(__dirname, 'public')));

app.use((req, res) => {
  res.status(404).send('Not found');
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  if (process.env.IRAQ_ONLY === 'true' && req.headers['cf-ipcountry'] !== 'IQ') {
    socket.write('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n\r\nIraq only');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    lobby.handleConnection(ws);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Ghareeb server listening on http://${HOST}:${PORT}`);
});
