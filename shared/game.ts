// Общая игровая логика: используется сервером (симуляция) и клиентом (константы, типы).
// Режим: кооператив — игроки защищают базу от вражеских танков.
import { generateBlocks, BLOCKS } from "./mapgen.ts";

export const TICK_RATE = 30;
export const TILE = 8; // клетка в «мировых» пикселях
export const MAP_TILES = BLOCKS * 2; // 40×40 клеток — в 1,5 раза больше исходных 26
export const MAP_PX = TILE * MAP_TILES; // 320
export const TANK = 16;
export const BULLET = 4;
export const SPEED_SCALE = 0.8; // общий множитель скорости танков (1 — исходная скорость)
export const PLAYER_SPEED = 2;
export const RESPAWN_TICKS = TICK_RATE * 2;
export const SPAWN_SHIELD = TICK_RATE * 3;
export const ENEMY_INTERVAL = TICK_RATE * 15; // новый враг каждые 15 секунд
export const OPENING_WAVE = 0; // сколько врагов добавить сразу за первым в начале боя
export const FIRST_ENEMY_DELAY = TICK_RATE * 2;
export const ENEMY_SPAWN_TICKS = TICK_RATE; // «вспышка» появления
export const BONUS_EVERY = 2; // каждый второй враг несёт бонус
export const MAX_ENEMIES = Infinity; // без ограничения: новые появляются, пока есть свободная точка появления
export const MAX_PLAYERS = 4;
export const START_LIVES = 3;
export const BONUS_TTL = TICK_RATE * 20;
export const GAMEOVER_TICKS = TICK_RATE * 6;
const FIRE_COOLDOWN = 8;

export enum Tile {
  Empty = 0,
  Brick = 1,
  Steel = 2,
  Water = 3,
  Trees = 4,
  Base = 5,
  BaseDead = 6,
  Stone = 7, // камень: непроезжаемый, разрушает только прокачанный танк (сталь — ничто)
}

export enum Dir { Up = 0, Right = 1, Down = 2, Left = 3 }
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

export const COLORS = ["#e3b822", "#3aa63a", "#2f6fdc", "#d62a2a"];

export type EnemyType = "basic" | "fast" | "power" | "armor";
export const ENEMY_STATS: Record<EnemyType, { speed: number; bullet: number; hp: number; points: number }> = {
  basic: { speed: 1.1, bullet: 5, hp: 1, points: 100 },
  fast: { speed: 2.6, bullet: 6, hp: 1, points: 200 },
  power: { speed: 1.5, bullet: 9, hp: 1, points: 300 },
  armor: { speed: 1.3, bullet: 6, hp: 4, points: 400 },
};

export type BonusType = "star" | "grenade" | "helmet" | "shovel" | "clock" | "tank";
export const BONUS_TYPES: BonusType[] = ["star", "grenade", "helmet", "shovel", "clock", "tank"];

// База (орёл) — 2×2 клетки внизу по центру, вокруг кирпичная стена.
export const BASE_TX = MAP_TILES / 2 - 1;
export const BASE_TY = MAP_TILES - 2;
const BASE_WALL: number[] = [];
for (let x = BASE_TX - 1; x <= BASE_TX + 2; x++) BASE_WALL.push((BASE_TY - 1) * MAP_TILES + x);
for (let y = BASE_TY; y < MAP_TILES; y++) BASE_WALL.push(y * MAP_TILES + BASE_TX - 1, y * MAP_TILES + BASE_TX + 2);

export const PLAYER_SPAWNS = [14, 24, 8, 30].map((tx) => ({ x: tx * TILE, y: (MAP_TILES - 2) * TILE }));
export const ENEMY_SPAWNS = [0, MAP_TILES / 2 - 1, MAP_TILES - 2].map((tx) => ({ x: tx * TILE, y: 0 }));

