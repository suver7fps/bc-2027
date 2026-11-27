import {
  MAP_PX, TILE, MAP_TILES, TANK, BULLET, TICK_RATE, Tile, Dir, DX, DY, BASE_TX, BASE_TY, BONUS_TYPES,
  type ServerMsg, type ClientMsg, type TankSnap, type BulletSnap, type StateMsg, type BonusType,
} from "../shared/game.ts";
import { Fx, type ShotStyle } from "./fx.ts";
import {
  SCALE, PX, Terrain, makeWavePattern, loadPhotoTextures, tankSprite, enemyLook, playerLook, BONUS_TINT,
  eagleSprite, bonusSprite, hexToRgb, type TankStyle, tankSprite3d, TANK3D_SIZE, TANK3D_CY, TANK_SPRITE_H, TANK_BODY_Y, TANK_SPRITE_W,
} from "./textures.ts";

const INTERP_DELAY = (1000 / TICK_RATE) * 2.5;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("canvas");
const ctx = canvas.getContext("2d")!;
canvas.width = canvas.height = PX;
// Холст подстраивается под реальный размер на экране (с учётом Retina):
// CW — его разрешение, VS — экранных пикселей на мировой пиксель.
let CW = PX, VS = SCALE;
// Предел разрешения: стартуем с 1920 и снижаем сами, если кадры не успевают.
let resCap = 1920;
let frameAvg = 16, lastFrame = 0, slowFrames = 0;
function trackPerformance(now: number) {
  if (lastFrame) frameAvg = frameAvg * 0.95 + Math.min(100, now - lastFrame) * 0.05;
  lastFrame = now;
  slowFrames = frameAvg > 21 ? slowFrames + 1 : 0;
  if (slowFrames > 90 && resCap > 900) { resCap = Math.round(resCap * 0.85); slowFrames = 0; frameAvg = 16; }
}
function fitCanvas() {
  const target = Math.round(Math.min(resCap, Math.max(800, canvas.clientWidth * (window.devicePixelRatio || 1))));
  if (canvas.clientWidth > 0 && Math.abs(target - CW) > 2) {
    CW = target; VS = CW / MAP_PX;
    canvas.width = canvas.height = CW;
  }
}

// Слои, которые меняются редко, держим готовыми в разрешении холста.
const groundLayer = document.createElement("canvas");
const foliageLayer = document.createElement("canvas");
const vignetteLayer = document.createElement("canvas");
let groundKey = "", foliageKey = "", vignetteKey = 0;
function refreshLayers() {
  const gk = `${CW}|${terrain.version}`;
  if (gk !== groundKey) {
    groundKey = gk;
    if (groundLayer.width !== CW) groundLayer.width = groundLayer.height = CW;
    const g = groundLayer.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(terrain.canvas, 0, 0, CW, CW);
    g.drawImage(terrain.decals, 0, 0, CW, CW);
  }
  const fk = `${CW}|${terrain.mapVersion}`;
  if (fk !== foliageKey) {
    foliageKey = fk;
    foliageLayer.width = foliageLayer.height = CW; // заодно очищает
    const g = foliageLayer.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(terrain.foliage, 0, 0, CW, CW);
  }
  if (vignetteKey !== CW) {
    vignetteKey = CW;
    vignetteLayer.width = vignetteLayer.height = CW;
    const g = vignetteLayer.getContext("2d")!;
    const v = g.createRadialGradient(CW / 2, CW / 2, CW * 0.3, CW / 2, CW / 2, CW * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.4)");
    g.fillStyle = v; g.fillRect(0, 0, CW, CW);
  }
}

// Абстрактная тень: мягкое пятно, нарисованное один раз.
const blobShadow = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,0.5)"); r.addColorStop(0.55, "rgba(0,0,0,0.38)"); r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return c;
})();

const texturesReady = loadPhotoTextures();
const terrain = new Terrain();
const ripple = makeWavePattern(1);
const ripple2 = makeWavePattern(2);
const waterFx = document.createElement("canvas");
waterFx.width = waterFx.height = PX;
const wctx = waterFx.getContext("2d")!;
const pat1 = wctx.createPattern(ripple, "repeat")!;
const pat2 = wctx.createPattern(ripple2, "repeat")!;
let hasWater = false;

let eagleAlive = eagleSprite(false);
let eagleDead = eagleSprite(true);
texturesReady.then(() => { eagleAlive = eagleSprite(false); eagleDead = eagleSprite(true); });

