// Процедурный генератор карты в «блоках» (блок = 2×2 клетки = размер танка).
// Карта несимметрична: препятствия и лабиринты разбрасываются случайно по всей площади. Сверху — точки появления врагов,
// снизу по центру — база, по бокам от неё — точки появления игроков.

export enum T {
  Empty = 0,
  Brick = 1,
  Steel = 2,
  Water = 3,
  Trees = 4,
  Stone = 7, // совпадает с Tile.Stone в game.ts
}

export const BLOCKS = 20; // 20×20 блоков = 40×40 клеток
export const DENSITY = 6; // во сколько раз больше препятствий, чем в базовой карте
export const MIN_PATHS = 3; // минимум непересекающихся проходов от врагов к базе
export const HARD = 2.5; // дополнительный множитель для непреодолимых препятствий (сталь и вода)

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Свободные зоны: появление врагов, подступы к базе, появление игроков (карта несимметрична — проверяем обе стороны). */
function reserved(x: number, y: number): boolean {
  const rx = x < BLOCKS / 2 ? x : BLOCKS - 1 - x; // зоны сами по себе симметричны
  if (y <= 1 && (rx <= 1 || rx >= 9)) return true; // враги: углы и центр
  if (y >= 16 && rx >= 8) return true; // подступы к базе
  if (y >= 17 && (rx === 7 || rx === 4)) return true; // игроки
  return false;
}

export function generateBlocks(seed: number): number[] {
  // если плотная карта получается непроходимой — понемногу снижаем плотность
  for (let density = DENSITY; density >= 1; density -= 0.5)
    for (let attempt = 0; attempt < 80; attempt++) {
      const blocks = tryGenerate(seed + attempt * 7919, density);
      if (connected(blocks) && pathsToBase(blocks, MIN_PATHS) >= MIN_PATHS) return blocks;
    }
  return new Array(BLOCKS * BLOCKS).fill(T.Empty);
}

function tryGenerate(seed: number, density: number): number[] {
  const rnd = mulberry32(seed);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  // карта целиком, без зеркала — поэтому всего вдвое больше, чем было на половину
  const many = (a: number, b: number) => Math.round(ri(a, b) * density * 2);
  const N = BLOCKS;
  const map = new Array<number>(N * N).fill(T.Empty);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;
  const ok = (x: number, y: number) => inside(x, y) && !reserved(x, y);
  const get = (x: number, y: number) => (inside(x, y) ? map[y * N + x] : -1);
  const set = (x: number, y: number, t: T) => { if (ok(x, y)) map[y * N + x] = t; };
  const walk = (x: number, y: number, len: number, t: T, onlyEmpty: boolean) => {
    for (let s = 0; s < len; s++) {
      if (!onlyEmpty || get(x, y) === T.Empty) set(x, y, t);
      if (rnd() < 0.5) x += rnd() < 0.5 ? -1 : 1; else y += rnd() < 0.5 ? -1 : 1;
    }
  };

  // плотность непреодолимых растёт вместе с общей (и так же снижается, если карта вышла непроходимой)
  const hard = HARD * density / DENSITY;
  for (let i = Math.round(density * hard * 2); i > 0; i--) if (rnd() < 0.6) walk(ri(0, N - 1), ri(4, 14), ri(3, 6), T.Water, false);
  for (let i = many(2, 4); i > 0; i--) walk(ri(0, N - 1), ri(2, 15), ri(3, 7), T.Trees, true);

  // кирпичные колонны и стенки
  for (let i = many(3, 5); i > 0; i--) {
    const x = ri(0, N - 1), y = ri(2, 11), len = ri(3, 6);
    for (let s = 0; s < len; s++) if (get(x, y + s) !== T.Water) set(x, y + s, T.Brick);
  }
  for (let i = many(3, 5); i > 0; i--) {
    const x = ri(0, N - 2), y = ri(2, 15), len = ri(2, 4);
    for (let s = 0; s < len; s++) if (get(x + s, y) !== T.Water) set(x + s, y, T.Brick);
  }
  // непреодолимое: блоки и короткие стены из камня или стали в случайных местах
  const hardMat = () => (rnd() < 0.5 ? T.Stone : T.Steel);
  for (let i = Math.round(many(2, 4) * hard); i > 0; i--) {
    const x = ri(0, N - 1), y = ri(3, 14), mat = hardMat();
    if (get(x, y) !== T.Water) set(x, y, mat);
    if (rnd() < 0.4 && get(x + 1, y) !== T.Water) set(x + 1, y, mat);
  }
  for (let i = Math.round(ri(1, 2) * density * hard); i > 0; i--) {
    const x = ri(0, N - 2), y = ri(3, 14), len = ri(2, 4), horiz = rnd() < 0.5, mat = hardMat();
    for (let s = 0; s < len; s++) {
      const wx = horiz ? x + s : x, wy = horiz ? y : y + s;
      if (get(wx, wy) !== T.Water) set(wx, wy, mat);
    }
  }

  // лабиринты: случайный обход в глубину по ячейкам, стены — сталь и кирпич
  for (let m = ri(2, 4); m > 0; m--) carveMaze(ri(3, 5), ri(3, 5));

  return map;

  function carveMaze(cw: number, ch: number) {
    const W = cw * 2 + 1, H = ch * 2 + 1; // размер в блоках: ячейки на нечётных местах
    const ox = ri(0, N - W), oy = ri(2, Math.max(2, 15 - H));
    const hardShare = 0.45 + rnd() * 0.35; // доля непреодолимых стен — у каждого лабиринта своя
    const hardWall = rnd() < 0.5 ? T.Stone : T.Steel; // лабиринт каменный или стальной
    const wall = () => (rnd() < hardShare ? hardWall : T.Brick);
    // сначала всё — стены
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(ox + x, oy + y, wall());
    const seen = new Uint8Array(cw * ch);
    const open = (cx: number, cy: number) => set(ox + cx * 2 + 1, oy + cy * 2 + 1, T.Empty);
    const stack: [number, number][] = [[ri(0, cw - 1), ri(0, ch - 1)]];
    seen[stack[0][1] * cw + stack[0][0]] = 1;
    open(stack[0][0], stack[0][1]);
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const next = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dx, dy]) => [cx + dx, cy + dy])
        .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < cw && ny < ch && !seen[ny * cw + nx]);
      if (!next.length) { stack.pop(); continue; }
      const [nx, ny] = next[ri(0, next.length - 1)];
      seen[ny * cw + nx] = 1;
      set(ox + cx + nx + 1, oy + cy + ny + 1, T.Empty); // убираем стену между ячейками
      open(nx, ny);
      stack.push([nx, ny]);
    }
    // часть тупиков соединяем петлями, чтобы враги не застревали
    for (let k = Math.round(cw * ch * 0.25); k > 0; k--) {
      const x = ri(1, W - 2), y = ri(1, H - 2);
      if ((x + y) % 2 === 1) set(ox + x, oy + y, T.Empty);
    }
    // входы с разных сторон
    for (let k = ri(2, 4); k > 0; k--) {
      const side = ri(0, 3);
      const c = side < 2 ? ri(0, cw - 1) * 2 + 1 : ri(0, ch - 1) * 2 + 1;
      if (side === 0) set(ox + c, oy, T.Empty);
      else if (side === 1) set(ox + c, oy + H - 1, T.Empty);
      else if (side === 2) set(ox, oy + c, T.Empty);
      else set(ox + W - 1, oy + c, T.Empty);
    }
  }
}