export function createMap(seed: number): number[] {
  const blocks = generateBlocks(seed);
  const tiles = new Array<number>(MAP_TILES * MAP_TILES).fill(Tile.Empty);
  for (let by = 0; by < BLOCKS; by++)
    for (let bx = 0; bx < BLOCKS; bx++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) tiles[(by * 2 + dy) * MAP_TILES + bx * 2 + dx] = blocks[by * BLOCKS + bx];
  for (const i of BASE_WALL) tiles[i] = Tile.Brick;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) tiles[(BASE_TY + dy) * MAP_TILES + BASE_TX + dx] = Tile.Base;
  return tiles;
}

// ---------- Состояние ----------

export interface Tank {
  id: number;
  kind: "player" | "enemy";
  name: string;
  color: string;
  x: number; y: number; dir: Dir;
  alive: boolean;
  respawnIn: number;
  shield: number;
  cooldown: number;
  moveAcc: number;
  // игрок
  slot: number; lives: number; level: number; score: number;
  // враг
  etype: EnemyType; hp: number; bonus: boolean; aiTimer: number; blocked: boolean; spawning: number;
}

export interface Bullet { id: number; owner: number; enemy: boolean; x: number; y: number; dir: Dir; speed: number; power: boolean }
export interface Bonus { type: BonusType; x: number; y: number; ttl: number }
export interface Input { dir: Dir | -1; fire: boolean }

export interface World {
  tick: number;
  tiles: number[];
  tanks: Map<number, Tank>;
  bullets: Bullet[];
  inputs: Map<number, Input>;
  changedTiles: [number, number][];
  mapReset: boolean;
  nextBulletId: number;
  nextEnemyId: number;
  enemyTimer: number;
  enemiesSpawned: number;
  kills: number;
  round: number;
  bonus: Bonus | null;
  freeze: number;
  shovel: number;
  baseAlive: boolean;
  gameOver: number;
  gameOverReason: "" | "base" | "lives";
  paused: boolean;
  pausedBy: string;
  openingWave: number;
}

export function createWorld(seed = Math.floor(Math.random() * 1e9)): World {
  return {
    tick: 0, tiles: createMap(seed), tanks: new Map(), bullets: [], inputs: new Map(),
    changedTiles: [], mapReset: false, nextBulletId: 1, nextEnemyId: 1_000_000,
    enemyTimer: FIRST_ENEMY_DELAY, enemiesSpawned: 0, kills: 0, round: 1,
    bonus: null, freeze: 0, shovel: 0, baseAlive: true, gameOver: 0, gameOverReason: "", paused: false, pausedBy: "", openingWave: OPENING_WAVE,
  };
}

function newTank(id: number, kind: Tank["kind"]): Tank {
  return {
    id, kind, name: "", color: "#888", x: 0, y: 0, dir: Dir.Up, alive: false, respawnIn: 0,
    shield: 0, cooldown: 0, moveAcc: 0, slot: -1, lives: 0, level: 0, score: 0,
    etype: "basic", hp: 1, bonus: false, aiTimer: 0, blocked: false, spawning: 0,
  };
}

// ---------- Коллизии ----------

function overlaps(ax: number, ay: number, as: number, bx: number, by: number, bs: number) {
  return ax < bx + bs && ax + as > bx && ay < by + bs && ay + as > by;
}

function tilesUnder(x: number, y: number, size: number): number[] {
  const out: number[] = [];
  const x0 = Math.floor(x / TILE), x1 = Math.floor((x + size - 1) / TILE);
  const y0 = Math.floor(y / TILE), y1 = Math.floor((y + size - 1) / TILE);
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++)
      if (tx >= 0 && ty >= 0 && tx < MAP_TILES && ty < MAP_TILES) out.push(ty * MAP_TILES + tx);
  return out;
}

const blocksTank = (t: number) => t === Tile.Brick || t === Tile.Steel || t === Tile.Stone || t === Tile.Water || t === Tile.Base || t === Tile.BaseDead;