// ---------- Лобби ----------

const nameInput = $<HTMLInputElement>("name");
const codeInput = $<HTMLInputElement>("code");
const errorEl = $("error");

nameInput.value = safeGet("name") ?? "";
const urlRoom = new URLSearchParams(location.search).get("room");
if (urlRoom) codeInput.value = urlRoom.toUpperCase();

$("create").onclick = () => connect();
$("join").onclick = () => {
  const code = codeInput.value.trim();
  if (code.length !== 4) { errorEl.textContent = "Введите код из 4 символов"; return; }
  connect(code);
};
codeInput.onkeydown = (e) => { if (e.key === "Enter") $("join").click(); };

$("copy").onclick = async () => {
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try { await navigator.clipboard.writeText(link); $("copy").textContent = "Скопировано"; }
  catch { prompt("Ссылка на комнату:", link); }
  setTimeout(() => ($("copy").textContent = "Скопировать ссылку"), 1500);
};

function safeGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

// Легенда бонусов
const BONUS_NAMES: Record<BonusType, string> = {
  star: "Звезда — 1-я: быстрые снаряды, 2-я: пробивает камень",
  grenade: "Граната — уничтожить всех врагов",
  helmet: "Каска — неуязвимость 10 с",
  shovel: "Лопата — стальная стена у базы 20 с",
  clock: "Часы — заморозить врагов 10 с",
  tank: "Танк — дополнительная жизнь",
};
$("legend").innerHTML = BONUS_TYPES.map(
  (t) => `<div class="bonus"><img src="${bonusSprite(t).toDataURL()}" alt="" /><span>${BONUS_NAMES[t]}</span></div>`,
).join("");

// ---------- Сеть ----------

let ws: WebSocket | null = null;
let myId = 0;
let roomCode = "";
let last: StateMsg | null = null;

interface Snap { time: number; tanks: Map<number, TankSnap>; bullets: Map<number, BulletSnap>; msg: StateMsg }
const snaps: Snap[] = [];

async function connect(room?: string) {
  errorEl.textContent = "Загрузка текстур…";
  await texturesReady;
  errorEl.textContent = "";
  const name = nameInput.value.trim();
  safeSet("name", name);
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => sendMsg({ t: "join", name, room });
  ws.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMsg);
  ws.onclose = () => {
    if (myId) { errorEl.textContent = "Соединение потеряно"; showLobby(); }
    else if (!errorEl.textContent) errorEl.textContent = "Не удалось подключиться к серверу";
    myId = 0;
  };
}

function sendMsg(m: ClientMsg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function loadMap(tiles: number[]) {
  terrain.load(tiles);
  hasWater = tiles.includes(Tile.Water);
  fx.clear();
}

function onMessage(m: ServerMsg) {
  switch (m.t) {
    case "error":
      errorEl.textContent = m.message;
      ws?.close();
      break;
    case "welcome":
      myId = m.id;
      roomCode = m.room;
      snaps.length = 0;
      $("lobby").classList.add("hidden");
      $("game").classList.remove("hidden");
      $("roomCode").textContent = roomCode;
      history.replaceState(null, "", `?room=${roomCode}`);
      loadMap(m.tiles);
      break;
    case "state": {
      const snap: Snap = {
        time: performance.now(),
        tanks: new Map(m.tanks.map((t) => [t.id, t])),
        bullets: new Map(m.bullets.map((b) => [b.id, b])),
        msg: m,
      };
      if (m.map) { loadMap(m.map); snaps.length = 0; }
      else {
        const prev = snaps[snaps.length - 1];
        if (prev) detectEvents(prev, snap);
        for (const [i, t] of m.tiles) terrain.update(i, t);
      }
      snaps.push(snap);
      while (snaps.length > 30) snaps.shift();
      last = m;
      renderHud(m);
      break;
    }
  }
}

function showLobby() {
  $("lobby").classList.remove("hidden");
  $("game").classList.add("hidden");
}

// ---------- Ввод ----------

const KEY_DIR: Record<string, Dir> = {
  KeyW: Dir.Up, ArrowUp: Dir.Up, KeyD: Dir.Right, ArrowRight: Dir.Right,
  KeyS: Dir.Down, ArrowDown: Dir.Down, KeyA: Dir.Left, ArrowLeft: Dir.Left,
};
const FIRE_KEYS = new Set(["Space", "KeyJ"]);
const heldDirs: Dir[] = [];
let firing = false;
let lastSent = "";

function pushInput() {
  const dir = heldDirs.length ? heldDirs[heldDirs.length - 1] : -1;
  const key = `${dir}|${firing}`;
  if (key === lastSent) return;
  lastSent = key;
  sendMsg({ t: "input", dir, fire: firing });
}

function togglePause() {
  if (last) sendMsg({ t: "pause", paused: !last.paused });
}
$("pause").onclick = (e) => { togglePause(); (e.currentTarget as HTMLElement).blur(); };

addEventListener("keydown", (e) => {
  if (!myId || e.target instanceof HTMLInputElement) return;
  if ((e.code === "KeyP" || e.code === "Escape") && !e.repeat) { e.preventDefault(); togglePause(); return; }
  if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat) { e.preventDefault(); sendMsg({ t: "spawnEnemy" }); return; }
  // на экране поражения пробел сразу запускает новый матч
  if (e.code === "Space" && last && last.gameOver > 0) { e.preventDefault(); if (!e.repeat) sendMsg({ t: "restart" }); return; }
  const d = KEY_DIR[e.code];
  if (d !== undefined) { e.preventDefault(); if (!heldDirs.includes(d)) heldDirs.push(d); }
  else if (FIRE_KEYS.has(e.code)) { e.preventDefault(); firing = true; }
  else return;
  pushInput();
});
addEventListener("keyup", (e) => {
  const d = KEY_DIR[e.code];
  if (d !== undefined) { const i = heldDirs.indexOf(d); if (i >= 0) heldDirs.splice(i, 1); }
  else if (FIRE_KEYS.has(e.code)) firing = false;
  else return;
  pushInput();
});
addEventListener("blur", () => { heldDirs.length = 0; firing = false; pushInput(); });