// Враги должны доезжать до базы и игроков (кирпич можно прострелить, сталь и воду — нет).
function connected(blocks: number[]): boolean {
  const N = BLOCKS;
  const passable = (i: number) => blocks[i] !== T.Steel && blocks[i] !== T.Stone && blocks[i] !== T.Water;
  const seen = new Uint8Array(N * N);
  const stack = [0];
  seen[0] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = ny * N + nx;
      if (!seen[n] && passable(n)) { seen[n] = 1; stack.push(n); }
    }
  }
  const must = [[9, 0], [19, 0], [7, 19], [12, 19], [4, 19], [15, 19], [9, 16], [10, 16]];
  return must.every(([x, y]) => seen[y * N + x]);
}

/**
 * Сколько непересекающихся путей ведёт от зон появления врагов к подступам базы
 * (считаем не больше limit). Пути не делят ни одной клетки, поэтому один перекрытый
 * проход не отрезает остальные. Кирпич и мох проходимы, сталь, камень и вода — нет.
 * Это максимальный поток в графе, где у каждой клетки пропускная способность 1.
 */
export function pathsToBase(blocks: number[], limit: number): number {
  const N = BLOCKS, NN = N * N, BIG = 1 << 20;
  const passable = (i: number) => blocks[i] !== T.Steel && blocks[i] !== T.Stone && blocks[i] !== T.Water;
  const isSource = (x: number, y: number) => y <= 1 && reserved(x, y); // зоны появления врагов
  const isSink = (x: number, y: number) => y >= 16 && reserved(x, y) && x >= 8 && x <= 11; // подступы к базе
  // вершины: вход клетки i, выход клетки i + NN, исток 2NN, сток 2NN + 1
  const S = 2 * NN, Tn = 2 * NN + 1;
  const head = new Int32Array(2 * NN + 2).fill(-1);
  const to: number[] = [], cap: number[] = [], next: number[] = [];
  const edge = (a: number, b: number, c: number) => {
    to.push(b); cap.push(c); next.push(head[a]); head[a] = to.length - 1;
    to.push(a); cap.push(0); next.push(head[b]); head[b] = to.length - 1;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!passable(i)) continue;
      const special = isSource(x, y) || isSink(x, y);
      edge(i, i + NN, special ? BIG : 1);
      if (isSource(x, y)) edge(S, i, BIG);
      if (isSink(x, y)) edge(i + NN, Tn, BIG);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const n = ny * N + nx;
        if (passable(n)) edge(i + NN, n, BIG);
      }
    }
  let flow = 0;
  const prevEdge = new Int32Array(2 * NN + 2);
  while (flow < limit) {
    prevEdge.fill(-1);
    const queue = [S];
    let found = false;
    for (let q = 0; q < queue.length && !found; q++) {
      const u = queue[q];
      for (let e = head[u]; e !== -1; e = next[e]) {
        const v = to[e];
        if (cap[e] > 0 && prevEdge[v] === -1 && v !== S) {
          prevEdge[v] = e;
          if (v === Tn) { found = true; break; }
          queue.push(v);
        }
      }
    }
    if (!found) break;
    for (let v = Tn; v !== S; v = to[prevEdge[v] ^ 1]) { cap[prevEdge[v]] -= 1; cap[prevEdge[v] ^ 1] += 1; }
    flow++;
  }
  return flow;
}