function tankFits(w: World, self: Tank, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x + TANK > MAP_PX || y + TANK > MAP_PX) return false;
  for (const i of tilesUnder(x, y, TANK)) if (blocksTank(w.tiles[i])) return false;
  for (const o of w.tanks.values())
    if (o !== self && o.alive && overlaps(x, y, TANK, o.x, o.y, TANK)) return false;
  return true;
}

function setTile(w: World, i: number, t: Tile) {
  if (w.tiles[i] === t) return;
  w.tiles[i] = t;
  w.changedTiles.push([i, t]);
}

function setBaseWall(w: World, t: Tile) {
  for (const i of BASE_WALL) {
    const tx = i % MAP_TILES, ty = (i / MAP_TILES) | 0;
    const occupied = [...w.tanks.values()].some((k) => k.alive && overlaps(tx * TILE, ty * TILE, TILE, k.x, k.y, TANK));
    if (!occupied) setTile(w, i, t);
  }
}

// ---------- Игроки ----------

export function addTank(w: World, id: number, name: string): Tank | null {
  const used = new Set([...w.tanks.values()].filter((t) => t.kind === "player").map((t) => t.slot));
  const slot = [0, 1, 2, 3].find((s) => !used.has(s));
  if (slot === undefined) return null;
  const tank = newTank(id, "player");
  Object.assign(tank, { name, slot, color: COLORS[slot], lives: START_LIVES, respawnIn: 1 });
  w.tanks.set(id, tank);
  w.inputs.set(id, { dir: -1, fire: false });
  return tank;
}

export function removeTank(w: World, id: number) {
  w.tanks.delete(id);
  w.inputs.delete(id);
  w.bullets = w.bullets.filter((b) => b.owner !== id);
}

function trySpawnPlayer(w: World, tank: Tank) {
  for (const s of [tank.slot, 0, 1, 2, 3]) {
    const sp = PLAYER_SPAWNS[s];
    if (tankFits(w, tank, sp.x, sp.y)) {
      Object.assign(tank, { x: sp.x, y: sp.y, dir: Dir.Up, alive: true, shield: SPAWN_SHIELD, cooldown: 0, moveAcc: 0 });
      return;
    }
  }
  tank.respawnIn = 5; // все точки заняты — попробуем чуть позже
}

function killPlayer(w: World, t: Tank) {
  t.alive = false;
  t.level = 0;
  t.lives--;
  t.respawnIn = t.lives > 0 ? RESPAWN_TICKS : -1;
  w.bullets = w.bullets.filter((b) => b.owner !== t.id);
}

// ---------- Враги ----------

function pickEnemyType(n: number): EnemyType {
  const weights: [EnemyType, number][] = [
    ["basic", Math.max(15, 50 - n * 2)],
    ["fast", 20],
    ["power", 12 + n],
    ["armor", 4 + n * 1.5],
  ];
  let r = Math.random() * weights.reduce((s, [, v]) => s + v, 0);
  for (const [t, v] of weights) if ((r -= v) < 0) return t;
  return "basic";
}

export function spawnEnemy(w: World): boolean {
  const alive = [...w.tanks.values()].filter((t) => t.kind === "enemy").length;
  if (alive >= MAX_ENEMIES) return false;
  const e = newTank(w.nextEnemyId++, "enemy");
  for (let k = 0; k < ENEMY_SPAWNS.length; k++) {
    const sp = ENEMY_SPAWNS[(w.enemiesSpawned + k) % ENEMY_SPAWNS.length];
    if (!tankFits(w, e, sp.x, sp.y)) continue;
    const etype = pickEnemyType(w.enemiesSpawned);
    Object.assign(e, {
      x: sp.x, y: sp.y, dir: Dir.Down, alive: true, etype, hp: ENEMY_STATS[etype].hp,
      bonus: w.enemiesSpawned % BONUS_EVERY === BONUS_EVERY - 1, // каждый BONUS_EVERY-й — с бонусом
      spawning: ENEMY_SPAWN_TICKS, aiTimer: 0,
    });
    w.tanks.set(e.id, e);
    w.enemiesSpawned++;
    return true;
  }
  return false;
}

