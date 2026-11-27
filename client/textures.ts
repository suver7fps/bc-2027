// Процедурные текстуры высокого разрешения: всё генерируется попиксельно из шума Перлина
// с освещением по карте высот, поэтому никаких внешних файлов не нужно.
import { drawVectorTank, type VectorLook } from "./tankstyles.ts";
import { drawTank3d, type Look3d } from "./tank3d.ts";
import { TILE, MAP_TILES, MAP_PX, Tile, type BonusType, type EnemyType } from "../shared/game.ts";

export const SCALE = 4; // экранных пикселей на мировой пиксель
export const PX = MAP_PX * SCALE; // 1280 — внутреннее разрешение поля
const TP = TILE * SCALE; // 32 px на клетку

// ---------- Шум ----------

const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 1337;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}

function grad(h: number, x: number, y: number) {
  switch (h & 7) {
    case 0: return x + y; case 1: return x - y; case 2: return -x + y; case 3: return -x - y;
    case 4: return x; case 5: return -x; case 6: return y; default: return -y;
  }
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Шум Перлина, примерно −1..1. period > 0 делает его бесшовно повторяющимся. */
export function noise(x: number, y: number, period = 0): number {
  let X = Math.floor(x), Y = Math.floor(y);
  const xf = x - X, yf = y - Y;
  let X1 = X + 1, Y1 = Y + 1;
  if (period) { X = ((X % period) + period) % period; Y = ((Y % period) + period) % period; X1 = (X + 1) % period; Y1 = (Y + 1) % period; }
  X &= 255; Y &= 255; X1 &= 255; Y1 &= 255;
  const u = fade(xf), v = fade(yf);
  const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y1], ba = perm[perm[X1] + Y], bb = perm[perm[X1] + Y1];
  const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
  const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
  return (x1 + v * (x2 - x1)) * 0.9;
}

export function fbm(x: number, y: number, oct = 4, period = 0): number {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f, period ? period * f : 0); f *= 2; a *= 0.5; }
  return s;
}

export function hash(x: number, y: number, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
type RGB = [number, number, number];
const mixc = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

// ---------- Фототекстуры (Poly Haven, CC0) ----------
// Загружаются из public/textures и пересэмплируются в нужный масштаб.
// Если файл не загрузился, используется процедурная текстура.

interface Tex { s: number; d: Uint8ClampedArray }
type TexName = "grass" | "dirt" | "brick" | "metal" | "leaves" | "concrete" | "grime";
const TEX: Partial<Record<TexName, Tex>> = {};

let eagleImg: HTMLImageElement | null = null;

export function loadPhotoTextures(): Promise<void> {
  const eagle = new Image();
  eagle.src = "textures/eagle.png";
  const eagleReady = eagle.decode().then(() => { eagleImg = eagle; }).catch(() => {
    console.warn("eagle.png не загрузился — орёл рисуется кодом");
  });
  // [имя, файл, размер повтора в пикселях поля]
  const specs: [TexName, string, number][] = [
    ["grass", "grass", 1024], ["dirt", "dirt", 512], ["brick", "brick", 160], ["metal", "metal", 192],
    ["leaves", "leaves", 256], ["concrete", "concrete", 256], ["grime", "concrete", 512],
  ];
  return Promise.all(specs.map(async ([key, file, size]) => {
    try {
      const img = new Image();
      img.src = `textures/${file}.jpg`;
      await img.decode();
      let src: CanvasImageSource = img;
      let w = img.width;
      while (w / 2 >= size) { // уменьшаем ступенями — без муара
        const c = canvas(w / 2, w / 2);
        const x = c.getContext("2d")!;
        x.imageSmoothingQuality = "high";
        x.drawImage(src, 0, 0, w / 2, w / 2);
        src = c; w /= 2;
      }
      const c = canvas(size, size);
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.imageSmoothingQuality = "high";
      x.drawImage(src, 0, 0, size, size);
      TEX[key] = { s: size, d: x.getImageData(0, 0, size, size).data };
    } catch {
      console.warn(`Текстура ${file}.jpg не загрузилась — используется процедурная`);
    }
  })).then(() => eagleReady);
}

function tex(t: Tex, x: number, y: number): RGB {
  const s = t.s;
  const xi = ((Math.floor(x) % s) + s) % s, yi = ((Math.floor(y) % s) + s) % s;
  const o = (yi * s + xi) * 4;
  return [t.d[o], t.d[o + 1], t.d[o + 2]];
}
const lum = (c: RGB) => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
const scale3 = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];

// ---------- Земля (не зависит от карты — считается один раз) ----------

let groundData: Uint8ClampedArray | null = null;

/** Тёмная «пустота» вместо травы: почти чёрный камень с едва заметной фактурой. */
function buildDarkGround() {
  const d = new Uint8ClampedArray(PX * PX * 4);
  for (let y = 0; y < PX; y++)
    for (let x = 0; x < PX; x++) {
      const o = (y * PX + x) * 4;
      const v = 13 + fbm(x / 70, y / 70, 2) * 7 + fbm(x / 6, y / 6, 2) * 3 + (hash(x, y, 11) - 0.5) * 4;
      d[o] = v; d[o + 1] = v * 1.02; d[o + 2] = v * 1.08; d[o + 3] = 255;
    }
  groundData = d;
}

const DARK_STYLE = true; // false — вернуть траву
const SHORE = false; // true — песчаный берег, неровная кромка и прибой у воды

function buildGround() {
  if (DARK_STYLE) return buildDarkGround();
  if (TEX.grass && TEX.dirt) return buildPhotoGround(TEX.grass, TEX.dirt);
  const H = new Float32Array(PX * PX);
  for (let y = 0; y < PX; y++)
    for (let x = 0; x < PX; x++)
      H[y * PX + x] = fbm(x / 16, y / 16, 3) * 0.7 + fbm(x / 3, y / 3, 2) * 0.3;

  const d = new Uint8ClampedArray(PX * PX * 4);
  const grassD: RGB = [46, 62, 24], grassL: RGB = [104, 124, 46], dry: RGB = [132, 122, 70];
  const dirtD: RGB = [88, 70, 48], dirtL: RGB = [146, 122, 88];
  for (let y = 0; y < PX; y++)
    for (let x = 0; x < PX; x++) {
      const i = y * PX + x;
      const dirtAmt = smooth(0.08, 0.32, fbm(x / 230, y / 230, 3) + fbm(x / 45, y / 45, 2) * 0.22);
      const blades = 0.5 + fbm(x / 7, y / 2.6, 2) * 0.9 + (hash(x, y) - 0.5) * 0.35;
      let grass = mixc(grassD, grassL, clamp(blades));
      grass = mixc(grass, dry, smooth(0.15, 0.45, fbm(x / 110 + 40, y / 110, 2)) * 0.55);
      let dirt = mixc(dirtD, dirtL, clamp(0.5 + fbm(x / 5, y / 5, 3)));
      if (hash(x >> 1, y >> 1, 4) > 0.985) dirt = [158, 150, 136]; // камешки
      let c = mixc(grass, dirt, dirtAmt);
      // тропинки-колеи
      const rut = Math.abs(fbm(x / 160 + 9, y / 160, 2));
      if (rut < 0.02) c = mixc(c, dirtD, (1 - rut / 0.02) * 0.45 * (1 - dirtAmt));
      const hx = x > 0 && y > 0 && x < PX - 1 && y < PX - 1 ? H[i - PX - 1] - H[i + PX + 1] : 0;
      const shade = 1 + hx * 2.2 + (hash(x, y, 9) - 0.5) * 0.08;
      d[i * 4] = c[0] * shade; d[i * 4 + 1] = c[1] * shade; d[i * 4 + 2] = c[2] * shade; d[i * 4 + 3] = 255;
    }
  groundData = d;
}