// ---------- Эффекты ----------

const params = new URLSearchParams(location.search);
const SHOT_STYLE = (params.get("shots") as ShotStyle | null) ?? "shell";
const TANK_STYLE = (params.get("tanks") as TankStyle | null) ?? "prerender";
const fx = new Fx(ctx, SHOT_STYLE, (x, y, r) => terrain.scorch(x * SCALE, y * SCALE, r * SCALE));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Цвет снаряда/вспышки владельца: у игроков — цвет экипажа, у врагов — красный. */
function ownerRgb(owner: number, snap: Snap): string {
  const t = snap.tanks.get(owner);
  if (!t || t.kind === "enemy") return "255,70,60";
  return hexToRgb(t.color).join(",");
}

const tileAtWorld = (x: number, y: number) => {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  return tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES ? -1 : terrain.tiles[ty * MAP_TILES + tx];
};

function detectEvents(prev: Snap, next: Snap) {
  const at = performance.now() + INTERP_DELAY;
  for (const [id, p] of prev.tanks) {
    const t = next.tanks.get(id);
    if (p.alive && !p.spawning && (!t || !t.alive)) fx.explosion(p.x + TANK / 2, p.y + TANK / 2, at, 1, p.kind === "enemy" ? "255,90,60" : hexToRgb(p.color).join(","));
    else if (t && t.kind === "enemy" && t.hp < p.hp) fx.impact(t.x + TANK / 2, t.y + TANK / 2, at, Tile.Steel);
  }
  for (const [id, b] of prev.bullets)
    if (!next.bullets.has(id)) {
      const ix = b.x + BULLET / 2 + DX[b.dir] * 3, iy = b.y + BULLET / 2 + DY[b.dir] * 3;
      fx.impact(ix, iy, at, tileAtWorld(ix + DX[b.dir] * 2, iy + DY[b.dir] * 2), ownerRgb(b.owner, prev));
    }
  for (const [id, b] of next.bullets)
    if (!prev.bullets.has(id)) fx.muzzle(b.x + BULLET / 2 - DX[b.dir] * 2, b.y + BULLET / 2 - DY[b.dir] * 2, b.dir, at, ownerRgb(b.owner, next));
  if (prev.msg.baseAlive && !next.msg.baseAlive)
    fx.explosion((BASE_TX + 1) * TILE, (BASE_TY + 1) * TILE, at, 2);
  const pb = prev.msg.bonus, nb = next.msg.bonus;
  if (pb && (!nb || nb.x !== pb.x || nb.y !== pb.y)) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      fx.add({ kind: "glint", x: pb.x + 8, y: pb.y + 8, vx: Math.cos(a) * 0.03, vy: Math.sin(a) * 0.03, drag: 0.004, size: 1.5, start: at, life: 500 });
    }
  }
}