function chooseEnemyDir(w: World, e: Tank): Dir {
  const r = Math.random();
  const toward = (tx: number, ty: number): Dir => {
    const dx = tx - e.x, dy = ty - e.y;
    if (Math.abs(dx) > TILE && Math.random() < 0.5) return dx > 0 ? Dir.Right : Dir.Left;
    return dy > 0 ? Dir.Down : Dir.Up;
  };
  if (r < 0.45) return toward(BASE_TX * TILE, BASE_TY * TILE);
  if (r < 0.65) {
    const players = [...w.tanks.values()].filter((t) => t.kind === "player" && t.alive);
    if (players.length) {
      const p = players.reduce((a, b) => (Math.hypot(a.x - e.x, a.y - e.y) < Math.hypot(b.x - e.x, b.y - e.y) ? a : b));
      return toward(p.x, p.y);
    }
  }
  return Math.floor(Math.random() * 4) as Dir;
}

function stepEnemy(w: World, e: Tank) {
  if (e.spawning > 0) { e.spawning--; return; }
  if (e.cooldown > 0) e.cooldown--;
  if (w.freeze > 0) return;
  if (--e.aiTimer <= 0 || (e.blocked && Math.random() < 0.15)) {
    e.dir = chooseEnemyDir(w, e);
    e.aiTimer = 20 + Math.floor(Math.random() * 90);
  }
  e.blocked = !moveTank(w, e, e.dir, ENEMY_STATS[e.etype].speed * SPEED_SCALE);
  if (Math.random() < (e.blocked ? 0.09 : 0.035)) fire(w, e);
}

// ---------- Бонусы ----------

function dropBonus(w: World) {
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(Math.random() * (MAP_TILES - 1)) * TILE;
    const y = Math.floor(Math.random() * (MAP_TILES - 4)) * TILE;
    const under = tilesUnder(x, y, TANK).map((k) => w.tiles[k]);
    if (under.some((t) => t === Tile.Water || t === Tile.Steel || t === Tile.Stone || t === Tile.Base)) continue;
    w.bonus = { type: BONUS_TYPES[Math.floor(Math.random() * BONUS_TYPES.length)], x, y, ttl: BONUS_TTL };
    return;
  }
}

function applyBonus(w: World, p: Tank, b: Bonus) {
  p.score += 500;
  switch (b.type) {
    // звезда: 1-я — быстрые снаряды и длинный ствол, 2-я — пробивает камень, танк массивнее
    case "star": p.level = p.level < 1 ? 1 : 3; break;
    case "helmet": p.shield = TICK_RATE * 10; break;
    case "tank": p.lives++; break;
    case "clock": w.freeze = TICK_RATE * 10; break;
    case "shovel": setBaseWall(w, Tile.Steel); w.shovel = TICK_RATE * 20; break;
    case "grenade":
      for (const t of [...w.tanks.values()]) if (t.kind === "enemy") { w.tanks.delete(t.id); w.kills++; }
      w.bullets = w.bullets.filter((bl) => !bl.enemy);
      break;
  }
}

// ---------- Шаг симуляции ----------

