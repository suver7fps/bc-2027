// Стенд для сравнения вариантов: рисует 4 варианта сеткой 2×2 и записывает GIF.
// /showcase.html?scene=tanks — стили танков, ?scene=shots — стили выстрелов.
import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { Dir, DX, DY, Tile, COLORS } from "../shared/game.ts";
import {
  loadPhotoTextures, tankSprite, tankSprite3d, TANK3D_SIZE, TANK3D_CY, playerLook, enemyLook, photoPatch, hexToRgb,
  TANK_STYLES, TANK_SPRITE_W, TANK_SPRITE_H, TANK_BODY_Y, type TankStyle, type TankLook,
} from "./textures.ts";
import { Fx, SHOT_STYLES, type ShotStyle } from "./fx.ts";

const Z = 6; // пикселей GIF на мировой пиксель
const PANEL = 300, LABEL = 34, W = PANEL * 2, H = (PANEL + LABEL) * 2;
const FPS = 20, DT = 1000 / FPS;
const scene = new URLSearchParams(location.search).get("scene") ?? "tanks";

const cv = document.getElementById("c") as HTMLCanvasElement;
cv.width = W; cv.height = H;
const ctx = cv.getContext("2d", { willReadFrequently: true })!;
const statusEl = document.getElementById("status")!;

function panelOrigin(i: number) { return { x: (i % 2) * PANEL, y: Math.floor(i / 2) * (PANEL + LABEL) }; }

function drawTank(look: TankLook, x: number, y: number, dir: Dir, frame: number) {
  if (look.style === "prerender") {
    const spr3 = tankSprite3d(look, dir, frame);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 10; ctx.shadowOffsetX = 10; ctx.shadowOffsetY = 9;
    ctx.drawImage(spr3, x + 8 - TANK3D_SIZE / 2, y + 8 - TANK3D_CY, TANK3D_SIZE, TANK3D_SIZE);
    ctx.restore();
    return;
  }
  const spr = tankSprite(look, frame);
  ctx.save();
  ctx.translate(x + 8, y + 8);
  ctx.rotate((dir * Math.PI) / 2);
  ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 12; ctx.shadowOffsetX = 9; ctx.shadowOffsetY = 10;
  const s = 1 / 4;
  ctx.drawImage(spr, -TANK_SPRITE_W * s / 2, -8 - TANK_BODY_Y * s, TANK_SPRITE_W * s, TANK_SPRITE_H * s);
  ctx.restore();
}

function label(i: number, text: string) {
  const o = panelOrigin(i);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#15181b";
  ctx.fillRect(o.x, o.y + PANEL, PANEL, LABEL);
  ctx.fillStyle = "#ffb627";
  ctx.font = "bold 17px 'Russo One', sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(`${i + 1} · ${text}`, o.x + 12, o.y + PANEL + LABEL / 2 + 1);
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
  ctx.strokeRect(o.x + 1, o.y + 1, PANEL - 2, PANEL + LABEL - 2);
}

let grass: HTMLCanvasElement, brick: HTMLCanvasElement;

function background(i: number) {
  const o = panelOrigin(i);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(grass, i * 211 % 600, i * 137 % 600, 200, 200, o.x, o.y, PANEL, PANEL);
  ctx.setTransform(Z, 0, 0, Z, o.x, o.y);
}

// ---------- Сцена: стили танков ----------

function tanksFrame(t: number) {
  TANK_STYLES.slice(0, 4).forEach((st, i) => {
    background(i);
    const style: TankStyle = st.id;
    // жёлтый игрок едет по прямоугольнику
    const loop = 2400, k = (t % loop) / loop;
    const pts: [number, number, Dir][] = [[3, 3, Dir.Right], [13, 3, Dir.Down], [13, 13, Dir.Left], [3, 13, Dir.Up]];
    const lens = [10, 10, 10, 10], total = 40;
    let d = k * total, seg = 0;
    while (d > lens[seg]) { d -= lens[seg]; seg++; }
    const [sx, sy, dir] = pts[seg];
    const px = sx + DX[dir] * d, py = sy + DY[dir] * d;
    drawTank(playerLook(COLORS[0], 1, style), px, py, dir, Math.floor((k * total) / 1.5) % 3);
    // зелёный игрок 3-го уровня и бронированный враг поворачиваются на месте
    const rot = Math.floor(t / 600) % 4 as Dir;
    drawTank(playerLook(COLORS[1], 3, style), 31, 4, ((rot + 3) % 4) as Dir, 0);
    drawTank(enemyLook("armor", 4, style), 31, 30, rot, 0);
    drawTank(enemyLook("fast", 1, style), 5, 31, Dir.Up, 0);
    label(i, st.name);
  });
}