// ---------- Интерполяция ----------

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function interpolated(): { tanks: TankSnap[]; bullets: BulletSnap[] } {
  if (!snaps.length) return { tanks: [], bullets: [] };
  const rt = performance.now() - INTERP_DELAY;
  let i = snaps.findIndex((s) => s.time > rt);
  if (i === -1) i = snaps.length - 1;
  if (i === 0) return { tanks: [...snaps[0].tanks.values()], bullets: [...snaps[0].bullets.values()] };
  const a = snaps[i - 1], b = snaps[i];
  const k = Math.min(1, Math.max(0, (rt - a.time) / (b.time - a.time)));
  const tanks = [...b.tanks.values()].map((t) => {
    const p = a.tanks.get(t.id);
    if (!p || !p.alive || !t.alive) return t;
    return { ...t, x: lerp(p.x, t.x, k), y: lerp(p.y, t.y, k) };
  });
  const bullets = [...b.bullets.values()].map((bl) => {
    const p = a.bullets.get(bl.id);
    return p ? { ...bl, x: lerp(p.x, bl.x, k), y: lerp(p.y, bl.y, k) } : bl;
  });
  return { tanks, bullets };
}

// ---------- Объекты ----------

function drawTank(t: TankSnap, now: number, frozen: boolean) {
  const cx = t.x + TANK / 2, cy = t.y + TANK / 2;
  if (t.spawning) { drawSpawn(cx, cy, now); return; }
  const look = t.kind === "player" ? playerLook(t.color, t.level, TANK_STYLE) : enemyLook(t.etype, t.hp, TANK_STYLE);
  if (t.bonus && Math.floor(now / 180) % 2) look.color = BONUS_TINT;
  const frame = Math.floor((t.x + t.y) / 1.5) % 3;
  if (look.style === "prerender") {
    // у пререндера свой спрайт на каждое направление — картинку не поворачиваем
    const spr = tankSprite3d(look, t.dir, frame);
    ctx.drawImage(blobShadow, cx - 11, cy - 9, 24, 21);
    ctx.drawImage(spr, cx - TANK3D_SIZE / 2, cy - TANK3D_CY, TANK3D_SIZE, TANK3D_SIZE);
  } else {
    const spr = tankSprite(look, frame);
    ctx.drawImage(blobShadow, cx - 11, cy - 9, 24, 21);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((t.dir * Math.PI) / 2);
    const s = 1 / SCALE;
    ctx.drawImage(spr, -TANK_SPRITE_W * s / 2, -8 - TANK_BODY_Y * s, TANK_SPRITE_W * s, TANK_SPRITE_H * s);
    ctx.restore();
  }

  if (frozen && t.kind === "enemy") {
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = "rgba(140,200,255,0.35)";
    ctx.fillRect(t.x + 1, t.y + 1, TANK - 2, TANK - 2);
    ctx.globalCompositeOperation = "source-over";
  }
  if (t.shield) drawShield(cx, cy, now);
}

function drawShield(cx: number, cy: number, now: number) {
  ctx.globalCompositeOperation = "lighter";
  const flick = 0.75 + 0.25 * Math.sin(now / 45) * Math.sin(now / 113);
  const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, 13);
  g.addColorStop(0, "rgba(80,170,255,0)");
  g.addColorStop(0.75, `rgba(90,180,255,${0.18 * flick})`);
  g.addColorStop(0.95, `rgba(190,230,255,${0.65 * flick})`);
  g.addColorStop(1, "rgba(190,230,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = "source-over";
}

