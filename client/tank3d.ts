// «Пререндер» в духе RTS начала 2000-х: танк собирается из простых 3D-примитивов
// и рисуется в изометрии 3/4 отдельно для каждого направления (без поворота картинки).
// Модель своя: светлый корпус, панели цвета команды, тёмные гусеницы.
import { DX, DY, type Dir } from "../shared/game.ts";

type RGB = [number, number, number];
type V3 = [number, number, number]; // x — вправо от танка, y — вперёд (к стволу), z — вверх

export interface Look3d {
  body: RGB; team: RGB; trim: RGB;
  hull: "std" | "slim" | "heavy"; barrel: number; twin: boolean;
}

interface Face {
  pts: V3[]; color: RGB; center: V3;
  deco?: (ctx: CanvasRenderingContext2D, P: (v: V3) => [number, number]) => void;
  flat?: boolean; // без затенения (для полос)
}

const FORE = 0.8; // сжатие глубины
const LIFT = 1.0; // насколько высота поднимает точку на экране
const SKEW = 0.34; // высота немного сдвигает точку влево — камера смотрит с юго-востока
const HEIGHT = 0.5; // приплюснутость: все высоты модели умножаются на это число
const VIEW: V3 = norm([SKEW, LIFT / FORE, 1]); // направление на камеру
const LIGHT: V3 = norm([-0.65, -0.35, 0.68]);

function norm(v: V3): V3 { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; }
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function box(faces: Face[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: RGB, side?: { outerX?: RGB; deco?: Face["deco"]; decoTop?: Face["deco"] }) {
  const c: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const P = (x: number, y: number, z: number): V3 => [x, y, z];
  const quads: [V3[], RGB, Face["deco"]?][] = [
    [[P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], color, side?.decoTop], // верх
    [[P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], color], // перед
    [[P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], color], // зад
    [[P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1)], side?.outerX && x0 < 0 ? side.outerX : color, x0 < 0 ? side?.deco : undefined], // лево
    [[P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], side?.outerX && x1 > 0 ? side.outerX : color, x1 > 0 ? side?.deco : undefined], // право
  ];
  for (const [pts, col, deco] of quads) faces.push({ pts, color: col, center: c, deco });
}

function prism(faces: Face[], cx: number, cy: number, r: number, n: number, z0: number, z1: number, color: RGB, topColor = color, rot = Math.PI / n) {
  const ring = (z: number) => Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z] as V3;
  });
  const lo = ring(z0), hi = ring(z1);
  const c: V3 = [cx, cy, (z0 + z1) / 2];
  faces.push({ pts: hi, color: topColor, center: c });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ pts: [lo[i], lo[j], hi[j], hi[i]], color, center: c });
  }
}

