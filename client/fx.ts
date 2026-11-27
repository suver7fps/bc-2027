// Эффекты: выстрелы, снаряды, попадания, взрывы. Четыре стиля на выбор.
// Все координаты — в «мировых» пикселях; ctx уже масштабирован вызывающим кодом.
import { DX, DY, Tile, type Dir } from "../shared/game.ts";
import { puffSprite } from "./textures.ts";

export type ShotStyle = "shell" | "tracer" | "classic" | "realism" | "plasma";
export const SHOT_STYLES: { id: ShotStyle; name: string }[] = [
  { id: "shell", name: "Снаряд" },
  { id: "tracer", name: "Трассер (текущий)" },
  { id: "classic", name: "Классика RTS 90-х" },
  { id: "realism", name: "Реализм Второй мировой" },
  { id: "plasma", name: "Sci-fi плазма" },
];

type Kind = "smoke" | "dust" | "fire" | "spark" | "debris" | "flash" | "ring" | "muzzle" | "glint" | "glow" | "arc";
interface P {
  kind: Kind; x: number; y: number; vx: number; vy: number; drag: number;
  size: number; grow: number; start: number; life: number; rot: number; vr: number;
  sprite: number; color: string; alpha: number; dir: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
let smokeSprites: HTMLCanvasElement[] = [];
let dustSprites: HTMLCanvasElement[] = [];
let fireSprites: HTMLCanvasElement[] = [];

export interface BulletView { x: number; y: number; dir: Dir; speed: number; enemy: boolean }

export class Fx {
  particles: P[] = [];
  private pending: { at: number; fn: () => void }[] = [];

  constructor(
    public ctx: CanvasRenderingContext2D,
    public style: ShotStyle,
    public onScorch: (x: number, y: number, r: number) => void = () => {},
  ) {
    if (!smokeSprites.length) {
      smokeSprites = [0, 1, 2, 3].map((i) => puffSprite("smoke", i));
      dustSprites = [0, 1, 2].map((i) => puffSprite("dust", i + 20));
      fireSprites = [0, 1, 2].map((i) => puffSprite("fire", i + 10));
    }
  }

  clear() { this.particles.length = 0; this.pending.length = 0; }

  add(p: Partial<P> & { kind: Kind; x: number; y: number; start: number; life: number }) {
    this.particles.push({
      vx: 0, vy: 0, drag: 0, size: 4, grow: 0, rot: rnd(0, 6.28), vr: rnd(-0.002, 0.002),
      sprite: Math.floor(Math.random() * 4), color: "255,230,160", alpha: 1, dir: 0, ...p,
    });
  }

  runPending(now: number) {
    for (let i = this.pending.length - 1; i >= 0; i--)
      if (this.pending[i].at <= now) { this.pending[i].fn(); this.pending.splice(i, 1); }
  }