function buildPhotoGround(grass: Tex, dirt: Tex) {
  const d = new Uint8ClampedArray(PX * PX * 4);
  for (let y = 0; y < PX; y++)
    for (let x = 0; x < PX; x++) {
      const o = (y * PX + x) * 4;
      // пятна сухой земли поверх травы, мягкая граница
      const dirtAmt = smooth(0.1, 0.36, fbm(x / 260, y / 260, 3) + fbm(x / 50, y / 50, 2) * 0.22);
      let c = mixc(tex(grass, x, y), tex(dirt, x + 300, y + 170), dirtAmt);
      const tone = 1 + fbm(x / 320 + 7, y / 320, 2) * 0.22;
      c = [c[0] * tone * 0.97, c[1] * tone * 1.02, c[2] * tone * 0.92];
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
  groundData = d;
}

// ---------- Местность для конкретной карты ----------

export class Terrain {
  readonly canvas = canvas(PX, PX);
  readonly decals = canvas(PX, PX); // воронки и следы взрывов
  readonly foliage = canvas(PX, PX); // кроны деревьев поверх танков
  readonly waterMask = canvas(PX, PX);
  foamFrames: HTMLCanvasElement[] = []; // анимация прибоя (половинное разрешение)
  /** Для воды — расстояние до суши, для суши — до воды (в пикселях поля). */
  private shoreDist = new Float32Array(PX * PX);
  /** Попиксельная маска воды: береговая линия извилистая, а не по клеткам. */
  private waterPx = new Uint8Array(PX * PX);
  private ctx = this.canvas.getContext("2d")!;
  private img = this.ctx.createImageData(PX, PX);
  tiles: number[] = [];
  rubble = new Set<number>();
  /** Растёт при любом изменении местности или следов — клиент по нему понимает, что слой надо перерисовать. */
  version = 0;
  /** Растёт при загрузке новой карты (лес и вода меняются только тогда). */
  mapVersion = 0;
  /** Прямоугольник воды (в пикселях PX) — анимацию считаем только в нём. */
  waterRect: { x: number; y: number; w: number; h: number } | null = null;

  load(tiles: number[]) {
    this.version++; this.mapVersion++;
    if (!groundData) buildGround();
    this.tiles = tiles.slice();
    this.rubble.clear();
    this.decals.getContext("2d")!.clearRect(0, 0, PX, PX);
    this.computeShoreDistance();
    for (let ty = 0; ty < MAP_TILES; ty++) for (let tx = 0; tx < MAP_TILES; tx++) this.compose(tx, ty);
    this.ctx.putImageData(this.img, 0, 0);
    this.buildFoliage();
    this.buildWaterMask();
    this.buildFoam();
  }

  private computeShoreDistance() {
    const D = this.shoreDist;
    const water = this.waterPx;
    water.fill(0);
    if (!this.tiles.includes(Tile.Water)) { D.fill(999); return; }
    for (let y = 0; y < PX; y++)
      for (let x = 0; x < PX; x++) {
        // смещаем точку выборки шумом — берег получается неровным
        const sx = SHORE ? x + fbm(x / 38, y / 38, 2) * 14 : x, sy = SHORE ? y + fbm(x / 38 + 50, y / 38, 2) * 14 : y;
        const t = this.at(Math.floor(sx / TP), Math.floor(sy / TP));
        const own = this.at(Math.floor(x / TP), Math.floor(y / TP));
        if (t === Tile.Water && own !== Tile.Brick && own !== Tile.Steel && own !== Tile.Stone) water[y * PX + x] = 1;
      }
    // фаска-преобразование расстояний (два прохода) до пикселя противоположного типа
    const INF = 1e9;
    for (let i = 0; i < PX * PX; i++) D[i] = INF;
    for (let y = 0; y < PX; y++)
      for (let x = 0; x < PX; x++) {
        const i = y * PX + x, w = water[i];
        if ((x > 0 && water[i - 1] !== w) || (y > 0 && water[i - PX] !== w) ||
            (x < PX - 1 && water[i + 1] !== w) || (y < PX - 1 && water[i + PX] !== w)) D[i] = 0.5;
      }
    const R2 = Math.SQRT2;
    for (let y = 0; y < PX; y++)
      for (let x = 0; x < PX; x++) {
        const i = y * PX + x, w = water[i];
        let v = D[i];
        if (x > 0 && water[i - 1] === w) v = Math.min(v, D[i - 1] + 1);
        if (y > 0) {
          if (water[i - PX] === w) v = Math.min(v, D[i - PX] + 1);
          if (x > 0 && water[i - PX - 1] === w) v = Math.min(v, D[i - PX - 1] + R2);
          if (x < PX - 1 && water[i - PX + 1] === w) v = Math.min(v, D[i - PX + 1] + R2);
        }
        D[i] = v;
      }
    for (let y = PX - 1; y >= 0; y--)
      for (let x = PX - 1; x >= 0; x--) {
        const i = y * PX + x, w = water[i];
        let v = D[i];
        if (x < PX - 1 && water[i + 1] === w) v = Math.min(v, D[i + 1] + 1);
        if (y < PX - 1) {
          if (water[i + PX] === w) v = Math.min(v, D[i + PX] + 1);
          if (x < PX - 1 && water[i + PX + 1] === w) v = Math.min(v, D[i + PX + 1] + R2);
          if (x > 0 && water[i + PX - 1] === w) v = Math.min(v, D[i + PX - 1] + R2);
        }
        D[i] = v;
      }
  }

  private buildFoam() {
    this.foamFrames = [];
    if (!SHORE) return;
    const H = PX / 2, N = 12;
    const D = this.shoreDist;
    // заранее отбираем пиксели воды у берега
    const idx: number[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < H; x++) {
        const fi = y * 2 * PX + x * 2;
        if (this.waterPx[fi] && D[fi] < 30) idx.push(y * H + x);
      }
    if (!idx.length) return;
    for (let f = 0; f < N; f++) {
      const c = canvas(H, H);
      const x2 = c.getContext("2d")!;
      const img = x2.createImageData(H, H);
      const ph = f / N;
      const front = 24 * (1 - ph);
      for (const i of idx) {
        const x = i % H, y = (i / H) | 0;
        const d = D[y * 2 * PX + x * 2];
        const n = fbm(x / 5 + ph * 2, y / 5, 2);
        const shore = Math.exp(-((d - 1.5) ** 2) / 2.2) * (0.6 + 0.4 * Math.sin((ph + x / 37 + y / 53) * Math.PI * 2));
        const wave = Math.exp(-((d - front) ** 2) / 5) * (0.15 + 0.85 * ph) * smooth(-0.35, 0.2, n);
        const wash = d < front ? 0.18 * ph * smooth(-0.1, 0.3, n) : 0; // пена, оставшаяся после волны
        const a = clamp(shore * 0.95 + wave * 0.85 + wash);
        const o = i * 4;
        img.data[o] = 238; img.data[o + 1] = 247; img.data[o + 2] = 250; img.data[o + 3] = a * 255;
      }
      x2.putImageData(img, 0, 0);
      this.foamFrames.push(c);
    }
  }

  /** Обновить клетку (и соседей — из-за теней и фасок). */
  update(i: number, t: number) {
    const old = this.tiles[i];
    if (old === Tile.Brick && t === Tile.Empty) this.rubble.add(i);
    if (t === Tile.Brick) this.rubble.delete(i);
    this.tiles[i] = t;
    this.version++;
    const tx = i % MAP_TILES, ty = (i / MAP_TILES) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx, y = ty + dy;
        if (x < 0 || y < 0 || x >= MAP_TILES || y >= MAP_TILES) continue;
        this.compose(x, y);
        this.ctx.putImageData(this.img, 0, 0, x * TP, y * TP, TP, TP);
      }
  }

  private at(tx: number, ty: number) {
    return tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES ? -1 : this.tiles[ty * MAP_TILES + tx];
  }

  private isWall(gx: number, gy: number) {
    const t = this.at(Math.floor(gx / TP), Math.floor(gy / TP));
    return t === Tile.Brick || t === Tile.Steel || t === Tile.Stone;
  }

  private compose(tx: number, ty: number) {
    const t = this.at(tx, ty);
    const d = this.img.data, g = groundData!;
    const same = (dx: number, dy: number) => this.at(tx + dx, ty + dy) === t;
    const edgeT = !same(0, -1), edgeB = !same(0, 1), edgeL = !same(-1, 0), edgeR = !same(1, 0);
    const isRubble = this.rubble.has(ty * MAP_TILES + tx);


    for (let ly = 0; ly < TP; ly++)
      for (let lx = 0; lx < TP; lx++) {
        const gx = tx * TP + lx, gy = ty * TP + ly;
        const o = (gy * PX + gx) * 4;
        let r = g[o], gg = g[o + 1], b = g[o + 2];

        if (t === Tile.Brick) {
          [r, gg, b] = brickPixel(gx, gy);
        } else if (t === Tile.Steel) {
          [r, gg, b] = this.steelPlate(gx, gy, tx, ty);
        } else if (t === Tile.Stone) {
          [r, gg, b] = this.slabPixel(gx, gy, tx, ty);
        } else if (this.waterPx[gy * PX + gx]) {
          [r, gg, b] = waterPixel(gx, gy, this.shoreDist[gy * PX + gx], [r, gg, b]);
        } else {
          const sd = this.shoreDist[gy * PX + gx];
          if (SHORE && sd < 16) [r, gg, b] = beachPixel([r, gg, b], sd); // песчаный пляж
          if (isRubble) [r, gg, b] = rubblePixel(gx, gy, [r, gg, b]);
          if (t === Tile.Base || t === Tile.BaseDead) [r, gg, b] = padPixel(gx, gy, lx, ly, tx, ty);
          // мягкая тень от стен (свет сверху слева)
          let s = 0;
          for (let k = 2; k <= 20; k += 3) if (this.isWall(gx - k, gy - k * 1.2)) s++;
          const f = 1 - s * 0.12;
          r *= f; gg *= f; b *= f;
        }

        // стены приподняты: фаски по внешнему краю массива
        if (t === Tile.Brick) {
          let f = 1;
          if (edgeT && ly < 3) f *= 1.3 - ly * 0.06;
          if (edgeL && lx < 2) f *= 1.14;
          // толстый торец снизу — стена выглядит объёмным блоком
          if (edgeB && ly > TP - 8) f *= ly === TP - 1 ? 0.22 : 0.38 + (TP - 1 - ly) * 0.025;
          else if (edgeR && lx > TP - 4) f *= 0.62 + (TP - 1 - lx) * 0.08;
          r *= f; gg *= f; b *= f;
        }
        d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
      }
  }

  /** Стальная плита во весь блок 2×2 (как камень), если весь блок стальной; иначе — одна клетка. */
  private steelPlate(gx: number, gy: number, tx: number, ty: number): RGB {
    const bx0 = tx & ~1, by0 = ty & ~1;
    const full = this.at(bx0, by0) === Tile.Steel && this.at(bx0 + 1, by0) === Tile.Steel &&
      this.at(bx0, by0 + 1) === Tile.Steel && this.at(bx0 + 1, by0 + 1) === Tile.Steel;
    const size = full ? TP * 2 : TP;
    const ox = (full ? bx0 : tx) * TP, oy = (full ? by0 : ty) * TP;
    return polishedSteelPixel(gx, gy, gx - ox, gy - oy, size, (full ? by0 : ty) * MAP_TILES + (full ? bx0 : tx));
  }

  /** Камень: бетонная плита с отколотыми краями (2×2 клетки, если весь блок — камень) и толстым торцом. */
  private slabPixel(gx: number, gy: number, tx: number, ty: number): RGB {
    const bx0 = tx & ~1, by0 = ty & ~1;
    const full = this.at(bx0, by0) === Tile.Stone && this.at(bx0 + 1, by0) === Tile.Stone &&
      this.at(bx0, by0 + 1) === Tile.Stone && this.at(bx0 + 1, by0 + 1) === Tile.Stone;
    const size = full ? TP * 2 : TP;
    const ox = (full ? bx0 : tx) * TP, oy = (full ? by0 : ty) * TP;
    const lx = gx - ox, ly = gy - oy;
    const chip = 1.5 + Math.max(0, fbm(gx / 5, gy / 5, 2)) * 6; // отколотые края
    const e = Math.min(lx, ly, size - 1 - lx, size - 1 - ly);
    if (e < chip) return [9, 9, 10]; // щель между плитами
    let c: RGB = TEX.concrete ? scale3(tex(TEX.concrete, gx * 1.3, gy * 1.3), 1.25) : [150, 148, 142];
    const l = lum(c);
    c = mixc(c, [l, l, l * 1.03], 0.5);
    const bottom = size - 1 - ly - chip, right = size - 1 - lx - chip;
    if (bottom < 7) c = scale3(c, 0.4 + bottom * 0.04); // торец
    else if (right < 3) c = scale3(c, 0.68);
    else if (ly - chip < 3 || lx - chip < 3) c = scale3(c, 1.22); // фаска к свету
    if (Math.abs(fbm(gx / 18 + 7, gy / 18, 3)) < 0.012) c = scale3(c, 0.55); // трещинки
    return c;
  }

  private buildFoliage() {
    if (DARK_STYLE) return this.buildMoss();
    const H = new Float32Array(PX * PX);
    for (let ty = 0; ty < MAP_TILES; ty++)
      for (let tx = 0; tx < MAP_TILES; tx++) {
        if (this.tiles[ty * MAP_TILES + tx] !== Tile.Trees) continue;
        for (let k = 0; k < 12; k++) {
          const cx = tx * TP + 2 + hash(tx, ty, k) * (TP - 4);
          const cy = ty * TP + 2 + hash(tx, ty, k + 10) * (TP - 4);
          const rad = 5 + hash(tx, ty, k + 20) * 6;
          const lift = hash(tx, ty, k + 30) * 4;
          for (let y = Math.max(0, Math.floor(cy - rad)); y < Math.min(PX, cy + rad); y++)
            for (let x = Math.max(0, Math.floor(cx - rad)); x < Math.min(PX, cx + rad); x++) {
              const d2 = (x - cx) ** 2 + (y - cy) ** 2;
              if (d2 >= rad * rad) continue;
              const h = Math.sqrt(rad * rad - d2) + lift;
              if (h > H[y * PX + x]) H[y * PX + x] = h;
            }
        }
      }
    const c = this.foliage.getContext("2d")!;
    const img = c.createImageData(PX, PX);
    const d = img.data;
    const dark: RGB = [16, 38, 14], mid: RGB = [44, 86, 30], light: RGB = [112, 152, 60];
    for (let y = 1; y < PX - 1; y++)
      for (let x = 1; x < PX - 1; x++) {
        const i = y * PX + x, o = i * 4;
        const h = H[i];
        if (h > 0) {
          // светотень листвы берём с фото (цвет — свой, зелёный)
          const leaf = TEX.leaves
            ? (lum(tex(TEX.leaves, x, y)) / 255 - 0.38) * 2.2 + fbm(x / 9, y / 9, 2) * 0.3
            : fbm(x / 2.4, y / 2.4, 2) + fbm(x / 7, y / 7, 2) * 0.6;
          const nx = H[i - 1] - H[i + 1], ny = H[i - PX] - H[i + PX];
          const light1 = clamp(0.5 + (nx + ny) * 0.055 + leaf * 0.85);
          let col = light1 < 0.5 ? mixc(dark, mid, light1 * 2) : mixc(mid, light, (light1 - 0.5) * 2);
          if (leaf < -0.42) col = mixc(col, dark, 0.7); // просветы между листьями
          d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2];
          d[o + 3] = h < 1.5 ? 150 : 255;
        } else {
          // тень кроны на земле и танках
          const sx = x - 7, sy = y - 9;
          if (sx > 0 && sy > 0 && H[sy * PX + sx] > 0) { d[o + 3] = 120; }
        }
      }
    c.putImageData(img, 0, 0);
  }

  /** Лес в тёмном стиле: камень, поросший мхом, — объёмная масса с торцом и тенью. */
  private buildMoss() {
    const isTree = (x: number, y: number) => {
      const sx = x + fbm(x / 9, y / 9, 2) * 7, sy = y + fbm(x / 9 + 30, y / 9, 2) * 7;
      return this.at(Math.floor(sx / TP), Math.floor(sy / TP)) === Tile.Trees;
    };
    if (!this.tiles.includes(Tile.Trees)) { this.foliage.getContext("2d")!.clearRect(0, 0, PX, PX); return; }
    const M = new Uint8Array(PX * PX);
    for (let y = 0; y < PX; y++)
      for (let x = 0; x < PX; x++) if (isTree(x, y)) M[y * PX + x] = 1;
    const m = (x: number, y: number) => x >= 0 && y >= 0 && x < PX && y < PX && M[y * PX + x] === 1;
    const c = this.foliage.getContext("2d")!;
    const img = c.createImageData(PX, PX);
    const d = img.data;
    const mossD: RGB = [26, 36, 14], mossM: RGB = [64, 84, 28], mossL: RGB = [118, 136, 52];
    for (let y = 0; y < PX; y++)
      for (let x = 0; x < PX; x++) {
        const o = (y * PX + x) * 4;
        if (!m(x, y)) {
          if (m(x - 7, y - 9)) d[o + 3] = 150; // падающая тень
          continue;
        }
        // фактура мха и камня
        const fuzz = TEX.leaves ? lum(tex(TEX.leaves, x * 1.2, y * 1.2)) / 255 : 0.4;
        const lumpy = fbm(x / 7, y / 7, 3);
        let k = clamp(0.35 + lumpy * 0.8 + (fuzz - 0.38) * 1.6);
        let col = k < 0.5 ? mixc(mossD, mossM, k * 2) : mixc(mossM, mossL, (k - 0.5) * 2);
        const stone = fbm(x / 13 + 5, y / 13, 3);
        if (stone > 0.02) { // проглядывает камень
          const st: RGB = TEX.concrete ? scale3(tex(TEX.concrete, x, y), 0.85) : [110, 108, 100];
          const sl = lum(st);
          col = mixc(col, [sl, sl * 0.98, sl * 0.93], clamp((stone - 0.02) * 4) * 0.8);
        }
        // объём: свет сверху-слева, толстый торец снизу
        let f = 1;
        if (!m(x, y + 8)) f = 0.42 + (m(x, y + 4) ? 0.12 : 0);
        else if (!m(x, y - 3) || !m(x - 3, y)) f = 1.25;
        else if (!m(x + 3, y)) f = 0.7;
        col = scale3(col, f);
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
      }
    c.putImageData(img, 0, 0);
  }

  private buildWaterMask() {
    const c = this.waterMask.getContext("2d")!;
    const img = c.createImageData(PX, PX);
    let x0 = PX, y0 = PX, x1 = -1, y1 = -1;
    for (let i = 0; i < PX * PX; i++)
      if (this.waterPx[i]) {
        img.data[i * 4 + 3] = 255;
        const x = i % PX, y = (i / PX) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    c.putImageData(img, 0, 0);
    // с запасом на пену и выравниванием на чётные пиксели (кадры прибоя — в половинном разрешении)
    this.waterRect = x1 < 0 ? null : (() => {
      const ax = Math.max(0, (x0 - 8) & ~1), ay = Math.max(0, (y0 - 8) & ~1);
      return { x: ax, y: ay, w: Math.min(PX, x1 + 10) - ax, h: Math.min(PX, y1 + 10) - ay };
    })();
  }

  /** Обгоревшее пятно от взрыва. */
  scorch(x: number, y: number, r: number) {
    this.version++;
    const c = this.decals.getContext("2d")!;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(10,8,6,0.8)");
    g.addColorStop(0.5, "rgba(25,18,10,0.45)");
    g.addColorStop(1, "rgba(30,20,10,0)");
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(0,0,0,0.35)";
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2, dd = r * (0.3 + Math.random() * 0.8);
      c.beginPath(); c.arc(x + Math.cos(a) * dd, y + Math.sin(a) * dd, 1 + Math.random() * 2.5, 0, Math.PI * 2); c.fill();
    }
  }
}