function drawSpawn(cx: number, cy: number, now: number) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(cx, cy);
  const pulse = 0.6 + 0.4 * Math.sin(now / 60);
  ctx.rotate(now / 300);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    const len = (i % 2 ? 7 : 11) * pulse;
    const g = ctx.createLinearGradient(0, -len, 0, len);
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(220,240,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -len); ctx.lineTo(1.2, 0); ctx.lineTo(0, len); ctx.lineTo(-1.2, 0); ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 6 * pulse);
  g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(1, "rgba(120,180,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 6 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBonus(b: NonNullable<StateMsg["bonus"]>, now: number) {
  if (b.blink && Math.floor(now / 150) % 2) return;
  const bob = Math.sin(now / 250) * 0.6;
  ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(b.x + 8, b.y + 8, 2, b.x + 8, b.y + 8, 14);
  g.addColorStop(0, `rgba(255,230,140,${0.35 + 0.15 * Math.sin(now / 120)})`);
  g.addColorStop(1, "rgba(255,200,80,0)");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(b.x + 8, b.y + 8, 14, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(bonusSprite(b.type), b.x, b.y + bob, 16, 16);
}

function drawLabel(t: TankSnap) {
  if (t.kind !== "player") return;
  const cx = t.x + TANK / 2;
  if (tileAtWorld(cx, t.y + 8) === Tile.Trees && t.id !== myId) return;
  ctx.font = "600 3.6px 'Russo One', sans-serif";
  ctx.textAlign = "center";
  const label = t.id === myId ? `▼ ${t.name}` : t.name;
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillText(label, cx + 0.3, t.y - 2.7);
  ctx.fillStyle = t.color;
  ctx.fillText(label, cx, t.y - 3);
}

// ---------- Кадр ----------

let lastBaseSmoke = 0;

function render() {
  requestAnimationFrame(render);
  if (!myId || !last) return;
  const now = performance.now();
  fx.runPending(now);

  const { tanks, bullets } = interpolated();
  const frozen = last.freeze > 0;
  trackPerformance(now);
  fitCanvas();
  refreshLayers();
  const tk = CW / PX; // масштаб слоёв в разрешении PX

  ctx.imageSmoothingEnabled = true;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(groundLayer, 0, 0);
  ctx.setTransform(tk, 0, 0, tk, 0, 0);

  const R = terrain.waterRect;
  if (hasWater && R) {
    // анимация воды считается только в прямоугольнике, где есть вода
    const t = now / 1000;
    wctx.globalCompositeOperation = "source-over";
    wctx.globalAlpha = 1;
    wctx.clearRect(R.x, R.y, R.w, R.h);
    // гребешки волн: два слоя плывут в разные стороны и по очереди мерцают
    pat1.setTransform(new DOMMatrix().translate((t * 7) % 256, (t * 3) % 256));
    pat2.setTransform(new DOMMatrix().scale(1.35).translate((-t * 5) % 256, (t * 4) % 256));
    wctx.globalAlpha = 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(t * 1.1));
    wctx.fillStyle = pat1; wctx.fillRect(R.x, R.y, R.w, R.h);
    wctx.globalAlpha = 0.25 + 0.3 * (0.5 - 0.5 * Math.sin(t * 1.1));
    wctx.fillStyle = pat2; wctx.fillRect(R.x, R.y, R.w, R.h);
    // прибой: кадры с плавным переходом (они в половинном разрешении)
    const fr = terrain.foamFrames;
    if (fr.length) {
      const ph = ((t * 0.32) % 1) * fr.length, i0 = Math.floor(ph), k = ph - i0;
      wctx.imageSmoothingEnabled = true;
      wctx.globalAlpha = 1 - k; wctx.drawImage(fr[i0], R.x / 2, R.y / 2, R.w / 2, R.h / 2, R.x, R.y, R.w, R.h);
      wctx.globalAlpha = k; wctx.drawImage(fr[(i0 + 1) % fr.length], R.x / 2, R.y / 2, R.w / 2, R.h / 2, R.x, R.y, R.w, R.h);
    }
    wctx.globalAlpha = 1;
    wctx.globalCompositeOperation = "destination-in";
    wctx.drawImage(terrain.waterMask, R.x, R.y, R.w, R.h, R.x, R.y, R.w, R.h);
    ctx.drawImage(waterFx, R.x, R.y, R.w, R.h, R.x, R.y, R.w, R.h);
  }

  ctx.setTransform(VS, 0, 0, VS, 0, 0);

  // база
  ctx.drawImage(last.baseAlive ? eagleAlive : eagleDead, BASE_TX * TILE, BASE_TY * TILE, 16, 16);
  if (!last.baseAlive && now - lastBaseSmoke > 120) {
    lastBaseSmoke = now;
    fx.add({ kind: "smoke", x: (BASE_TX + 1) * TILE + rnd(-4, 4), y: (BASE_TY + 1) * TILE + rnd(-3, 3), vx: rnd(-0.002, 0.004), vy: rnd(-0.014, -0.007), size: rnd(4, 6), grow: 0.012, start: now, life: 2200, alpha: 0.7 });
    if (Math.random() < 0.5) fx.add({ kind: "fire", x: (BASE_TX + 1) * TILE + rnd(-4, 4), y: (BASE_TY + 1) * TILE + rnd(-2, 4), vy: -0.008, size: rnd(2.5, 4), grow: 0.004, start: now, life: 500 });
  }

  if (last.bonus) drawBonus(last.bonus, now);
  fx.draw(now, ["debris"]);
  for (const t of tanks) if (t.alive) drawTank(t, now, frozen);
  const snapNow = snaps[snaps.length - 1];
  for (const b of bullets) fx.bullet(b, now, ownerRgb(b.owner, snapNow));

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(foliageLayer, 0, 0);
  ctx.setTransform(VS, 0, 0, VS, 0, 0);

  fx.draw(now, ["smoke", "dust"]);
  fx.draw(now, ["fire", "flash", "ring", "spark", "glint", "muzzle", "glow", "arc"]);
  for (const t of tanks) if (t.alive && !t.spawning) drawLabel(t);

  // лёгкая виньетка (дальше рисуем в координатах PX)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(vignetteLayer, 0, 0);
  ctx.setTransform(tk, 0, 0, tk, 0, 0);

  if (last.gameOver > 0) drawGameOver(last);
  else if (last.paused) banner("ПАУЗА", "#ffb627", 80, `Поставил: ${last.pausedBy || "игрок"}   ·   P или Esc — продолжить`);
  const me = tanks.find((t) => t.id === myId);
  if (me && !me.alive && me.lives <= 0 && last.gameOver === 0) banner("ВЫ ВЫБЫЛИ — ДЕРЖИТЕСЬ, СОЮЗНИКИ!", "#ff8a5c", 28);
}
requestAnimationFrame(render);