export function step(w: World) {
  w.tick++;
  w.changedTiles = [];
  // mapReset сбрасывает сервер после рассылки — карта могла смениться и вне такта (рестарт по пробелу)

  if (w.paused) return; // пауза: мир стоит, снапшоты продолжают рассылаться

  if (w.gameOver > 0) {
    if (--w.gameOver === 0) resetRound(w);
    return;
  }

  if (w.freeze > 0) w.freeze--;
  if (w.shovel > 0 && --w.shovel === 0) setBaseWall(w, Tile.Brick);
  if (w.bonus && --w.bonus.ttl <= 0) w.bonus = null;

  if (--w.enemyTimer <= 0) {
    const ok = spawnEnemy(w);
    if (ok && w.openingWave > 0) { w.openingWave--; w.enemyTimer = TICK_RATE / 2; }
    else w.enemyTimer = ok ? ENEMY_INTERVAL : TICK_RATE / 2;
  }

  for (const tank of [...w.tanks.values()]) {
    if (!w.tanks.has(tank.id)) continue; // уничтожен гранатой в этом же тике
    if (tank.kind === "enemy") { stepEnemy(w, tank); continue; }
    if (!tank.alive) {
      if (tank.respawnIn > 0 && --tank.respawnIn === 0) trySpawnPlayer(w, tank);
      continue;
    }
    if (tank.shield > 0) tank.shield--;
    if (tank.cooldown > 0) tank.cooldown--;
    const input = w.inputs.get(tank.id)!;
    if (input.dir !== -1) moveTank(w, tank, input.dir, PLAYER_SPEED * SPEED_SCALE);
    if (input.fire) fire(w, tank);
    if (w.bonus && overlaps(tank.x, tank.y, TANK, w.bonus.x, w.bonus.y, TANK)) {
      applyBonus(w, tank, w.bonus);
      w.bonus = null;
    }
  }

  stepBullets(w);

  const players = [...w.tanks.values()].filter((t) => t.kind === "player");
  if (players.length && players.every((p) => !p.alive && p.lives <= 0)) {
    w.gameOver = GAMEOVER_TICKS;
    w.gameOverReason = "lives";
  }
}

export function resetRound(w: World) {
  w.tiles = createMap(Math.floor(Math.random() * 1e9));
  w.mapReset = true;
  w.bullets = [];
  for (const t of [...w.tanks.values()]) {
    if (t.kind === "enemy") { w.tanks.delete(t.id); continue; }
    Object.assign(t, { alive: false, respawnIn: 1, lives: START_LIVES, level: 0, score: 0 });
  }
  Object.assign(w, {
    bonus: null, freeze: 0, shovel: 0, baseAlive: true, gameOverReason: "",
    enemyTimer: FIRST_ENEMY_DELAY, enemiesSpawned: 0, kills: 0, round: w.round + 1, openingWave: OPENING_WAVE,
  });
}

/** Двигает танк; возвращает false, если упёрся. */
function moveTank(w: World, tank: Tank, dir: Dir, speed: number): boolean {
  if (dir !== tank.dir) {
    // При повороте на 90° выравниваем по сетке — так легко заезжать в проходы.
    if ((dir + tank.dir) % 2 === 1) {
      const sx = dir % 2 === 0 ? Math.round(tank.x / TILE) * TILE : tank.x;
      const sy = dir % 2 === 1 ? Math.round(tank.y / TILE) * TILE : tank.y;
      if (tankFits(w, tank, sx, sy)) { tank.x = sx; tank.y = sy; }
    }
    tank.dir = dir;
    tank.moveAcc = 0;
  }
  tank.moveAcc += speed;
  const n = Math.floor(tank.moveAcc);
  tank.moveAcc -= n;
  for (let i = 0; i < n; i++) {
    const nx = tank.x + DX[dir], ny = tank.y + DY[dir];
    if (!tankFits(w, tank, nx, ny)) { tank.moveAcc = 0; return false; }
    tank.x = nx; tank.y = ny;
  }
  return true;
}

function fire(w: World, tank: Tank) {
  if (tank.cooldown > 0) return;
  const isPlayer = tank.kind === "player";
  const maxBullets = isPlayer && tank.level >= 2 ? 2 : 1;
  if (w.bullets.filter((b) => b.owner === tank.id).length >= maxBullets) return;
  const speed = isPlayer ? (tank.level >= 1 ? 8 : 5) : ENEMY_STATS[tank.etype].bullet;
  const cx = tank.x + TANK / 2 - BULLET / 2, cy = tank.y + TANK / 2 - BULLET / 2;
  w.bullets.push({
    id: w.nextBulletId++, owner: tank.id, enemy: !isPlayer,
    x: cx + DX[tank.dir] * (TANK / 2), y: cy + DY[tank.dir] * (TANK / 2),
    dir: tank.dir, speed, power: isPlayer && tank.level >= 3,
  });
  tank.cooldown = FIRE_COOLDOWN;
}