function brickPixel(gx: number, gy: number): RGB {
  if (TEX.brick) {
    const f = 1.08 * (1 - Math.max(0, fbm(gx / 28, gy / 28, 2)) * 0.4); // копоть и потёки
    return scale3(tex(TEX.brick, gx, gy), f);
  }
  const bh = 8, bw = 16;
  const row = Math.floor(gy / bh);
  const off = (row & 1) * 8;
  const col = Math.floor((gx + off) / bw);
  const bx = (gx + off) % bw, by = gy % bh;
  const grain = fbm(gx / 2.2, gy / 2.2, 2) * 0.22 + (hash(gx, gy) - 0.5) * 0.14;
  if (bx < 2 || by < 2) {
    const m = 0.85 + grain + fbm(gx / 4, gy / 4, 2) * 0.2;
    const dark = bx === 0 || by === 0 ? 0.8 : 1;
    return [150 * m * dark, 140 * m * dark, 124 * m * dark];
  }
  const hb = hash(row, col, 3);
  let c: RGB = mixc([120, 44, 30], [172, 82, 52], hb);
  if (hb > 0.86) c = [92, 40, 30];
  if (hb < 0.08) c = [168, 104, 72];
  let f = 1 + grain;
  if (bx === 2 || by === 2) f *= 1.2;
  if (bx === bw - 1 || by === bh - 1) f *= 0.72;
  f *= 1 - Math.max(0, fbm(gx / 28, gy / 28, 2)) * 0.5; // потёки и копоть
  return [c[0] * f, c[1] * f, c[2] * f];
}