  private burst(kind: Kind, n: number, x: number, y: number, at: number, o: { s0: number; s1: number; size: [number, number]; life: [number, number]; drag?: number; color?: string; grow?: number; delay?: number; alpha?: number; up?: number }) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), s = rnd(o.s0, o.s1);
      this.add({
        kind, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (o.up ?? 0), drag: o.drag ?? 0,
        size: rnd(...o.size), grow: o.grow ?? 0, start: at + rnd(0, o.delay ?? 0), life: rnd(...o.life),
        color: o.color ?? "255,230,160", alpha: o.alpha ?? 1, vr: rnd(-0.02, 0.02),
      });
    }
  }

  // ---------- Взрыв танка ----------

  explosion(x: number, y: number, at: number, scale = 1, color = "255,120,60") {
    const st = this.style;
    if (st === "plasma") {
      this.add({ kind: "flash", x, y, start: at, life: 260, size: 26 * scale, color: "255,255,255" });
      this.add({ kind: "ring", x, y, start: at, life: 500, size: 3, grow: 0.07 * scale, color });
      this.add({ kind: "ring", x, y, start: at + 90, life: 450, size: 2, grow: 0.05 * scale, color: "255,255,255" });
      this.burst("spark", 26 * scale, x, y, at, { s0: 0.05, s1: 0.16, size: [0.6, 0.9], life: [300, 700], drag: 0.004, color });
      this.burst("fire", 8 * scale, x, y, at, { s0: 0.004, s1: 0.012, size: [4, 7], life: [300, 500], grow: 0.01 });
      this.burst("glow", 10, x, y, at, { s0: 0.005, s1: 0.02, size: [1.5, 3], life: [600, 1100], drag: 0.003, color });
      this.burst("smoke", 5 * scale, x, y, at + 200, { s0: 0, s1: 0.004, size: [5, 8], life: [1200, 1800], grow: 0.01, alpha: 0.5, up: 0.006 });
    } else if (st === "realism") {
      this.add({ kind: "flash", x, y, start: at, life: 140, size: 20 * scale });
      this.burst("fire", 7 * scale, x, y, at, { s0: 0.003, s1: 0.012, size: [5, 8], life: [250, 450], grow: 0.012, drag: 0.002 });
      this.burst("smoke", 18 * scale, x, y, at + 80, { s0: 0.001, s1: 0.008, size: [6, 10], life: [2000, 3200], grow: 0.012, alpha: 0.85, up: 0.008, delay: 400 });
      this.burst("dust", 12 * scale, x, y, at, { s0: 0.02, s1: 0.05, size: [5, 8], life: [900, 1500], grow: 0.01, drag: 0.004, alpha: 0.7 });
      this.burst("debris", 16 * scale, x, y, at, { s0: 0.03, s1: 0.09, size: [0.8, 2.2], life: [500, 1000], drag: 0.005, color: "40,36,32" });
      this.burst("spark", 10 * scale, x, y, at, { s0: 0.05, s1: 0.12, size: [0.5, 0.7], life: [200, 500], drag: 0.005 });
    } else if (st === "classic") {
      this.add({ kind: "flash", x, y, start: at, life: 200, size: 24 * scale, color: "255,220,90" });
      this.add({ kind: "ring", x, y, start: at, life: 350, size: 4, grow: 0.06 * scale, color: "255,170,50" });
      this.burst("fire", 22 * scale, x, y, at, { s0: 0.006, s1: 0.024, size: [6, 10], life: [400, 750], grow: 0.014, drag: 0.002, delay: 150 });
      this.burst("smoke", 10 * scale, x, y, at + 250, { s0: 0, s1: 0.005, size: [6, 9], life: [1100, 1600], grow: 0.012, alpha: 0.9, up: 0.01 });
      this.burst("debris", 10 * scale, x, y, at, { s0: 0.04, s1: 0.1, size: [1, 2.2], life: [500, 800], drag: 0.004, color: "30,30,30" });
    } else {
      this.add({ kind: "flash", x, y, start: at, life: 220, size: 22 * scale });
      this.add({ kind: "ring", x, y, start: at, life: 420, size: 4, grow: 0.06 * scale, color: "255,230,180" });
      this.burst("fire", 16 * scale, x, y, at, { s0: 0.004, s1: 0.02, size: [5, 9], life: [380, 700], grow: 0.012, drag: 0.002, delay: 120 });
      this.burst("smoke", 14 * scale, x, y, at + 120, { s0: 0, s1: 0.006, size: [6, 10], life: [1300, 2200], grow: 0.014, alpha: 0.75, up: 0.008, delay: 330 });
      this.burst("spark", 22 * scale, x, y, at, { s0: 0.05, s1: 0.14, size: [0.6, 0.6], life: [250, 650], drag: 0.004 });
      this.burst("debris", 12 * scale, x, y, at, { s0: 0.02, s1: 0.07, size: [0.8, 2], life: [500, 900], drag: 0.005, color: "42,39,36" });
    }
    this.pending.push({ at, fn: () => this.onScorch(x, y, (st === "plasma" ? 9 : 13) * scale) });
  }

  // ---------- Попадание ----------

  impact(x: number, y: number, at: number, material: number, color = "255,120,60") {
    const st = this.style;
    const brick = material === Tile.Brick, steel = material === Tile.Steel || material === Tile.Stone;
    if (st === "plasma") {
      this.add({ kind: "flash", x, y, start: at, life: 140, size: 9, color: "255,255,255" });
      this.add({ kind: "ring", x, y, start: at, life: 300, size: 1.5, grow: 0.03, color });
      this.burst("spark", 10, x, y, at, { s0: 0.04, s1: 0.1, size: [0.5, 0.7], life: [150, 380], drag: 0.006, color });
      this.burst("glow", 4, x, y, at, { s0: 0.004, s1: 0.012, size: [1, 2], life: [300, 600], drag: 0.004, color });
      if (brick) this.burst("debris", 5, x, y, at, { s0: 0.015, s1: 0.04, size: [0.7, 1.4], life: [300, 600], drag: 0.006, color: "140,60,40" });
      return;
    }
    if (st === "realism") {
      this.add({ kind: "flash", x, y, start: at, life: 80, size: 6 });
      this.burst("dust", brick ? 6 : 5, x, y, at, { s0: 0.004, s1: 0.016, size: [3, 5], life: [900, 1500], grow: 0.009, drag: 0.003, alpha: 0.75, up: 0.004 });
      this.burst("debris", brick ? 12 : 8, x, y, at, { s0: 0.02, s1: 0.06, size: [0.6, 1.6], life: [400, 800], drag: 0.006, color: brick ? "128,54,36" : "70,58,42" });
      if (steel) this.burst("spark", 12, x, y, at, { s0: 0.04, s1: 0.1, size: [0.4, 0.6], life: [120, 300], drag: 0.006 });
      return;
    }
    if (st === "classic") {
      this.add({ kind: "flash", x, y, start: at, life: 120, size: 9, color: "255,220,90" });
      this.burst("fire", 6, x, y, at, { s0: 0.004, s1: 0.012, size: [2.5, 4], life: [250, 420], grow: 0.01 });
      this.add({ kind: "ring", x, y, start: at, life: 220, size: 1.5, grow: 0.025, color: "255,170,50" });
      this.burst("smoke", 2, x, y, at + 120, { s0: 0, s1: 0.003, size: [2.5, 4], life: [600, 900], grow: 0.008, alpha: 0.7, up: 0.006 });
      if (brick) this.burst("debris", 6, x, y, at, { s0: 0.02, s1: 0.05, size: [0.8, 1.5], life: [400, 700], drag: 0.006, color: "150,60,36" });
      return;
    }
    if (st === "shell") // разрыв снаряда: огонёк поверх обычного попадания
      this.burst("fire", 4, x, y, at, { s0: 0.003, s1: 0.01, size: [2.2, 3.6], life: [220, 380], grow: 0.008 });
    // трассер
    this.add({ kind: "flash", x, y, start: at, life: 110, size: 7 });
    this.burst("spark", steel ? 14 : 6, x, y, at, { s0: 0.04, s1: 0.1, size: [0.5, 0.5], life: [150, 380], drag: 0.006 });
    if (brick) {
      this.burst("debris", 9, x, y, at, { s0: 0.015, s1: 0.05, size: [0.7, 1.6], life: [400, 800], drag: 0.006, color: "138,58,36" });
      this.burst("smoke", 4, x, y, at, { s0: 0, s1: 0.003, size: [4, 6], life: [700, 1100], grow: 0.01, alpha: 0.5, up: 0.004 });
    } else {
      this.add({ kind: "smoke", x, y, vy: -0.004, size: 3, grow: 0.01, start: at + 30, life: 700, alpha: 0.45 });
    }
  }

  // ---------- Выстрел ----------

  muzzle(x: number, y: number, dir: Dir, at: number, color = "255,200,90") {
    const st = this.style;
    const fx = DX[dir], fy = DY[dir];
    if (st === "plasma") {
      this.add({ kind: "flash", x, y, start: at, life: 120, size: 8, color });
      this.add({ kind: "ring", x, y, start: at, life: 220, size: 1, grow: 0.025, color });
      this.burst("glow", 4, x, y, at, { s0: 0.005, s1: 0.015, size: [0.8, 1.5], life: [200, 400], drag: 0.005, color });
      return;
    }
    if (st === "realism") {
      this.add({ kind: "muzzle", x, y, start: at, life: 70, size: 12, dir });
      this.add({ kind: "flash", x, y, start: at, life: 70, size: 11 });
      // ударная волна поднимает пыль вокруг танка
      const cx = x - fx * 10, cy = y - fy * 10;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 6.28 + rnd(-0.2, 0.2), s = rnd(0.015, 0.03);
        this.add({ kind: "dust", x: cx + Math.cos(a) * 7, y: cy + Math.sin(a) * 7, vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: 0.004, size: rnd(3, 5), grow: 0.008, start: at, life: rnd(1000, 1600), alpha: 0.6 });
      }
      this.burst("smoke", 4, x + fx * 3, y + fy * 3, at + 30, { s0: 0.002, s1: 0.006, size: [3, 5], life: [1200, 1800], grow: 0.01, alpha: 0.6, up: 0.004 });
      return;
    }
    if (st === "shell") {
      this.add({ kind: "muzzle", x, y, start: at, life: 80, size: 10, dir });
      this.add({ kind: "flash", x, y, start: at, life: 90, size: 11 });
      this.burst("smoke", 4, x + fx * 2, y + fy * 2, at + 20, { s0: 0.002, s1: 0.009, size: [2.5, 4.5], life: [600, 1000], grow: 0.01, alpha: 0.55, up: 0.003 });
      return;
    }
    if (st === "classic") {
      this.add({ kind: "flash", x, y, start: at, life: 110, size: 13, color: "255,230,110" });
      this.add({ kind: "muzzle", x, y, start: at, life: 110, size: 10, dir, color: "255,200,60" });
      return;
    }
    this.add({ kind: "muzzle", x, y, start: at, life: 90, size: 9, dir });
    this.add({ kind: "flash", x, y, start: at, life: 90, size: 10 });
    this.burst("smoke", 3, x + fx * 2, y + fy * 2, at + 20, { s0: 0.002, s1: 0.008, size: [2.5, 4], life: [500, 800], grow: 0.01, alpha: 0.45, up: 0.003 });
  }

  // ---------- Снаряд в полёте ----------

  bullet(b: BulletView, now: number, color = "255,200,90") {
    const ctx = this.ctx, st = this.style;
    const x = b.x + 2, y = b.y + 2;
    const fx = DX[b.dir], fy = DY[b.dir];
    ctx.globalCompositeOperation = "lighter";
    if (st === "shell") {
      // видимый металлический снаряд: латунное донце, стальной корпус, тёмный носик
      ctx.globalCompositeOperation = "lighter";
      const hg = ctx.createRadialGradient(x - fx * 2, y - fy * 2, 0, x - fx * 2, y - fy * 2, 2.6);
      hg.addColorStop(0, "rgba(255,170,70,0.55)"); hg.addColorStop(1, "rgba(255,120,30,0)");
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(x - fx * 2, y - fy * 2, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((b.dir * Math.PI) / 2);
      ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 2; ctx.shadowOffsetX = 3; ctx.shadowOffsetY = 3;
      const mg = ctx.createLinearGradient(-0.8, 0, 0.8, 0);
      mg.addColorStop(0, "#e8ecef"); mg.addColorStop(0.5, "#9aa1a8"); mg.addColorStop(1, "#4d5258");
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.moveTo(-0.8, 1.6); ctx.lineTo(-0.8, -0.6); ctx.quadraticCurveTo(-0.8, -2.2, 0, -2.6); ctx.quadraticCurveTo(0.8, -2.2, 0.8, -0.6); ctx.lineTo(0.8, 1.6); ctx.closePath(); ctx.fill();
      ctx.shadowColor = "transparent";
      const bg = ctx.createLinearGradient(-0.8, 0, 0.8, 0);
      bg.addColorStop(0, "#f4d58a"); bg.addColorStop(1, "#8a6420");
      ctx.fillStyle = bg; ctx.fillRect(-0.85, 0.6, 1.7, 1.1);
      ctx.fillStyle = "#2c2f33"; ctx.beginPath(); ctx.moveTo(-0.45, -1.7); ctx.quadraticCurveTo(0, -2.7, 0.45, -1.7); ctx.fill();
      ctx.restore();
      if (Math.random() < 0.5)
        this.add({ kind: "smoke", x: x - fx * 2.5, y: y - fy * 2.5, vx: rnd(-0.002, 0.002), vy: rnd(-0.003, 0), size: rnd(1, 1.6), grow: 0.005, start: now, life: rnd(300, 500), alpha: 0.25 });
      return;
    }
    if (st === "plasma") {
      const len = b.speed * 1.6;
      const g = ctx.createLinearGradient(x, y, x - fx * len, y - fy * len);
      g.addColorStop(0, `rgba(${color},0.9)`); g.addColorStop(1, `rgba(${color},0)`);
      ctx.strokeStyle = g; ctx.lineWidth = 2.4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - fx * len, y - fy * len); ctx.stroke();
      const r = 4.5 + Math.sin(now / 30) * 0.6;
      const gl = ctx.createRadialGradient(x, y, 0, x, y, r);
      gl.addColorStop(0, "rgba(255,255,255,1)"); gl.addColorStop(0.3, `rgba(${color},0.9)`); gl.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.8) this.add({ kind: "glow", x: x - fx * 2, y: y - fy * 2, vx: rnd(-0.004, 0.004), vy: rnd(-0.004, 0.004), size: rnd(0.8, 1.5), start: now, life: rnd(200, 350), color });
      if (Math.random() < 0.3) this.add({ kind: "arc", x, y, start: now, life: 60, size: 4, color });
    } else if (st === "realism") {
      // почти невидимый снаряд и марево позади
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(255,245,220,0.22)"; ctx.lineWidth = 1.2; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - fx * b.speed * 2.5, y - fy * b.speed * 2.5); ctx.stroke();
      ctx.fillStyle = "#2a2724"; ctx.beginPath(); ctx.ellipse(x, y, fx ? 1.4 : 0.8, fx ? 0.8 : 1.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,180,90,0.35)"; ctx.beginPath(); ctx.arc(x - fx * 1.2, y - fy * 1.2, 0.8, 0, Math.PI * 2); ctx.fill();
    } else if (st === "classic") {
      const len = b.speed * 0.9;
      ctx.fillStyle = "rgba(255,150,30,0.55)";
      ctx.beginPath(); ctx.ellipse(x - fx * len / 2, y - fy * len / 2, fx ? len / 2 + 2 : 2.2, fx ? 2.2 : len / 2 + 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,250,200,1)";
      ctx.beginPath(); ctx.ellipse(x, y, fx ? 2.2 : 1.2, fx ? 1.2 : 2.2, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      const len = b.speed * 2.2;
      const hot = b.enemy ? "255,120,60" : "255,210,120";
      const g = ctx.createLinearGradient(x, y, x - fx * len, y - fy * len);
      g.addColorStop(0, `rgba(${hot},0.9)`); g.addColorStop(1, `rgba(${hot},0)`);
      ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - fx * len, y - fy * len); ctx.stroke();
      const gl = ctx.createRadialGradient(x, y, 0, x, y, 4.5);
      gl.addColorStop(0, "rgba(255,255,240,1)"); gl.addColorStop(0.25, `rgba(${hot},0.8)`); gl.addColorStop(1, `rgba(${hot},0)`);
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.6)
        this.add({ kind: "smoke", x: x - fx * 2, y: y - fy * 2, vx: rnd(-0.002, 0.002), vy: rnd(-0.003, 0), size: rnd(1.2, 2), grow: 0.006, start: now, life: rnd(350, 600), alpha: 0.3 });
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // ---------- Отрисовка частиц ----------

  draw(now: number, kinds: Kind[]) {
    const ctx = this.ctx;
    const list = this.particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (!kinds.includes(p.kind)) continue;
      const age = now - p.start;
      if (age > p.life) { list.splice(i, 1); continue; }
      if (age < 0) continue;
      const k = age / p.life;
      const damp = p.drag ? (1 - Math.exp(-p.drag * age)) / p.drag : age;
      const x = p.x + p.vx * damp, y = p.y + p.vy * damp;
      const size = p.size + p.grow * age;
      switch (p.kind) {
        case "smoke": case "dust": {
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = p.alpha * Math.min(1, k * 6) * (1 - k);
          ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot + p.vr * age * 0.1);
          const spr = p.kind === "dust" ? dustSprites[p.sprite % 3] : smokeSprites[p.sprite];
          ctx.drawImage(spr, -size, -size, size * 2, size * 2);
          ctx.restore();
          break;
        }
        case "fire": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = (1 - k) * (1 - k);
          ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot);
          ctx.drawImage(fireSprites[p.sprite % 3], -size, -size, size * 2, size * 2);
          ctx.restore();
          break;
        }
        case "flash": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 - k;
          const g = ctx.createRadialGradient(x, y, 0, x, y, size);
          g.addColorStop(0, "rgba(255,252,230,1)"); g.addColorStop(0.3, `rgba(${p.color},0.8)`); g.addColorStop(1, `rgba(${p.color},0)`);
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "glow": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 - k;
          const g = ctx.createRadialGradient(x, y, 0, x, y, size * 2);
          g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(0.4, `rgba(${p.color},0.7)`); g.addColorStop(1, `rgba(${p.color},0)`);
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, size * 2, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case "ring": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = (1 - k) * 0.8;
          ctx.strokeStyle = `rgba(${p.color},1)`;
          ctx.lineWidth = 1.6 * (1 - k) + 0.2;
          ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.stroke();
          break;
        }
        case "arc": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = `rgba(${p.color},1)`;
          ctx.lineWidth = 0.4;
          ctx.beginPath();
          let ax = x, ay = y;
          ctx.moveTo(ax, ay);
          for (let s = 0; s < 4; s++) { ax += rnd(-2.5, 2.5); ay += rnd(-2.5, 2.5); ctx.lineTo(ax, ay); }
          ctx.stroke();
          break;
        }
        case "spark": case "glint": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 - k;
          const v = Math.hypot(p.vx, p.vy) * Math.exp(-p.drag * age);
          const len = 1 + v * 40;
          const ang = Math.atan2(p.vy, p.vx);
          ctx.strokeStyle = p.kind === "glint" ? "rgba(255,255,220,1)"
            : p.color !== "255,230,160" ? `rgba(${p.color},1)`
            : `rgba(255,${Math.round(220 - k * 140)},${Math.round(120 - k * 100)},1)`;
          ctx.lineWidth = p.size;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len); ctx.stroke();
          break;
        }
        case "debris": {
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = Math.min(1, (1 - k) * 2);
          ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot + p.vr * age);
          ctx.fillStyle = `rgb(${p.color})`;
          ctx.fillRect(-size / 2, -size / 2, size, size * 0.7);
          ctx.restore();
          break;
        }
        case "muzzle": {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 - k;
          ctx.save(); ctx.translate(x, y); ctx.rotate((p.dir * Math.PI) / 2);
          const g = ctx.createLinearGradient(0, 0, 0, -size);
          g.addColorStop(0, "rgba(255,250,210,1)"); g.addColorStop(0.5, "rgba(255,170,50,0.8)"); g.addColorStop(1, "rgba(255,90,10,0)");
          ctx.fillStyle = g;
          const spikes = this.style === "classic" ? [-0.9, -0.45, 0, 0.45, 0.9] : this.style === "realism" ? [-0.25, 0, 0.25] : [-0.6, 0, 0.6];
          for (const a of spikes) {
            const l = a === 0 ? size : size * 0.6;
            ctx.save(); ctx.rotate(a);
            ctx.beginPath(); ctx.moveTo(-1.6, 0); ctx.lineTo(0, -l); ctx.lineTo(1.6, 0); ctx.fill();
            ctx.restore();
          }
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
}