const SUBSTEPS = 3; // пули двигаются мелкими шагами, чтобы не пролетать сквозь стены и друг друга

function stepBullets(w: World) {
  const dead = new Set<Bullet>();
  for (let s = 0; s < SUBSTEPS; s++) {
    for (const b of w.bullets) {
      if (dead.has(b)) continue;
      b.x += (DX[b.dir] * b.speed) / SUBSTEPS;
      b.y += (DY[b.dir] * b.speed) / SUBSTEPS;
      if (b.x < 0 || b.y < 0 || b.x + BULLET > MAP_PX || b.y + BULLET > MAP_PX) { dead.add(b); continue; }
      if (bulletHitsTiles(w, b)) { dead.add(b); continue; }
      if (bulletHitsTank(w, b)) dead.add(b);
    }
    const live = w.bullets.filter((b) => !dead.has(b));
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i], c = live[j];
        if (a.enemy !== c.enemy && overlaps(a.x, a.y, BULLET, c.x, c.y, BULLET)) { dead.add(a); dead.add(c); }
      }
  }
  w.bullets = w.bullets.filter((b) => !dead.has(b));
}

function bulletHitsTiles(w: World, b: Bullet): boolean {
  const under = tilesUnder(b.x, b.y, BULLET);
  if (under.some((i) => w.tiles[i] === Tile.Base)) {
    destroyBase(w);
    return true;
  }
  const hit = under.filter((i) => w.tiles[i] === Tile.Brick || w.tiles[i] === Tile.Steel || w.tiles[i] === Tile.Stone || w.tiles[i] === Tile.BaseDead);
  if (!hit.length) return false;
  breakWalls(w, b, hit);
  return true;
}

function destroyBase(w: World) {
  if (!w.baseAlive) return;
  w.baseAlive = false;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) setTile(w, (BASE_TY + dy) * MAP_TILES + BASE_TX + dx, Tile.BaseDead);
  w.gameOver = GAMEOVER_TICKS;
  w.gameOverReason = "base";
}

function bulletHitsTank(w: World, b: Bullet): boolean {
  for (const t of w.tanks.values()) {
    if (!t.alive || t.id === b.owner || !overlaps(b.x, b.y, BULLET, t.x, t.y, TANK)) continue;
    if (t.kind === "enemy") {
      if (b.enemy) continue; // свои снаряды врагов пролетают сквозь своих
      if (t.spawning > 0) return true;
      if (t.bonus) { t.bonus = false; dropBonus(w); }
      if (--t.hp <= 0) {
        w.tanks.delete(t.id);
        w.kills++;
        const shooter = w.tanks.get(b.owner);
        if (shooter) shooter.score += ENEMY_STATS[t.etype].points;
      }
      return true;
    }
    // попадание в игрока; снаряды союзников пролетают насквозь
    if (!b.enemy) continue;
    if (t.shield === 0) killPlayer(w, t);
    return true;
  }
  return false;
}