/** Шлифованная сталь: вертикальные штрихи, мягкие горизонтальные полосы блеска, яркий блик.
 *  Плита — во весь блок 2×2 клетки (как у камня), если весь блок стальной. */
function polishedSteelPixel(gx: number, gy: number, lx0: number, ly0: number, size: number, plate: number): RGB {
  const lx = lx0, ly = ly0;
  // вертикальные штрихи шлифовки: тонкие тёмные и светлые царапины разной длины
  const col = Math.floor(gx / 1.5);
  const streak = (hash(col, 0, 31) - 0.5) * 26 + (hash(col, Math.floor(gy / 9), 32) - 0.5) * 18
    + fbm(gx / 1.3, gy / 40, 2) * 14;
  // горизонтальные мягкие полосы отражения + одна резкая яркая полоса блика
  const ph = hash(plate, 1, 33) * 6.28;
  const v0 = ly / size;
  let v = 150 + 38 * Math.sin(v0 * Math.PI * 2.2 + ph) + 18 * Math.sin(v0 * Math.PI * 5.3 + ph * 1.7);
  const flareY = 0.15 + hash(plate, 2, 34) * 0.7, flareW = 0.018 + hash(plate, 3, 35) * 0.02;
  const fd = Math.abs(v0 - flareY - (lx / size - 0.5) * 0.06);
  v += Math.max(0, 1 - fd / flareW) * 85 * (0.55 + 0.45 * Math.sin(lx / size * Math.PI));
  v += streak;
  let c: RGB = [v * 0.97, v * 0.985, v * 1.02];
  // шов и фаска плиты, толстый торец снизу
  const e = Math.min(lx, ly, size - 1 - lx, size - 1 - ly);
  if (e < 1) return [28, 30, 34];
  if (size - 1 - ly < 7) c = scale3(c, 0.42 + (size - 1 - ly) * 0.04);
  else if (size - 1 - lx < 3) c = scale3(c, 0.66);
  else if (ly < 3 || lx < 3) c = scale3(c, 1.25);
  // небольшие заклёпки по углам
  for (const [rx, ry] of [[6, 6], [size - 7, 6], [6, size - 13], [size - 7, size - 13]]) {
    const dx = lx - rx, dy = ly - ry, dd = Math.hypot(dx, dy);
    if (dd < 2) {
      const nz = Math.sqrt(1 - (dd / 2) ** 2);
      const k = clamp((-dx - dy) / 2 * 0.5 + nz * 0.6);
      const sp = Math.pow(k, 10) * 150;
      c = [80 + k * 140 + sp, 84 + k * 142 + sp, 92 + k * 146 + sp];
    }
  }
  return c;
}

function steelPixel(gx: number, gy: number, lx: number, ly: number): RGB {
  const spec = 1 + 0.16 * Math.cos(((lx + ly) / (TP * 2)) * Math.PI * 2);
  let c: RGB;
  if (TEX.metal) {
    // рифлёная сталь: снимаем оливковый оттенок, оставляем рельеф и ржавчину
    const p = tex(TEX.metal, gx, gy);
    const l = lum(p);
    c = scale3(mixc(p, [l, l * 1.02, l * 1.08], 0.6), 1.75 * spec);
  } else {
    const v = (112 + fbm(gx / 40, gy / 0.8, 2) * 26 + (hash(gx, gy) - 0.5) * 10) * spec;
    c = [v * 0.95, v, v * 1.07];
  }
  if (lx < 1 || ly < 1 || lx > TP - 2 || ly > TP - 2) c = [40, 42, 46];
  else if (lx < 3 || ly < 3) c = scale3(c, 1.3);
  else if (lx > TP - 4 || ly > TP - 4) c = scale3(c, 0.68);
  for (const [rx, ry] of [[7, 7], [24, 7], [7, 24], [24, 24]]) {
    const dx = lx - rx, dy = ly - ry, dd = Math.hypot(dx, dy);
    if (dd < 2.8) {
      const nz = Math.sqrt(1 - (dd / 2.8) ** 2);
      const l = clamp((-dx - dy) / 2.8 * 0.45 + nz * 0.65);
      const s = Math.pow(l, 8) * 120;
      c = [70 + l * 120 + s, 74 + l * 120 + s, 80 + l * 124 + s];
    } else if (dd < 3.6) c = [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
  }
  if (!TEX.metal) {
    const rust = fbm(gx / 11 + 100, gy / 11, 3);
    if (rust > 0.22) c = mixc(c, [118, 66, 38], clamp((rust - 0.22) * 2.5) * 0.75);
  }
  return c;
}

// Вода в духе классических исторических стратегий: бирюзовое мелководье, глубокая синева, песок.
function waterPixel(gx: number, gy: number, d: number, ground: RGB): RGB {
  const n = fbm(gx / 46, gy / 46, 3), n2 = fbm(gx / 10, gy / 10, 2);
  if (!SHORE) {
    // вода без берега: ровная глубина, у кромки лишь мягкая тень — вода чуть ниже уровня земли
    const c = scale3(mixc([30, 86, 134], [18, 54, 104], 0.5 + n * 0.8), 0.95 + n2 * 0.08);
    return d < 6 ? scale3(c, 0.62 + d * 0.063) : c;
  }
  const deep: RGB = [18, 52, 102], mid: RGB = [28, 82, 130], shallow: RGB = [48, 122, 136];
  let c = d < 10 ? mixc(shallow, mid, smooth(1, 10, d)) : mixc(mid, deep, smooth(10, 30, d + n * 10));
  c = scale3(c, 0.93 + n * 0.16 + n2 * 0.05);
  if (d < 3) c = mixc(wetSand(ground), c, smooth(0.5, 3, d)); // кромка мокрого песка под водой
  return c;
}

function sand(ground: RGB): RGB {
  if (DARK_STYLE) { // тёмный каменный берег
    const n = 0.85 + (hash(Math.round(ground[0] * 7), Math.round(ground[2] * 13), 5) - 0.5) * 0.3;
    return [74 * n, 72 * n, 68 * n];
  }
  const l = clamp(lum(ground) / 100, 0.75, 1.2);
  return [214 * l, 190 * l, 140 * l];
}
const wetSand = (ground: RGB): RGB => scale3(sand(ground), 0.72);

function beachPixel(ground: RGB, d: number): RGB {
  const t = smooth(16, 4, d);
  let c = mixc(ground, sand(ground), t);
  if (d < 3) c = mixc(c, wetSand(ground), smooth(3, 0.5, d));
  return c;
}

function rubblePixel(gx: number, gy: number, c: RGB): RGB {
  const dark = 0.62 + fbm(gx / 6, gy / 6, 2) * 0.3;
  let out: RGB = [c[0] * dark, c[1] * dark * 0.95, c[2] * dark * 0.9];
  const cell = hash(gx >> 2, gy >> 2, 7);
  if (cell > 0.72) {
    const lx = gx & 3, ly = gy & 3;
    const f = lx === 0 || ly === 0 ? 1.2 : lx === 3 || ly === 3 ? 0.7 : 1;
    if (TEX.brick && cell <= 0.9) out = scale3(tex(TEX.brick, gx * 1.7 + 40, gy * 1.7), f * 1.1);
    else out = cell > 0.9 ? [150 * f, 140 * f, 124 * f] : [128 * f, 56 * f, 38 * f];
  }
  return out;
}

function padPixel(gx: number, gy: number, lx: number, ly: number, tx: number, ty: number): RGB {
  // бетонная площадка под базой
  const joint = (tx % 2 === 0 && lx === 0) || (ty % 2 === 0 && ly === 0);
  if (TEX.concrete) return scale3(tex(TEX.concrete, gx, gy), joint ? 0.55 : 1);
  const n = fbm(gx / 5, gy / 5, 3) * 0.18 + (hash(gx, gy) - 0.5) * 0.08;
  let v = 128 * (1 + n);
  if (joint) v *= 0.6;
  return [v, v * 0.98, v * 0.94];
}

// ---------- Анимированная рябь воды (бесшовный узор) ----------

export function makeRipplePattern(): HTMLCanvasElement {
  const S = 256;
  const c = canvas(S, S);
  const x2 = c.getContext("2d")!;
  const img = x2.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = fbm((x / S) * 6, (y / S) * 6, 3, 6);
      const ridge = Math.pow(1 - Math.abs(n) * 2.2, 7);
      const v = clamp(ridge) * 255;
      const o = (y * S + x) * 4;
      img.data[o] = 200; img.data[o + 1] = 230; img.data[o + 2] = 255; img.data[o + 3] = v;
    }
  x2.putImageData(img, 0, 0);
  return c;
}

