import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import {
  createWorld, addTank, removeTank, step, snapshot, spawnEnemy, resetRound,
  TICK_RATE, MAX_PLAYERS, type World, type ClientMsg, type ServerMsg,
} from "../shared/game.ts";

const PORT = Number(process.env.PORT ?? 3000);
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

// ---------- Раздача статики (клиент) ----------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".map": "application/json",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
    res.end(data);
  });
});

// ---------- Комнаты ----------

interface Room {
  code: string;
  world: World;
  clients: Map<number, WebSocket>;
  timer: NodeJS.Timeout;
}

const rooms = new Map<string, Room>();
let nextPlayerId = 1;

function makeCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code: string;
  do code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  while (rooms.has(code));
  return code;
}

function createRoom(): Room {
  const room: Room = {
    code: makeCode(),
    world: createWorld(),
    clients: new Map(),
    timer: setInterval(() => tickRoom(room), 1000 / TICK_RATE),
  };
  rooms.set(room.code, room);
  console.log(`Комната ${room.code} создана`);
  return room;
}

function tickRoom(room: Room) {
  step(room.world);
  const msg = JSON.stringify(snapshot(room.world));
  room.world.mapReset = false;
  for (const ws of room.clients.values()) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
}

function send(ws: WebSocket, msg: ServerMsg) {
  ws.send(JSON.stringify(msg));
}

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  let room: Room | null = null;
  const id = nextPlayerId++;

  ws.on("message", (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.t === "join" && !room) {
      const code = msg.room?.trim().toUpperCase();
      const target = code ? rooms.get(code) : createRoom();
      if (!target) return send(ws, { t: "error", message: `Комната ${code} не найдена` });
      if (target.clients.size >= MAX_PLAYERS) return send(ws, { t: "error", message: "Комната заполнена" });
      const name = String(msg.name ?? "").slice(0, 12) || `Игрок ${id}`;
      addTank(target.world, id, name);
      target.clients.set(id, ws);
      room = target;
      send(ws, { t: "welcome", id, room: room.code, tiles: room.world.tiles });
      console.log(`${name} вошёл в ${room.code} (${room.clients.size}/${MAX_PLAYERS})`);
    } else if (msg.t === "input" && room) {
      const dir = [0, 1, 2, 3].includes(msg.dir) ? msg.dir : -1;
      room.world.inputs.set(id, { dir, fire: !!msg.fire });
    } else if (msg.t === "restart" && room) {
      // пробел на экране поражения — новый матч сразу, без ожидания
      if (room.world.gameOver > 0) { room.world.gameOver = 0; resetRound(room.world); }
    } else if (msg.t === "spawnEnemy" && room) {
      // Shift: вызвать вражеский танк вне очереди (если не пауза и бой идёт)
      if (!room.world.paused && room.world.gameOver === 0) spawnEnemy(room.world);
    } else if (msg.t === "pause" && room) {
      // пауза общая для всей комнаты — ставить и снимать может любой игрок
      room.world.paused = !!msg.paused;
      room.world.pausedBy = room.world.tanks.get(id)?.name ?? "";
    }
  });

  ws.on("close", () => {
    if (!room) return;
    removeTank(room.world, id);
    room.clients.delete(id);
    if (room.clients.size === 0) {
      clearInterval(room.timer);
      rooms.delete(room.code);
      console.log(`Комната ${room.code} закрыта`);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  for (const addrs of Object.values(os.networkInterfaces()))
    for (const a of addrs ?? [])
      if (a.family === "IPv4" && !a.internal) console.log(`В локальной сети:  http://${a.address}:${PORT}`);
});