// Разрушаем стену полосой шириной в танк поперёк направления полёта.
function breakWalls(w: World, b: Bullet, hit: number[]) {
  const vertical = b.dir === Dir.Up || b.dir === Dir.Down;
  const cx = b.x + BULLET / 2, cy = b.y + BULLET / 2;
  const rows = hit.map((i) => Math.floor(i / MAP_TILES));
  const cols = hit.map((i) => i % MAP_TILES);
  if (vertical) {
    const row = b.dir === Dir.Up ? Math.max(...rows) : Math.min(...rows);
    const c0 = Math.floor((cx - TANK / 2) / TILE), c1 = Math.floor((cx + TANK / 2 - 1) / TILE);
    for (let c = c0; c <= c1; c++) breakAt(w, c, row, b.power);
  } else {
    const col = b.dir === Dir.Left ? Math.max(...cols) : Math.min(...cols);
    const r0 = Math.floor((cy - TANK / 2) / TILE), r1 = Math.floor((cy + TANK / 2 - 1) / TILE);
    for (let r = r0; r <= r1; r++) breakAt(w, col, r, b.power);
  }
}

function breakAt(w: World, tx: number, ty: number, power: boolean) {
  if (tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES) return;
  const i = ty * MAP_TILES + tx;
  // кирпич — любым снарядом, камень — только прокачанным, сталь не разрушается
  if (w.tiles[i] === Tile.Brick || (power && w.tiles[i] === Tile.Stone)) setTile(w, i, Tile.Empty);
}

// ---------- Сетевые сообщения ----------

export interface TankSnap {
  id: number; kind: Tank["kind"]; name: string; color: string;
  x: number; y: number; dir: Dir; alive: boolean; shield: boolean;
  score: number; lives: number; level: number;
  etype: EnemyType; hp: number; bonus: boolean; spawning: boolean;
}
export interface BulletSnap { id: number; owner: number; x: number; y: number; dir: Dir; enemy: boolean; speed: number }

export interface StateMsg {
  t: "state";
  tick: number;
  tanks: TankSnap[];
  bullets: BulletSnap[];
  tiles: [number, number][];
  map?: number[];
  bonus: { type: BonusType; x: number; y: number; blink: boolean } | null;
  freeze: number; shovel: number;
  nextEnemy: number; enemies: number; kills: number; round: number;
  baseAlive: boolean; gameOver: number; reason: World["gameOverReason"];
  paused: boolean; pausedBy: string;
}

export type ServerMsg =
  | { t: "welcome"; id: number; room: string; tiles: number[] }
  | StateMsg
  | { t: "error"; message: string };

export type ClientMsg =
  | { t: "join"; name: string; room?: string }
  | { t: "input"; dir: Dir | -1; fire: boolean }
  | { t: "pause"; paused: boolean }
  | { t: "spawnEnemy" }
  | { t: "restart" };

export function snapshot(w: World): StateMsg {
  const tanks = [...w.tanks.values()];
  return {
    t: "state",
    tick: w.tick,
    tanks: tanks.map((t) => ({
      id: t.id, kind: t.kind, name: t.name, color: t.color,
      x: t.x, y: t.y, dir: t.dir, alive: t.alive, shield: t.shield > 0,
      score: t.score, lives: t.lives, level: t.level,
      etype: t.etype, hp: t.hp, bonus: t.bonus, spawning: t.spawning > 0,
    })),
    bullets: w.bullets.map((b) => ({ id: b.id, owner: b.owner, x: b.x, y: b.y, dir: b.dir, enemy: b.enemy, speed: b.speed })),
    tiles: w.changedTiles,
    map: w.mapReset ? w.tiles : undefined,
    bonus: w.bonus ? { type: w.bonus.type, x: w.bonus.x, y: w.bonus.y, blink: w.bonus.ttl < TICK_RATE * 5 } : null,
    freeze: Math.ceil(w.freeze / TICK_RATE),
    shovel: Math.ceil(w.shovel / TICK_RATE),
    nextEnemy: Math.ceil(w.enemyTimer / TICK_RATE),
    enemies: tanks.filter((t) => t.kind === "enemy").length,
    kills: w.kills,
    round: w.round,
    baseAlive: w.baseAlive,
    gameOver: Math.ceil(w.gameOver / TICK_RATE),
    reason: w.gameOverReason,
    paused: w.paused,
    pausedBy: w.pausedBy,
  };
}