/** Белые гребешки волн — бесшовный узор, который медленно плывёт по воде. */
export function makeWavePattern(seed: number): HTMLCanvasElement {
  const S = 256;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  x.lineCap = "round";
  for (let i = 0; i < 46; i++) {
    const px = hash(i, seed, 1) * S, py = hash(i, seed, 2) * S;
    const w = 3 + hash(i, seed, 3) * 6, h = 1.2 + hash(i, seed, 4) * 2;
    x.strokeStyle = `rgba(235,248,255,${0.45 + hash(i, seed, 5) * 0.4})`;
    x.lineWidth = 1 + hash(i, seed, 6) * 0.8;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        x.beginPath();
        x.moveTo(px + ox - w, py + oy);
        x.quadraticCurveTo(px + ox, py + oy - h * 2, px + ox + w, py + oy);
        x.stroke();
      }
  }
  return c;
}

// ---------- Танки ----------

export type TankStyle = "prerender" | "modern" | "rts" | "ww2" | "scifi";
export const TANK_STYLES: { id: TankStyle; name: string }[] = [
  { id: "prerender", name: "Пререндер 3/4 (RTS 2000-х)" },
  { id: "modern", name: "Современный (текущий)" },
  { id: "rts", name: "Классика RTS 90-х" },
  { id: "ww2", name: "Вторая мировая" },
  { id: "scifi", name: "Sci-fi на воздушной подушке" },
];
export interface TankLook { color: RGB; hull: "std" | "slim" | "heavy"; barrel: number; camo: boolean; style: TankStyle; enemy: boolean }

export const TANK_SPRITE_W = 64, TANK_SPRITE_H = 76, TANK_BODY_Y = 12; // корпус 64×64, ниже ствол

const tankCache = new Map<string, HTMLCanvasElement>();

export function tankSprite(look: TankLook, frame: number): HTMLCanvasElement {
  const key = `${look.color.join(",")}|${look.hull}|${look.barrel}|${look.camo}|${look.style}|${look.enemy}|${frame}`;
  let c = tankCache.get(key);
  if (!c) { c = renderTank(look, frame); tankCache.set(key, c); }
  return c;
}