function banner(text: string, color: string, size: number, sub?: string) {
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, PX / 2 - 70, PX, sub ? 140 : 100);
  ctx.textAlign = "center";
  ctx.font = `${size}px 'Russo One', sans-serif`;
  ctx.fillStyle = "rgba(0,0,0,0.8)";
  ctx.fillText(text, PX / 2 + 3, PX / 2 - 5 + 3);
  ctx.fillStyle = color;
  ctx.fillText(text, PX / 2, PX / 2 - 5);
  if (sub) {
    ctx.font = "26px 'Share Tech Mono', monospace";
    ctx.fillStyle = "#d9dde2";
    ctx.fillText(sub, PX / 2, PX / 2 + 45);
  }
}

function drawGameOver(m: StateMsg) {
  const title = m.reason === "base" ? "БАЗА УНИЧТОЖЕНА" : "ВСЕ ТАНКИ ПОТЕРЯНЫ";
  banner(title, "#ff4a33", 72, `Уничтожено врагов: ${m.kills}   ·   новый бой через ${m.gameOver} с   ·   Пробел — сразу`);
}

// ---------- Панель ----------

let lastHud = "";
function renderHud(m: StateMsg) {
  const players = m.tanks.filter((t) => t.kind === "player").sort((a, b) => b.score - a.score);
  const rows = players.map((t) => {
    const name = t.name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const me = t.id === myId ? " ◄" : "";
    const stars = "★".repeat(t.level) + "☆".repeat(3 - t.level);
    const cls = t.alive ? "score" : "score dead";
    return `<div class="${cls}"><span class="chip" style="background:${t.color}"></span>` +
      `<span class="pname">${name}${me}<small><span class="lv">${stars}</span> ♥${Math.max(0, t.lives)}</small></span>` +
      `<b>${String(t.score).padStart(5, "0")}</b></div>`;
  }).join("");
  const effectsTxt = [
    m.freeze ? `<div class="fx">❄ Враги заморожены: ${m.freeze} с</div>` : "",
    m.shovel ? `<div class="fx">⛨ Стальная стена: ${m.shovel} с</div>` : "",
  ].join("");
  const status =
    `<div class="stat"><span>Раунд</span><b>${m.round}</b></div>` +
    `<div class="stat"><span>Следующий враг</span><b>${m.gameOver ? "—" : m.nextEnemy + " с"}</b></div>` +
    `<div class="stat"><span>Врагов на поле</span><b>${m.enemies}</b></div>` +
    `<div class="stat"><span>Уничтожено</span><b>${m.kills}</b></div>` + effectsTxt;
  const pauseLabel = m.paused ? "▶ Продолжить (P)" : "⏸ Пауза (P)";
  if ($("pause").textContent !== pauseLabel) $("pause").textContent = pauseLabel;
  const html = rows + "|" + status;
  if (html !== lastHud) {
    $("scores").innerHTML = rows;
    $("status").innerHTML = status;
    lastHud = html;
  }
}
