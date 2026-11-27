// Векторные стили танков, вдохновлённые разными жанрами стратегий.
// Рисуются в 2× и уменьшаются; общий вид задаёт TankLook из textures.ts.
type RGB = [number, number, number];

export interface VectorLook {
  color: RGB; hull: "std" | "slim" | "heavy"; barrel: number; enemy: boolean;
  style: "rts" | "ww2" | "scifi";
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const css = (c: RGB, f = 1, a = 1) =>
  `rgba(${Math.round(clamp(c[0] * f, 0, 255))},${Math.round(clamp(c[1] * f, 0, 255))},${Math.round(clamp(c[2] * f, 0, 255))},${a})`;
const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function rr(x: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath();
  x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
  x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

/** Рисует танк в координатах корпуса 0..64 (ствол может уходить в минус по y). */
export function drawVectorTank(x: CanvasRenderingContext2D, L: VectorLook, frame: number) {
  const heavy = L.hull === "heavy", slim = L.hull === "slim";
  if (L.style === "rts") drawRts(x, L, frame, heavy, slim, 34);
  else if (L.style === "ww2") drawWw2(x, L, frame, heavy, slim, 34);
  else drawScifi(x, L, frame, heavy, slim, 34);
}

// Классика RTS 90-х: яркий цвет команды, жирный контур, «мультяшный» объём.
function drawRts(x: CanvasRenderingContext2D, L: VectorLook, frame: number, heavy: boolean, slim: boolean, tcy: number) {
  const c = L.color;
  const tw = heavy ? 16 : slim ? 12 : 14;
  x.lineJoin = "round";
  for (const tx of [1, 63 - tw]) {
    rr(x, tx, 1, tw, 62, 3);
    x.fillStyle = "#2c2c2e"; x.fill();
    x.lineWidth = 1.4; x.strokeStyle = "#0c0c0c"; x.stroke();
    x.fillStyle = "#5c5d60";
    for (let y = 3 + ((frame * 2) % 6); y < 61; y += 6) x.fillRect(tx + 1.5, y, tw - 3, 2);
    x.fillStyle = "rgba(255,255,255,0.12)"; x.fillRect(tx + 1.5, 2, 2, 59);
  }
  const hw = heavy ? 20 : slim ? 15 : 18;
  rr(x, 32 - hw, 5, hw * 2, 54, 5);
  const g = x.createLinearGradient(32 - hw, 0, 32 + hw, 0);
  g.addColorStop(0, css(c, 1.35)); g.addColorStop(0.45, css(c, 1)); g.addColorStop(1, css(c, 0.6));
  x.fillStyle = g; x.fill();
  x.lineWidth = 1.6; x.strokeStyle = "#0c0c0c"; x.stroke();
  rr(x, 32 - hw + 3, 8, hw * 2 - 6, 8, 2); x.fillStyle = css(c, 1.25); x.fill();
  x.fillStyle = "rgba(0,0,0,0.45)";
  for (let i = 0; i < 4; i++) x.fillRect(32 - hw + 6, 47 + i * 2.6, hw * 2 - 12, 1.2);
  x.fillStyle = "rgba(255,255,255,0.85)"; x.fillRect(32 - hw + 2, 42, hw * 2 - 4, 2.2);
  // ствол
  const top = tcy - (heavy ? 14 : 12) - L.barrel * 0.9;
  const bw = heavy ? 6 : 5;
  const bg = x.createLinearGradient(32 - bw / 2, 0, 32 + bw / 2, 0);
  bg.addColorStop(0, "#d0d2d4"); bg.addColorStop(0.5, "#7c7f83"); bg.addColorStop(1, "#3a3c3f");
  x.fillStyle = bg; x.fillRect(32 - bw / 2, top, bw, tcy - top);
  x.lineWidth = 1.2; x.strokeStyle = "#0c0c0c"; x.strokeRect(32 - bw / 2, top, bw, tcy - top);
  x.fillStyle = "#26282a"; x.fillRect(32 - bw / 2 - 1.2, top - 1, bw + 2.4, 5); x.strokeRect(32 - bw / 2 - 1.2, top - 1, bw + 2.4, 5);
  // башня
  const tr = heavy ? 14 : slim ? 10.5 : 12.5;
  const rg = x.createRadialGradient(32 - tr * 0.4, tcy - tr * 0.4, 1, 32, tcy, tr);
  rg.addColorStop(0, css(c, 1.6)); rg.addColorStop(0.5, css(c, 1)); rg.addColorStop(1, css(c, 0.55));
  x.beginPath(); x.arc(32, tcy, tr, 0, Math.PI * 2); x.fillStyle = rg; x.fill();
  x.lineWidth = 1.8; x.strokeStyle = "#0c0c0c"; x.stroke();
  x.beginPath(); x.arc(36, tcy + 4, 3.5, 0, Math.PI * 2); x.fillStyle = css(c, 0.65); x.fill(); x.lineWidth = 1; x.stroke();
  x.fillStyle = "rgba(255,255,255,0.6)";
  x.beginPath(); x.ellipse(28, tcy - 5, 4, 2, -0.6, 0, Math.PI * 2); x.fill();
}

// Вторая мировая: оливковая (у врагов серая) окраска, цвет команды — только в опознавательных знаках.
function drawWw2(x: CanvasRenderingContext2D, L: VectorLook, frame: number, heavy: boolean, slim: boolean, tcy: number) {
  const base: RGB = L.enemy ? mixc(L.color, [86, 90, 96], 0.55) : mixc(L.color, [92, 96, 56], 0.78);
  const mark = L.enemy ? css([200, 40, 30]) : css(L.color, 1.1);
  const tw = heavy ? 15 : 13;
  for (const tx of [0.5, 63.5 - tw]) {
    x.fillStyle = "#24221e"; x.fillRect(tx, 1, tw, 62);
    x.fillStyle = "#4b473f";
    for (let y = 1.5 + ((frame * 1.5) % 3); y < 62; y += 3) x.fillRect(tx + 0.5, y, tw - 1, 1.1);
    x.fillStyle = "#6a655a";
    for (let y = 8; y < 58; y += 9.5) { x.beginPath(); x.arc(tx + tw / 2, y, 3.2, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = "rgba(0,0,0,0.35)"; x.fillRect(tx, 1, tw, 2.5); x.fillRect(tx, 60.5, tw, 2.5);
  }
  x.fillStyle = css(base, 0.85); // крылья над гусеницами
  x.fillRect(0, 4, tw + 0.5, 4); x.fillRect(63.5 - tw, 4, tw + 0.5, 4);
  x.fillRect(0, 56, tw + 0.5, 4); x.fillRect(63.5 - tw, 56, tw + 0.5, 4);
  const hw = heavy ? 21 : slim ? 17 : 19;
  x.beginPath();
  x.moveTo(32 - hw + 3, 3); x.lineTo(32 + hw - 3, 3); x.lineTo(32 + hw, 11); x.lineTo(32 + hw, 61); x.lineTo(32 - hw, 61); x.lineTo(32 - hw, 11); x.closePath();
  x.fillStyle = css(base); x.fill();
  x.lineWidth = 0.8; x.strokeStyle = css(base, 0.45); x.stroke();
  x.fillStyle = css(base, 1.18); x.fillRect(32 - hw + 3, 3.5, hw * 2 - 6, 7);
  x.strokeStyle = css(base, 0.55); x.lineWidth = 0.6;
  x.beginPath(); x.moveTo(32 - hw, 11); x.lineTo(32 + hw, 11); x.moveTo(32 - hw, 45); x.lineTo(32 + hw, 45); x.stroke();
  x.fillStyle = "#3c3a34"; // запасные траки
  for (let i = 0; i < 4; i++) x.fillRect(32 - 9 + i * 4.8, 5, 3.8, 4);
  x.fillStyle = "rgba(0,0,0,0.5)"; // решётки МТО
  for (let i = 0; i < 5; i++) x.fillRect(32 - hw + 6, 48 + i * 2.2, hw * 2 - 12, 1);
  for (const jx of [32 - hw + 1.5, 32 + hw - 7.5]) { // канистры
    x.fillStyle = css(base, 0.7); x.fillRect(jx, 52, 6, 8);
    x.strokeStyle = css(base, 0.4); x.lineWidth = 0.6;
    x.beginPath(); x.moveTo(jx, 52); x.lineTo(jx + 6, 60); x.moveTo(jx + 6, 52); x.lineTo(jx, 60); x.stroke();
  }
  x.fillStyle = "#6b4a2a"; x.fillRect(32 - hw + 1, 16, 1.4, 18); // лопата
  x.fillStyle = "#555"; x.fillRect(32 - hw + 0.4, 34, 2.6, 4);
  x.fillStyle = mark; x.fillRect(32 - hw + 1, 41.5, hw * 2 - 2, 2.4); // полоса команды
  // ствол с дульным тормозом
  const top = tcy - 12 - L.barrel;
  x.fillStyle = css(base, 0.8); x.fillRect(30.6, top, 2.8, tcy - top);
  x.fillStyle = "rgba(255,255,255,0.2)"; x.fillRect(30.6, top, 0.8, tcy - top);
  x.fillStyle = css(base, 0.55); x.fillRect(29.4, top - 1, 5.2, 4.5);
  // литая башня
  const s = heavy ? 1.15 : slim ? 0.85 : 1;
  x.save(); x.translate(32, tcy); x.scale(s, s);
  x.beginPath();
  x.moveTo(-9, -12); x.lineTo(9, -12); x.lineTo(13, -3); x.lineTo(12, 11); x.lineTo(-12, 11); x.lineTo(-13, -3); x.closePath();
  const tg = x.createLinearGradient(-13, -12, 13, 11);
  tg.addColorStop(0, css(base, 1.3)); tg.addColorStop(1, css(base, 0.75));
  x.fillStyle = tg; x.fill();
  x.lineWidth = 0.9; x.strokeStyle = css(base, 0.4); x.stroke();
  x.beginPath(); x.arc(5, 4, 4.2, 0, Math.PI * 2); x.fillStyle = css(base, 0.9); x.fill(); x.stroke();
  x.beginPath(); x.arc(5, 4, 2.4, 0, Math.PI * 2); x.fillStyle = css(base, 0.6); x.fill();
  x.fillStyle = "rgba(240,240,230,0.9)"; // звезда цвета команды в белом круге
  x.beginPath(); x.arc(-5, 2, 4, 0, Math.PI * 2); x.fill();
  x.fillStyle = mark;
  x.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 1.4 : 3.3, a = (i * Math.PI) / 5 - Math.PI / 2; x.lineTo(-5 + Math.cos(a) * r, 2 + Math.sin(a) * r); }
  x.fill();
  x.restore();
}

// Sci-fi: воздушная подушка вместо гусениц, угловатый корпус, светящиеся полосы команды.
function drawScifi(x: CanvasRenderingContext2D, L: VectorLook, frame: number, heavy: boolean, slim: boolean, tcy: number) {
  const team: RGB = L.enemy ? [255, 60, 70] : L.color;
  const glow = 0.65 + frame * 0.15;
  const pods = heavy ? [[9, 11], [55, 11], [9, 53], [55, 53], [9, 32], [55, 32]] : [[10, 12], [54, 12], [10, 52], [54, 52]];
  for (const [px, py] of pods) {
    const g = x.createRadialGradient(px, py, 1, px, py, 11);
    g.addColorStop(0, css(team, 1.2, 0.75 * glow)); g.addColorStop(1, css(team, 1, 0));
    x.fillStyle = g; x.beginPath(); x.arc(px, py, 11, 0, Math.PI * 2); x.fill();
  }
  for (const [px, py] of pods) {
    x.beginPath(); x.arc(px, py, 6.5, 0, Math.PI * 2);
    const pg = x.createRadialGradient(px - 2, py - 2, 0.5, px, py, 6.5);
    pg.addColorStop(0, "#9aa3ad"); pg.addColorStop(1, "#2b3036");
    x.fillStyle = pg; x.fill();
    x.lineWidth = 1.4; x.strokeStyle = css(team, 1.3, glow); x.beginPath(); x.arc(px, py, 4.2, 0, Math.PI * 2); x.stroke();
  }
  const w = heavy ? 1.12 : slim ? 0.86 : 1;
  x.save(); x.translate(32, 32); x.scale(w, 1);
  const hull = new Path2D("M0,-31 L16,-20 L18,18 L9,30 L-9,30 L-18,18 L-16,-20 Z");
  const hg = x.createLinearGradient(-18, -31, 18, 30);
  const base: RGB = L.enemy ? mixc(L.color, [150, 150, 160], 0.5) : [190, 198, 208];
  hg.addColorStop(0, css(base, 1.15)); hg.addColorStop(0.5, css(base, 0.85)); hg.addColorStop(1, css(base, 0.5));
  x.fillStyle = hg; x.fill(hull);
  x.lineWidth = 1; x.strokeStyle = "#262b31"; x.stroke(hull);
  x.strokeStyle = "rgba(30,34,40,0.6)"; x.lineWidth = 0.6;
  x.beginPath(); x.moveTo(-12, -14); x.lineTo(12, -14); x.moveTo(-14, 14); x.lineTo(14, 14); x.moveTo(0, -31); x.lineTo(0, -14); x.stroke();
  x.shadowColor = css(team, 1.2, 1); x.shadowBlur = 4;
  x.strokeStyle = css(team, 1.3, glow); x.lineWidth = 1.4;
  x.beginPath(); x.moveTo(-15, -17); x.lineTo(-16.5, 16); x.moveTo(15, -17); x.lineTo(16.5, 16); x.moveTo(-7, 27); x.lineTo(7, 27); x.stroke();
  x.shadowBlur = 0;
  x.restore();
  const top = tcy - 10 - L.barrel * 0.95; // двойной ствол
  for (const bx of [28.2, 33.6]) {
    const bg = x.createLinearGradient(bx, 0, bx + 2.2, 0);
    bg.addColorStop(0, "#c9d0d8"); bg.addColorStop(1, "#4a525c");
    x.fillStyle = bg; x.fillRect(bx, top, 2.2, tcy - top);
    x.fillStyle = css(team, 1.3, glow); x.fillRect(bx - 0.2, top, 2.6, 2);
  }
  const ts = heavy ? 1.15 : slim ? 0.88 : 1; // башня-клин
  x.save(); x.translate(32, tcy); x.scale(ts, ts);
  const tur = new Path2D("M-7,-10 L7,-10 L12,4 L0,12 L-12,4 Z");
  const tg = x.createLinearGradient(-12, -10, 12, 12);
  tg.addColorStop(0, "#d8dee6"); tg.addColorStop(1, "#59626d");
  x.fillStyle = tg; x.fill(tur);
  x.lineWidth = 1; x.strokeStyle = "#262b31"; x.stroke(tur);
  x.shadowColor = css(team, 1.2, 1); x.shadowBlur = 5;
  x.fillStyle = css(team, 1.4, 1);
  x.beginPath(); x.arc(0, 3, 2, 0, Math.PI * 2); x.fill();
  x.shadowBlur = 0;
  x.restore();
}