function renderTank(look: TankLook, frame: number): HTMLCanvasElement {
  if (look.style !== "modern") return renderVectorTank(look, frame);
  const SS = 2; // рисуем в 2× и уменьшаем — сглаженные края
  const W = TANK_SPRITE_W * SS, Hh = TANK_SPRITE_H * SS;
  const big = canvas(W, Hh);
  const bctx = big.getContext("2d")!;
  const img = bctx.createImageData(W, Hh);
  const d = img.data;
  const L = [-0.45, -0.6, 0.66]; // направление света
  const hullW = look.hull === "slim" ? 15 : look.hull === "heavy" ? 19 : 17; // полуширина корпуса
  const trackW = look.hull === "heavy" ? 15 : 13;
  const turretR = look.hull === "heavy" ? 15.5 : look.hull === "slim" ? 11.5 : 13.5;
  const barrelHalf = look.hull === "heavy" ? 3.2 : 2.5;
  const turretCy = 36;
  const barrelTop = turretCy - turretR - look.barrel;

  for (let py = 0; py < Hh; py++)
    for (let px = 0; px < W; px++) {
      const x = px / SS + 0.25, yAll = py / SS + 0.25;
      const y = yAll - TANK_BODY_Y; // координаты корпуса 0..64
      let c: RGB | null = null;
      const n = fbm(x / 5 + look.color[0], y / 5, 2);
      // потёртости и грязь на броне — с фото бетона
      const grime = TEX.grime ? 0.7 + (lum(tex(TEX.grime, px * 1.4 + look.color[1] * 3, py * 1.4)) / 255) * 0.62 : 1;

      // башня
      const tdx = x - 32, tdy = y - turretCy, td = Math.hypot(tdx, tdy);
      if (td < turretR) {
        const nz = Math.sqrt(1 - (td / turretR) ** 2) * 0.9 + 0.1;
        const nx = tdx / turretR, ny = tdy / turretR;
        const lam = clamp(nx * L[0] + ny * L[1] + nz * L[2]);
        const spec = Math.pow(clamp(lam), 22) * 150;
        let base = look.color;
        if (look.camo && fbm(x / 7 + 3, y / 7, 2) > 0.12) base = [base[0] * 0.6, base[1] * 0.65, base[2] * 0.55];
        const f = (0.28 + lam * 0.95 + n * 0.12) * grime;
        c = [base[0] * f + spec, base[1] * f + spec, base[2] * f + spec];
        // люк
        const hd = Math.hypot(x - 37, y - 40);
        if (hd < 4.2) c = hd > 3.4 ? [c[0] * 0.45, c[1] * 0.45, c[2] * 0.45] : [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85];
        if (Math.abs(td - turretR + 0.6) < 0.7) c = [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55];
      }
      // ствол
      else if (y >= barrelTop && y < turretCy && Math.abs(x - 32) < barrelHalf + 1.2) {
        const muzzle = y < barrelTop + 6;
        const hw = barrelHalf + (muzzle ? 1.2 : 0);
        if (Math.abs(x - 32) < hw) {
          const tt = (x - 32) / hw;
          const nz = Math.sqrt(1 - tt * tt);
          const lam = clamp(tt * L[0] + nz * L[2]);
          const spec = Math.pow(lam, 18) * 140;
          const v = (muzzle ? 52 : 74) * (0.35 + lam * 1.05) + spec;
          c = [v * 0.97, v, v * 1.03];
          if (muzzle && (Math.floor(y - barrelTop) === 2)) c = [c[0] * 0.5, c[1] * 0.5, c[2] * 0.5];
        }
      }
      // корпус
      if (!c && y >= 3 && y < 61 && Math.abs(x - 32) < hullW) {
        const ax = Math.abs(x - 32);
        const chamfer = Math.min(y - 3, 61 - y);
        if (ax < hullW - Math.max(0, 4 - chamfer)) {
          let base = look.color;
          if (look.camo && fbm(x / 7 + 3, y / 7, 2) > 0.12) base = [base[0] * 0.6, base[1] * 0.65, base[2] * 0.55];
          let f = (0.62 + n * 0.14) * grime;
          const edge = Math.min(hullW - ax, y - 3, 61 - y);
          if (edge < 2.2) f *= x < 32 || y < 10 ? 1.35 : 0.55;
          if (y < 12) f *= 1.12; // лобовой лист
          if (y > 49 && y < 58 && ax < hullW - 4 && (Math.floor(y) % 3 === 0)) f *= 0.45; // решётка МТО
          if (Math.abs(y - 12) < 0.6 || Math.abs(y - 48) < 0.6) f *= 0.6; // швы
          c = [base[0] * f, base[1] * f, base[2] * f];
          // тень от башни на корпус
          const sd = Math.hypot(x - 32 - 3, y - turretCy - 4);
          if (sd < turretR + 1 && td >= turretR) c = [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55];
        }
      }
      // гусеницы
      if (!c && y >= 1 && y < 63 && (x < trackW || x >= 64 - trackW) && (x >= 0.5 && x < 63.5)) {
        const xt = x < 32 ? x : 64 - x;
        const link = (((y + frame * 2.2) % 5) + 5) % 5;
        let v = 38 + (link < 1.6 ? 32 : 0) + (hash(Math.floor(x * 2), Math.floor(y * 2), 5) - 0.5) * 10;
        v *= 0.7 + 0.45 * Math.sin((Math.PI * xt) / trackW);
        if (xt < 1.2 || xt > trackW - 0.8) v *= 0.5;
        if (y < 3 || y > 61) v *= 0.6;
        c = [v, v * 0.98, v * 0.95];
      }

      if (c) {
        const o = (py * W + px) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
  bctx.putImageData(img, 0, 0);
  const out = canvas(TANK_SPRITE_W, TANK_SPRITE_H);
  const octx = out.getContext("2d")!;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(big, 0, 0, TANK_SPRITE_W, TANK_SPRITE_H);
  return out;
}

export function enemyLook(etype: EnemyType, hp: number, style: TankStyle = "modern"): TankLook {
  switch (etype) {
    case "fast": return { color: [150, 146, 112], hull: "slim", barrel: 20, camo: false, style, enemy: true };
    case "power": return { color: [92, 98, 108], hull: "std", barrel: 31, camo: false, style, enemy: true };
    case "armor": {
      const col: RGB = hp >= 4 ? [84, 104, 70] : hp === 3 ? [150, 128, 70] : hp === 2 ? [140, 140, 136] : [104, 100, 96];
      return { color: col, hull: "heavy", barrel: 24, camo: true, style, enemy: true };
    }
    default: return { color: [148, 148, 142], hull: "std", barrel: 22, camo: false, style, enemy: true };
  }
}

export function playerLook(hex: string, level: number, style: TankStyle = "modern"): TankLook {
  return { color: hexToRgb(hex), hull: level >= 3 ? "heavy" : "std", barrel: 22 + level * 3, camo: false, style, enemy: false };
}

// ---------- Векторные стили танков ----------

let grimeCanvas: HTMLCanvasElement | null = null;
/** Накладывает фото-грязь на непрозрачную часть спрайта (умножением). */
function applyGrime(target: HTMLCanvasElement, strength: number) {
  if (!TEX.grime || strength <= 0) return;
  if (!grimeCanvas) {
    grimeCanvas = canvas(TEX.grime.s, TEX.grime.s);
    const g = grimeCanvas.getContext("2d")!;
    const img = g.createImageData(TEX.grime.s, TEX.grime.s);
    img.data.set(TEX.grime.d);
    g.putImageData(img, 0, 0);
  }
  const tmp = canvas(target.width, target.height);
  const t = tmp.getContext("2d")!;
  t.drawImage(target, 0, 0);
  t.globalCompositeOperation = "source-in";
  t.fillStyle = t.createPattern(grimeCanvas, "repeat")!;
  t.fillRect(0, 0, target.width, target.height);
  const c = target.getContext("2d")!;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = "multiply";
  c.globalAlpha = strength;
  c.drawImage(tmp, 0, 0);
  c.restore();
}

function renderVectorTank(look: TankLook, frame: number): HTMLCanvasElement {
  const SS = 2;
  const big = canvas(TANK_SPRITE_W * SS, TANK_SPRITE_H * SS);
  const x = big.getContext("2d")!;
  x.scale(SS, SS);
  x.translate(0, TANK_BODY_Y);
  drawVectorTank(x, { ...look, style: look.style as VectorLook["style"] }, frame);
  applyGrime(big, look.style === "ww2" ? 0.5 : look.style === "rts" ? 0.18 : 0.12);
  const out = canvas(TANK_SPRITE_W, TANK_SPRITE_H);
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(big, 0, 0, TANK_SPRITE_W, TANK_SPRITE_H);
  return out;
}

// ---------- Пререндер 3/4: свой спрайт на каждое направление ----------

export const TANK3D_SIZE = 40; // мировых пикселей по стороне спрайта
export const TANK3D_CY = 23; // где в спрайте центр клетки танка (танк «приподнят» над землёй)
const tank3dCache = new Map<string, HTMLCanvasElement>();

function look3d(look: TankLook): Look3d {
  if (look.enemy) {
    const body = look.color;
    return {
      body, team: [92, 26, 22], trim: scale3(body, 0.72),
      hull: look.hull, barrel: look.hull === "slim" ? 4.5 : look.barrel > 28 ? 8 : look.hull === "heavy" ? 6 : 5.5,
      twin: look.hull === "heavy",
    };
  }
  const level = Math.round((look.barrel - 22) / 3);
  return {
    body: [226, 218, 194], team: look.color, trim: [176, 166, 146],
    hull: look.hull, barrel: [5, 7.4, 7.8, 8.4][Math.max(0, Math.min(3, level))], twin: level >= 2,
  };
}

export function tankSprite3d(look: TankLook, dir: number, frame: number): HTMLCanvasElement {
  const key = `${look.color.join(",")}|${look.hull}|${look.barrel}|${look.enemy}|${dir}|${frame}`;
  let c = tank3dCache.get(key);
  if (c) return c;
  const RES = 7; // пикселей спрайта на мировой пиксель — чтобы не мылилось на Retina
  const SS = 1.5, px = TANK3D_SIZE * RES;
  const big = canvas(px * SS, px * SS);
  const x = big.getContext("2d")!;
  x.scale(RES * SS, RES * SS);
  x.translate(TANK3D_SIZE / 2, TANK3D_CY);
  drawTank3d(x, look3d(look), dir as 0 | 1 | 2 | 3, frame);
  applyGrime(big, 0.12);
  c = canvas(px, px);
  const o = c.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(big, 0, 0, px, px);
  tank3dCache.set(key, c);
  return c;
}

export const BONUS_TINT: RGB = [190, 40, 30];

// ---------- База (орёл) ----------

// База: тёмный железный орёл с красными акцентами в каменной рамке с утопленной нишей.
// Рисуется в 4× (координаты — в сетке 128) и уменьшается до 64.
export function eagleSprite(dead: boolean): HTMLCanvasElement {
  if (eagleImg) return eagleFromImage(eagleImg, dead);
  return eagleDrawn(dead);
}

/** Орёл из картинки-референса; для разрушенной базы — обугливаем и раскалываем. */
function eagleFromImage(img: HTMLImageElement, dead: boolean): HTMLCanvasElement {
  const S = 256;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, S, S);
  if (dead) {
    const d = x.getImageData(0, 0, S, S);
    for (let i = 0; i < d.data.length; i += 4) {
      const l = d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11;
      const n = 0.32 + hash((i / 4) % S, (i / 4 / S) | 0, 3) * 0.12;
      d.data[i] = l * n + 12; d.data[i + 1] = l * n * 0.92 + 8; d.data[i + 2] = l * n * 0.85 + 5;
    }
    x.putImageData(d, 0, 0);
    const sg = x.createRadialGradient(128, 132, 8, 128, 132, 128);
    sg.addColorStop(0, "rgba(0,0,0,0.6)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = sg; x.fillRect(0, 0, S, S);
    x.strokeStyle = "rgba(0,0,0,0.85)"; x.lineWidth = 3;
    x.beginPath(); x.moveTo(52, 40); x.lineTo(100, 96); x.lineTo(88, 160); x.lineTo(124, 236);
    x.moveTo(216, 72); x.lineTo(168, 124); x.lineTo(184, 184); x.stroke();
    x.fillStyle = "rgba(255,120,30,0.35)";
    x.beginPath(); x.arc(100, 96, 6, 0, Math.PI * 2); x.arc(168, 124, 5, 0, Math.PI * 2); x.fill();
  }
  const out = canvas(128, 128);
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(c, 0, 0, 128, 128);
  return out;
}

function eagleDrawn(dead: boolean): HTMLCanvasElement {
  const S = 256, K = 2;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;

  // каменный постамент
  const img = x.createImageData(S, S);
  for (let py = 0; py < S; py++)
    for (let px = 0; px < S; px++) {
      const o = (py * S + px) * 4;
      let col: RGB = TEX.concrete ? tex(TEX.concrete, px * 0.45, py * 0.45) : [120, 118, 112];
      const e = Math.min(px, py, S - 1 - px, S - 1 - py) / K;
      let f = 1;
      if (e < 7) f = px < 14 || py < 14 ? 1.35 - e * 0.04 : 0.55 + e * 0.05;
      if (e >= 10 && e < 12) f *= 0.72;
      col = scale3(col, f * 0.95);
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
  x.putImageData(img, 0, 0);
  x.scale(K, K);

  // «железо»: тёмный металл с холодными бликами
  const gold = (x0: number, y0: number, x1: number, y1: number) => {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "#9a9ea6"); g.addColorStop(0.3, "#50545b"); g.addColorStop(0.55, "#1f2024");
    g.addColorStop(0.75, "#5c6068"); g.addColorStop(1, "#111214");
    return g;
  };
  const INK = "#08080a";

  // ---------- утопленная тёмная ниша в каменной рамке ----------
  const shield = new Path2D("M22,22 L106,22 L106,106 L22,106 Z");
  x.fillStyle = "#121315"; x.fill(shield);
  const inset = x.createLinearGradient(22, 22, 106, 106);
  inset.addColorStop(0, "rgba(0,0,0,0.75)"); inset.addColorStop(0.18, "rgba(0,0,0,0)");
  inset.addColorStop(0.85, "rgba(255,255,255,0)"); inset.addColorStop(1, "rgba(255,255,255,0.12)");
  x.fillStyle = inset; x.fill(shield);
  x.save(); x.clip(shield);
  x.fillStyle = "rgba(255,255,255,0.025)"; // едва заметная фактура дна ниши
  for (let k = 0; k < 140; k++) { x.fillRect(22 + hash(k, 1, 4) * 84, 22 + hash(k, 2, 4) * 84, 1.2, 1.2); }
  x.restore();

  // ---------- орёл ----------
  x.save();
  x.translate(64, 67);
  x.scale(1.12, 1.12);

  const feather = (x0: number, y0: number, x1: number, y1: number, w: number, fill: string | CanvasGradient) => {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    const nx = (-dy / L) * w, ny = (dx / L) * w;
    const mx = x0 + dx * 0.55, my = y0 + dy * 0.55;
    const p = new Path2D();
    p.moveTo(x0, y0);
    p.quadraticCurveTo(mx + nx, my + ny, x1, y1);
    p.quadraticCurveTo(mx - nx, my - ny, x0, y0);
    x.fillStyle = fill; x.fill(p);
    x.strokeStyle = INK; x.lineWidth = 0.45; x.stroke(p);
    x.strokeStyle = "rgba(70,40,5,0.6)"; x.lineWidth = 0.3; // стержень пера
    x.beginPath(); x.moveTo(x0 + dx * 0.15, y0 + dy * 0.15); x.lineTo(x0 + dx * 0.9, y0 + dy * 0.9); x.stroke();
  };

  x.shadowColor = "rgba(0,0,0,0.8)"; x.shadowBlur = 3; x.shadowOffsetX = 1.5; x.shadowOffsetY = 2;
  const G = gold(-34, -34, 34, 34);

  // хвост веером
  for (const [tx, ty] of [[-9, 30], [-4.5, 32.5], [0, 33.5], [4.5, 32.5], [9, 30]]) feather(0, 13, tx, ty, 2.4, G);

  // маховые перья
  const primaries: [number, number][] = [[29, -34], [36, -30], [40, -24], [41, -17], [39, -10], [35, -4], [29, 0]];
  for (const sg of [-1, 1]) for (const [px, py] of primaries) feather(sg * 13, -6, sg * px, py, 2.6, G);
  x.shadowColor = "transparent";

  // кроющие перья крыла: основа и ряды «чешуек»
  for (const sg of [-1, 1]) {
    const w = new Path2D();
    w.moveTo(sg * 5, -12); w.quadraticCurveTo(sg * 14, -27, sg * 27, -27); w.quadraticCurveTo(sg * 26, -14, sg * 22, -4);
    w.quadraticCurveTo(sg * 14, 2, sg * 6, -2); w.closePath();
    x.fillStyle = G; x.fill(w);
    x.strokeStyle = INK; x.lineWidth = 0.55; x.stroke(w);
    x.save(); x.clip(w);
    x.strokeStyle = "rgba(160,166,176,0.35)"; x.lineWidth = 0.4;
    for (let r = 0; r < 5; r++)
      for (let k = 0; k < 7; k++) {
        const cx = sg * (8 + k * 2.8 + r * 1.2), cy = -20 + r * 4 + k * 0.4;
        x.beginPath(); x.arc(cx, cy, 1.6, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
      }
    x.restore();
    // перевязь с трилистником на конце
    x.strokeStyle = "#b01c26"; x.lineWidth = 1.5; x.lineCap = "round";
    x.beginPath(); x.moveTo(sg * 7, -15); x.quadraticCurveTo(sg * 16, -22, sg * 25, -21); x.stroke();
    x.strokeStyle = INK; x.lineWidth = 0.3;
    x.beginPath(); x.moveTo(sg * 7, -14); x.quadraticCurveTo(sg * 16, -21, sg * 25, -20); x.stroke();
    x.fillStyle = "#c8222c";
    for (const [ox, oy] of [[0, -1.6], [1.5, 0.6], [-1.5, 0.6]]) { x.beginPath(); x.arc(sg * 26.5 + ox, -21 + oy, 1.15, 0, Math.PI * 2); x.fill(); x.stroke(); }
  }

  // лапы с когтями
  for (const sg of [-1, 1]) {
    x.fillStyle = G; x.strokeStyle = INK; x.lineWidth = 0.45;
    const thigh = new Path2D();
    thigh.moveTo(sg * 3, 8); thigh.quadraticCurveTo(sg * 10, 9, sg * 11, 16); thigh.lineTo(sg * 6, 17); thigh.closePath();
    x.fill(thigh); x.stroke(thigh);
    x.strokeStyle = "#55585e"; x.lineWidth = 1.3;
    x.beginPath(); x.moveTo(sg * 9, 16); x.lineTo(sg * 13, 21); x.stroke();
    x.strokeStyle = "#2a1a04"; x.lineWidth = 0.7; x.lineCap = "round";
    for (const [ax, ay] of [[17, 20], [16, 24], [12, 25]]) {
      x.beginPath(); x.moveTo(sg * 13, 21); x.quadraticCurveTo(sg * (ax + 1), ay - 2, sg * ax, ay); x.stroke();
    }
  }

  // тело и чешуя на груди
  const body = new Path2D("M-7,-12 C-10,-4 -9,6 -5,13 L0,16 L5,13 C9,6 10,-4 7,-12 C5,-17 -5,-17 -7,-12 Z");
  x.fillStyle = G; x.fill(body); x.strokeStyle = INK; x.lineWidth = 0.6; x.stroke(body);
  x.save(); x.clip(body);
  x.strokeStyle = "rgba(170,176,186,0.3)"; x.lineWidth = 0.35;
  for (let r = 0; r < 9; r++)
    for (let k = -3; k <= 3; k++) {
      const cx = k * 2.6 + (r % 2) * 1.3, cy = -10 + r * 2.8;
      x.beginPath(); x.arc(cx, cy, 1.5, 0.1 * Math.PI, 0.9 * Math.PI); x.stroke();
    }
  x.restore();

  // голова: клюв, язык, глаз
  const head = new Path2D("M-1,-13 C0,-20 -3,-25 -7.5,-25 C-11.5,-25 -13.5,-22 -14,-20 L-15,-19 C-12,-16 -9,-14.5 -6,-14.5 C-4,-12.5 -2,-12 -1,-13 Z");
  x.fillStyle = G; x.fill(head); x.strokeStyle = INK; x.lineWidth = 0.55; x.stroke(head);
  const beak = new Path2D("M-13.6,-21.5 C-16.5,-22 -19.5,-21 -20.5,-18.5 C-19,-19.4 -17.5,-19 -16.6,-18.2 L-15,-18.8 C-14.6,-19.6 -14,-20.4 -13.6,-21.5 Z");
  x.fillStyle = "#a0202a"; x.fill(beak); x.stroke(beak);
  x.fillStyle = "#c81e28";
  x.beginPath(); x.moveTo(-15.6, -18.6); x.quadraticCurveTo(-18, -17.4, -19.5, -16.2); x.quadraticCurveTo(-17.4, -17.8, -15.2, -18); x.fill();
  x.strokeStyle = "rgba(170,176,186,0.35)"; x.lineWidth = 0.3;
  for (let k = 0; k < 4; k++) { x.beginPath(); x.moveTo(-3 - k * 1.6, -14); x.quadraticCurveTo(-4 - k * 1.6, -18, -2 - k * 1.8, -22); x.stroke(); }
  x.save();
  x.shadowColor = "rgba(255,40,40,0.9)"; x.shadowBlur = 3;
  x.fillStyle = "#ff2a2a"; x.beginPath(); x.arc(-10, -20.6, 1.25, 0, Math.PI * 2); x.fill();
  x.restore();
  x.fillStyle = "#ffd0c0"; x.beginPath(); x.arc(-10.4, -21, 0.35, 0, Math.PI * 2); x.fill();
  // красная метка на груди
  x.fillStyle = "#b01c26";
  x.beginPath(); x.moveTo(0, -6); x.lineTo(3, -2); x.lineTo(0, 3); x.lineTo(-3, -2); x.closePath(); x.fill();
  x.strokeStyle = INK; x.lineWidth = 0.4; x.stroke();
  x.strokeStyle = INK; x.lineWidth = 0.5; x.beginPath(); x.moveTo(-12, -22.4); x.quadraticCurveTo(-10, -23.3, -8.2, -22.2); x.stroke();

  // блик по всему орлу
  x.globalCompositeOperation = "lighter";
  const hl = x.createRadialGradient(-10, -18, 0, -10, -18, 30);
  hl.addColorStop(0, "rgba(200,215,235,0.22)"); hl.addColorStop(1, "rgba(200,215,235,0)");
  x.fillStyle = hl; x.fillRect(-45, -40, 90, 80);
  x.globalCompositeOperation = "source-over";
  x.restore();

  // кромка ниши
  x.lineWidth = 1.2; x.strokeStyle = "rgba(0,0,0,0.85)"; x.stroke(shield);

  x.setTransform(1, 0, 0, 1, 0, 0);
  if (dead) {
    // обугленный и расколотый
    const d = x.getImageData(0, 0, S, S);
    for (let i = 0; i < d.data.length; i += 4) {
      const l = d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11;
      const n = 0.35 + hash((i / 4) % S, (i / 4 / S) | 0, 3) * 0.12;
      d.data[i] = l * n + 12; d.data[i + 1] = l * n * 0.92 + 8; d.data[i + 2] = l * n * 0.85 + 5;
    }
    x.putImageData(d, 0, 0);
    x.scale(K, K);
    const sg = x.createRadialGradient(64, 66, 4, 64, 66, 64);
    sg.addColorStop(0, "rgba(0,0,0,0.65)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = sg; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = "rgba(0,0,0,0.85)"; x.lineWidth = 1.6;
    x.beginPath(); x.moveTo(26, 20); x.lineTo(50, 48); x.lineTo(44, 80); x.lineTo(62, 118);
    x.moveTo(108, 36); x.lineTo(84, 62); x.lineTo(92, 92); x.stroke();
    x.fillStyle = "rgba(255,120,30,0.35)";
    x.beginPath(); x.arc(50, 48, 3, 0, Math.PI * 2); x.arc(84, 62, 2.5, 0, Math.PI * 2); x.fill();
  }

  // уменьшаем ступенями (256 → 128 → 64), чтобы мелкие детали не рябили
  // 256 → 128: хватает для чёткой базы на экранах высокой плотности
  const out = canvas(128, 128);
  const o = out.getContext("2d")!;
  o.imageSmoothingQuality = "high";
  o.drawImage(c, 0, 0, 128, 128);
  return out;
}

// ---------- Бонусы ----------

const bonusCache = new Map<BonusType, HTMLCanvasElement>();

export function bonusSprite(type: BonusType): HTMLCanvasElement {
  let c = bonusCache.get(type);
  if (c) return c;
  const S = 64;
  c = canvas(S, S);
  const x = c.getContext("2d")!;
  // металлическая пластина
  x.save();
  x.shadowColor = "rgba(0,0,0,0.6)"; x.shadowBlur = 5; x.shadowOffsetX = 2; x.shadowOffsetY = 3;
  const pg = x.createLinearGradient(0, 0, S, S);
  pg.addColorStop(0, "#d9dde2"); pg.addColorStop(0.45, "#8d949c"); pg.addColorStop(0.55, "#6f767e"); pg.addColorStop(1, "#3c4147");
  x.fillStyle = pg;
  roundRect(x, 4, 4, 56, 56, 9); x.fill();
  x.restore();
  const ig = x.createLinearGradient(0, 8, 0, 56);
  ig.addColorStop(0, "#2a2f35"); ig.addColorStop(1, "#14171a");
  x.fillStyle = ig;
  roundRect(x, 9, 9, 46, 46, 6); x.fill();
  x.translate(32, 32);

  const metal = (a: string, b: string, cc: string) => {
    const g = x.createLinearGradient(-16, -16, 16, 16);
    g.addColorStop(0, a); g.addColorStop(0.5, b); g.addColorStop(1, cc);
    return g;
  };

  switch (type) {
    case "star": {
      x.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 7.5 : 18, a = (i * Math.PI) / 5 - Math.PI / 2;
        x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      x.closePath();
      x.fillStyle = metal("#fff6c0", "#f0bb2a", "#9a6a0a"); x.fill();
      x.strokeStyle = "#5a3c05"; x.lineWidth = 1.2; x.stroke();
      break;
    }
    case "grenade": {
      x.fillStyle = metal("#9aa86c", "#4f5a2c", "#262d12");
      x.beginPath(); x.ellipse(0, 4, 12, 14, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = "rgba(0,0,0,0.45)"; x.lineWidth = 1.3;
      for (const k of [-6, 0, 6]) { x.beginPath(); x.moveTo(k * 1.6 - 1, -9); x.lineTo(k * 1.6 - 1, 17); x.stroke(); }
      for (const k of [-3, 4, 11]) { x.beginPath(); x.moveTo(-12, k); x.lineTo(12, k); x.stroke(); }
      x.fillStyle = metal("#e5e8eb", "#9aa0a7", "#50555b");
      x.fillRect(-5, -15, 10, 6);
      x.beginPath(); x.moveTo(4, -14); x.quadraticCurveTo(14, -16, 11, -4); x.lineWidth = 2.4; x.strokeStyle = "#b9bec4"; x.stroke();
      x.beginPath(); x.arc(-7, -15, 3.5, 0, Math.PI * 2); x.lineWidth = 1.6; x.strokeStyle = "#d0d4d8"; x.stroke();
      break;
    }
    case "helmet": {
      x.fillStyle = metal("#a7b07a", "#5c6634", "#2a3014");
      x.beginPath(); x.arc(0, 4, 16, Math.PI, 0); x.lineTo(19, 8); x.lineTo(-19, 8); x.closePath(); x.fill();
      x.strokeStyle = "#1c2009"; x.lineWidth = 1.2; x.stroke();
      x.fillStyle = "rgba(255,255,255,0.25)";
      x.beginPath(); x.ellipse(-6, -5, 5, 3, -0.6, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#c8232b";
      x.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 2 : 4.6, a = (i * Math.PI) / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, -2 + Math.sin(a) * r); }
      x.fill();
      break;
    }
    case "shovel": {
      x.rotate(-Math.PI / 4);
      x.fillStyle = metal("#c48d55", "#8a5a2c", "#4e3016");
      x.fillRect(-2, -20, 4, 24);
      x.fillStyle = "#3a2a18"; x.fillRect(-5, -22, 10, 3);
      x.fillStyle = metal("#eef1f4", "#9ba2aa", "#4c5258");
      x.beginPath(); x.moveTo(-8, 4); x.lineTo(8, 4); x.lineTo(7, 14); x.quadraticCurveTo(0, 22, -7, 14); x.closePath(); x.fill();
      x.strokeStyle = "#2a2e33"; x.lineWidth = 1; x.stroke();
      break;
    }
    case "clock": {
      x.fillStyle = metal("#fff0b0", "#d9a531", "#7a5310");
      x.beginPath(); x.arc(0, 2, 18, 0, Math.PI * 2); x.fill();
      const fg = x.createRadialGradient(-4, -3, 1, 0, 2, 15);
      fg.addColorStop(0, "#ffffff"); fg.addColorStop(1, "#c9ccd0");
      x.fillStyle = fg;
      x.beginPath(); x.arc(0, 2, 14, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#222";
      for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; x.fillRect(Math.cos(a) * 11.5 - 0.8, 2 + Math.sin(a) * 11.5 - 0.8, 1.6, 1.6); }
      x.strokeStyle = "#111"; x.lineCap = "round";
      x.lineWidth = 2.2; x.beginPath(); x.moveTo(0, 2); x.lineTo(0, -7); x.stroke();
      x.lineWidth = 1.6; x.beginPath(); x.moveTo(0, 2); x.lineTo(7, 5); x.stroke();
      x.fillStyle = metal("#fff0b0", "#d9a531", "#7a5310");
      x.fillRect(-3, -20, 6, 4);
      break;
    }
    case "tank": {
      x.fillStyle = "#1d1f21";
      x.fillRect(-15, -12, 7, 26); x.fillRect(8, -12, 7, 26);
      x.fillStyle = metal("#a8c07a", "#5a7a34", "#2c3d16");
      x.fillRect(-9, -10, 18, 23);
      x.fillStyle = "#3a4048"; x.fillRect(-1.8, -22, 3.6, 14);
      x.fillStyle = metal("#c0d890", "#6a8c3c", "#34481a");
      x.beginPath(); x.arc(0, 2, 7.5, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#fff"; x.font = "bold 11px sans-serif"; x.textAlign = "center";
      x.fillText("+1", 0, 25);
      break;
    }
  }
  bonusCache.set(type, c);
  return c;
}

function roundRect(x: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath();
  x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
  x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

// ---------- Частицы ----------

/** Мягкий клуб дыма/огня с неровными краями. */
export function puffSprite(kind: "smoke" | "fire" | "dust", seed: number): HTMLCanvasElement {
  const S = 64;
  const c = canvas(S, S);
  const x = c.getContext("2d")!;
  const img = x.createImageData(S, S);
  for (let py = 0; py < S; py++)
    for (let px = 0; px < S; px++) {
      const dx = (px - 32) / 32, dy = (py - 32) / 32;
      const r = Math.hypot(dx, dy);
      const n = fbm(px / 9 + seed * 17, py / 9, 4);
      const a = clamp((1 - r * (1.05 - n * 0.7)) * 1.6) * clamp(1 - r);
      const o = (py * S + px) * 4;
      if (kind === "smoke") {
        const v = 90 + n * 70;
        img.data[o] = v; img.data[o + 1] = v * 0.97; img.data[o + 2] = v * 0.93; img.data[o + 3] = a * 220;
      } else if (kind === "dust") {
        const v = 0.85 + n * 0.4;
        img.data[o] = 150 * v; img.data[o + 1] = 126 * v; img.data[o + 2] = 94 * v; img.data[o + 3] = a * 200;
      } else {
        const heat = clamp(1 - r * 1.3 + n * 0.5);
        img.data[o] = 255; img.data[o + 1] = 90 + heat * 165; img.data[o + 2] = 20 + Math.pow(heat, 3) * 200; img.data[o + 3] = a * 255;
      }
    }
  x.putImageData(img, 0, 0);
  return c;
}

/** Кусок фототекстуры для демонстрационных сцен (в пикселях поля). */
export function photoPatch(name: "grass" | "brick", w: number, h: number, ox = 0, oy = 0): HTMLCanvasElement {
  const c = canvas(w, h);
  const x = c.getContext("2d")!;
  const img = x.createImageData(w, h);
  const t = TEX[name];
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      let col: RGB = t ? tex(t, px + ox, py + oy) : name === "grass" ? [96, 112, 52] : [150, 64, 44];
      if (name === "brick") {
        if (py < 3 || px < 3) col = scale3(col, 1.25);
        if (py > h - 5 || px > w - 4) col = scale3(col, 0.6);
      }
      const o = (py * w + px) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
  x.putImageData(img, 0, 0);
  return c;
}