function buildModel(L: Look3d, frame: number): Face[] {
  const f: Face[] = [];
  const heavy = L.hull === "heavy", slim = L.hull === "slim";
  const hw = heavy ? 5.9 : slim ? 4.6 : 5.3; // полуширина корпуса
  const track: RGB = [52, 52, 50];
  // гусеницы с катками и траками
  for (const s of [-1, 1]) {
    const xa = s < 0 ? -8 : hw - 0.3, xb = s < 0 ? -hw + 0.3 : 8;
    box(f, xa, xb, -7.8, 7.8, 0, 3, track, {
      deco: (ctx, P) => { // катки на внешней стороне
        ctx.fillStyle = "rgba(20,20,20,0.85)";
        const x = s < 0 ? -8 : 8;
        for (let y = -6; y <= 6.1; y += 2.4) {
          const [px, py] = P([x, y, 1.4]);
          ctx.beginPath(); ctx.ellipse(px, py, 0.95, 0.95, 0, 0, Math.PI * 2); ctx.fill();
        }
      },
      decoTop: (ctx, P) => { // траки
        ctx.strokeStyle = "rgba(25,25,25,0.9)"; ctx.lineWidth = 0.35;
        for (let y = -7.6 + ((frame * 0.45) % 1.3); y < 7.8; y += 1.3) {
          const a = P([xa, y, 3]), b = P([xb, y, 3]);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
      },
    });
    // крыло над гусеницей: светлый верх, борт цвета команды
    const fa = s < 0 ? -8.3 : hw - 0.6, fb = s < 0 ? -hw + 0.6 : 8.3;
    box(f, fa, fb, -6.6, 6.9, 3, 3.9, L.team, { outerX: L.team });
  }
  // нижний корпус
  box(f, -hw, hw, -7.4, 7.2, 1.1, 4.3, L.body);
  // верхняя палуба и наклонный лобовой лист
  box(f, -hw + 0.4, hw - 0.4, -6.8, 3.2, 4.3, 5.3, L.body);
  const g: V3[] = [[-hw + 0.4, 3.2, 5.3], [hw - 0.4, 3.2, 5.3], [hw - 0.4, 7.2, 4.3], [-hw + 0.4, 7.2, 4.3]];
  f.push({ pts: g, color: L.body, center: [0, 3, 3] });
  f.push({ pts: [[-hw + 0.4, 3.2, 4.3], [-hw + 0.4, 3.2, 5.3], [-hw + 0.4, 7.2, 4.3]], color: L.body, center: [0, 3, 3] });
  f.push({ pts: [[hw - 0.4, 3.2, 4.3], [hw - 0.4, 3.2, 5.3], [hw - 0.4, 7.2, 4.3]], color: L.body, center: [0, 3, 3] });
  // полоса цвета команды на лбу и панель МТО сзади
  f.push({ pts: [[-hw + 0.6, 4.6, 5.0], [hw - 0.6, 4.6, 5.0], [hw - 0.6, 5.8, 4.72], [-hw + 0.6, 5.8, 4.72]], color: L.team, center: [0, 9, 9] });
  box(f, -hw + 0.9, hw - 0.9, -6.6, -4.4, 5.3, 5.55, L.trim, {
    decoTop: (ctx, P) => {
      ctx.strokeStyle = "rgba(0,0,0,0.45)"; ctx.lineWidth = 0.3;
      for (let y = -6.3; y < -4.5; y += 0.5) { const a = P([-hw + 1.2, y, 5.55]), b = P([hw - 1.2, y, 5.55]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    },
  });
  // башня: восьмигранная, с поясом цвета команды
  const tr = heavy ? 4.4 : slim ? 3.3 : 3.9;
  const ty = -0.8;
  prism(f, 0, ty, tr + 0.15, 8, 5.3, 6.0, L.team);
  prism(f, 0, ty, tr, 8, 6.0, 7.5, L.body, L.body);
  prism(f, 1.3, ty - 1.4, 1.15, 8, 7.5, 7.95, L.trim, L.trim); // люк
  // ствол (или два)
  const len = L.barrel;
  const gun: RGB = [118, 122, 126];
  const xs = L.twin ? [-0.9, 0.9] : [0];
  for (const bx of xs) {
    const w = heavy ? 0.6 : 0.45;
    box(f, bx - w, bx + w, ty + tr - 0.6, ty + tr + len, 6.35, 7.05, gun);
    box(f, bx - w - 0.25, bx + w + 0.25, ty + tr + len - 1.3, ty + tr + len + 0.2, 6.2, 7.2, [80, 82, 86]);
  }
  // мантелет
  box(f, -1.5, 1.5, ty + tr - 1, ty + tr + 0.5, 6.0, 7.3, L.body);
  // фары на лбу
  for (const s of [-1, 1]) box(f, s * (hw - 1.6) - 0.6, s * (hw - 1.6) + 0.6, 6.6, 7.4, 4.3, 5.0, [250, 236, 170]);
  // выхлопные трубы сзади
  for (const s of [-1, 1]) prism(f, s * (hw - 1.8), -7.6, 0.45, 6, 3.4, 4.4, [70, 66, 62]);
  // антенна на башне
  box(f, -2.6, -2.35, ty - 2.6, ty - 2.35, 7.5, 11, [60, 60, 60]);
  box(f, -2.75, -2.2, ty - 2.75, ty - 2.2, 11, 11.5, L.team);
  return f;
}

/** Рисует танк в направлении dir. Центр клетки танка — в (0,0) контекста, единицы — мировые пиксели. */
export function drawTank3d(ctx: CanvasRenderingContext2D, L: Look3d, dir: Dir, frame: number) {
  const fwd: [number, number] = [DX[dir], DY[dir]];
  const right: [number, number] = [-DY[dir], DX[dir]];
  const toWorld = (v: V3): V3 => [v[0] * right[0] + v[1] * fwd[0], v[0] * right[1] + v[1] * fwd[1], v[2] * HEIGHT];
  const P = (v: V3): [number, number] => { const w = toWorld(v); return [w[0] - w[2] * SKEW, w[1] * FORE - w[2] * LIFT]; };

  const faces = buildModel(L, frame).map((face) => {
    const w = face.pts.map(toWorld);
    let n = norm(cross(sub(w[1], w[0]), sub(w[2], w[0])));
    const cw = toWorld(face.center);
    const mid: V3 = [w.reduce((s, p) => s + p[0], 0) / w.length, w.reduce((s, p) => s + p[1], 0) / w.length, w.reduce((s, p) => s + p[2], 0) / w.length];
    if (dot(n, sub(mid, cw)) < 0) n = [-n[0], -n[1], -n[2]]; // нормаль наружу
    const depth = dot(mid, VIEW);
    return { face, n, depth, w };
  }).filter((f) => dot(f.n, VIEW) > 0.02).sort((a, b) => a.depth - b.depth);

  ctx.lineJoin = "round";
  for (const { face, n } of faces) {
    const lam = Math.max(0, dot(n, LIGHT));
    const spec = Math.pow(Math.max(0, dot(norm([LIGHT[0] + VIEW[0], LIGHT[1] + VIEW[1], LIGHT[2] + VIEW[2]]), n)), 24) * 60;
    const k = face.flat ? 1 : 0.3 + lam * 0.9;
    const c = face.color;
    const col = `rgb(${Math.min(255, c[0] * k + spec) | 0},${Math.min(255, c[1] * k + spec) | 0},${Math.min(255, c[2] * k + spec) | 0})`;
    ctx.beginPath();
    face.pts.forEach((p, i) => { const [x, y] = P(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.25; ctx.stroke(); // закрывает швы между гранями
    // мягкий градиент по грани — как у отрендеренной модели
    const ys = face.pts.map((p) => P(p)[1]);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (y1 - y0 > 0.8) {
      const gr = ctx.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, "rgba(255,255,255,0.14)"); gr.addColorStop(1, "rgba(0,0,0,0.16)");
      ctx.fillStyle = gr; ctx.fill();
    }
    ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.lineWidth = 0.16; ctx.stroke(); // лёгкий контур, как у пререндера
    face.deco?.(ctx, P);
  }
}