// ---------- Сцена: пререндер крупно ----------

function prerenderFrame(t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(grass, 0, 0, 400, 445, 0, 0, W, H);
  const Zp = 9;
  ctx.setTransform(Zp, 0, 0, Zp, 0, 0);
  const put = (look: TankLook, wx: number, wy: number, dir: Dir, frame: number) => {
    const spr = tankSprite3d(look, dir, frame);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 14; ctx.shadowOffsetX = 14; ctx.shadowOffsetY = 12;
    ctx.drawImage(spr, wx - TANK3D_SIZE / 2, wy - TANK3D_CY, TANK3D_SIZE, TANK3D_SIZE);
    ctx.restore();
  };
  // по кругу: все четыре направления, игроки разных цветов и враги
  const rot = Math.floor(t / 600) % 4;
  put(playerLook(COLORS[3], 0, "prerender"), 33, 13, Dir.Up, 0);
  put(playerLook(COLORS[2], 1, "prerender"), 54, 37, Dir.Right, 0);
  put(playerLook(COLORS[0], 2, "prerender"), 33, 60, Dir.Down, 0);
  put(playerLook(COLORS[1], 3, "prerender"), 12, 37, Dir.Left, 0);
  put(enemyLook("armor", 4, "prerender"), 33, 37, ((rot + 1) % 4) as Dir, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "rgba(15,18,20,0.8)"; ctx.fillRect(0, H - LABEL, W, LABEL);
  ctx.fillStyle = "#ffb627"; ctx.font = "bold 17px 'Russo One', sans-serif"; ctx.textBaseline = "middle";
  ctx.fillText("Пререндер 3/4 — игроки 4 цветов (уровни 0–3) и тяжёлый враг в центре", 12, H - LABEL / 2 + 1);
}

// ---------- Сцена: стили выстрелов ----------

interface Shot { fx: Fx; bullets: { x: number; y: number; dir: Dir; speed: number; enemy: boolean; tx: number; kind: "wall" | "tank"; born: number }[]; enemyDeadUntil: number; fired: Set<string> }
const shots: Shot[] = [];

function shotsSetup() {
  SHOT_STYLES.forEach((st) => shots.push({ fx: new Fx(ctx, st.id as ShotStyle), bullets: [], enemyDeadUntil: -1, fired: new Set() }));
}

const LOOP = 2400;
function shotsFrame(t: number) {
  const cycle = Math.floor(t / LOOP), lt = t % LOOP;
  SHOT_STYLES.forEach((st, i) => {
    const S = shots[i];
    background(i);
    const yellow = hexToRgb(COLORS[0]).join(",");
    // стена справа сверху
    ctx.drawImage(brick, 38, 2, 10, 22);
    // выстрелы по расписанию
    const fire = (key: string, at: number, y: number, kind: "wall" | "tank") => {
      const id = `${cycle}:${key}`;
      if (lt >= at && !S.fired.has(id)) {
        S.fired.add(id);
        const bx = 4 + 16, by = y + 8 - 2;
        S.fx.muzzle(bx - 2 + 2, by + 2, Dir.Right, t, yellow);
        S.bullets.push({ x: bx, y: by, dir: Dir.Right, speed: 5, enemy: false, tx: kind === "wall" ? 38 : 32, kind, born: t });
      }
    };
    fire("w1", 0, 5, "wall");
    fire("w2", 1200, 5, "wall");
    fire("t1", 300, 30, "tank");
    // полёт снарядов: 5 мировых пикселей за тик (30 тиков/с)
    for (let b = S.bullets.length - 1; b >= 0; b--) {
      const bl = S.bullets[b];
      bl.x = 20 + ((t - bl.born) / 1000) * 150;
      if (bl.x + 4 >= bl.tx) {
        if (bl.kind === "wall") S.fx.impact(bl.tx, bl.y + 2, t, Tile.Brick, yellow);
        else { S.fx.explosion(40, 38, t, 1, "255,90,60"); S.enemyDeadUntil = t + 1700; }
        S.bullets.splice(b, 1);
      }
    }
    drawTank(playerLook(COLORS[0], 1, "modern"), 4, 5, Dir.Right, 0);
    drawTank(playerLook(COLORS[0], 1, "modern"), 4, 30, Dir.Right, 0);
    if (t >= S.enemyDeadUntil) drawTank(enemyLook("basic", 1, "modern"), 32, 30, Dir.Left, 0);
    S.fx.runPending(t);
    S.fx.draw(t, ["debris"]);
    for (const bl of S.bullets) S.fx.bullet(bl, t, yellow);
    S.fx.draw(t, ["smoke", "dust"]);
    S.fx.draw(t, ["fire", "flash", "ring", "spark", "glint", "muzzle", "glow", "arc"]);
    label(i, st.name);
  });
}

// ---------- Запись ----------

async function record() {
  await loadPhotoTextures();
  await document.fonts.ready;
  grass = photoPatch("grass", 800, 800);
  brick = photoPatch("brick", 40, 88);
  const frameFn = scene === "shots" ? shotsFrame : scene === "prerender" ? prerenderFrame : tanksFrame;
  if (scene === "shots") shotsSetup();
  // прогрев: один цикл без записи, чтобы дым из прошлого цикла был на месте и GIF зацикливался
  let t = 0;
  for (; t < LOOP; t += DT) frameFn(t);
  const frames = Math.round(LOOP / DT);
  const shots: Uint8ClampedArray[] = [];
  for (let f = 0; f < frames; f++, t += DT) {
    frameFn(t);
    shots.push(ctx.getImageData(0, 0, W, H).data);
    if (f % 10 === 0) { statusEl.textContent = `кадр ${f}/${frames}`; await new Promise((r) => setTimeout(r, 0)); }
  }
  // общая палитра по выборке пикселей из всех кадров; индекс 255 — «прозрачный» (пиксель не изменился)
  const step = 4 * 5;
  const sample = new Uint8ClampedArray(Math.ceil(shots[0].length / step) * 4 * shots.length);
  let si = 0;
  for (const d of shots) for (let i = 0; i < d.length; i += step) { sample[si++] = d[i]; sample[si++] = d[i + 1]; sample[si++] = d[i + 2]; sample[si++] = 255; }
  const palette = quantize(sample.subarray(0, si), 255);
  while (palette.length < 255) palette.push([0, 0, 0]);
  palette.push([255, 0, 255]);
  const gif = GIFEncoder();
  let prev: Uint8Array | null = null;
  for (let f = 0; f < shots.length; f++) {
    const idx = applyPalette(shots[f], palette);
    const out = new Uint8Array(idx);
    if (prev) for (let i = 0; i < idx.length; i++) if (idx[i] === prev[i]) out[i] = 255;
    gif.writeFrame(out, W, H, { palette: f === 0 ? palette : undefined, delay: DT, transparent: f > 0, transparentIndex: 255, dispose: 1 } as never);
    prev = idx;
    if (f % 10 === 0) { statusEl.textContent = `кодирую ${f}/${shots.length}`; await new Promise((r) => setTimeout(r, 0)); }
  }
  gif.finish();
  const bytes = gif.bytes();
  statusEl.textContent = `GIF готов: ${(bytes.length / 1024).toFixed(0)} КБ, сохраняю…`;
  try {
    const r = await fetch(`http://localhost:3001/save?name=${scene}.gif`, { method: "POST", body: bytes });
    statusEl.textContent = `Сохранено: ${await r.text()}`;
  } catch {
    statusEl.textContent = "Сервер сохранения не запущен — GIF не записан";
  }
  // после записи — живое превью
  const start = performance.now();
  const live = () => { frameFn(t + (performance.now() - start)); requestAnimationFrame(live); };
  live();
}

record();
