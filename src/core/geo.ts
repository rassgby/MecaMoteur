/**
 * Noyau de géométrie, sans dépendance à Babylon.
 *
 * Les pièces sont décrites en millimètres, dans le repère de la machine, à partir de
 * profils 2D (extrusion percée, tournage) et de tubes. Le sens des triangles n'a pas
 * d'importance ici : `fixWinding` les oriente d'après les normales avant l'affichage.
 */
export type P2 = [number, number];
export type P3 = [number, number, number];

const TAU = Math.PI * 2;
export const deg = (d: number) => (d * Math.PI) / 180;

export interface ExtrudeOptions {
  holes?: P2[][];
  /** Chanfrein des arêtes de bout, en mm. */
  bevel?: number;
  /** Angle (degrés) sous lequel deux facettes voisines sont lissées. */
  smooth?: number;
}

export class Geo {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  /** true : conserver les UV fournis au lieu de la projection automatique. */
  keepUV = false;

  get vertexCount() {
    return this.pos.length / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  add(...others: Geo[]): this {
    for (const g of others) {
      const base = this.vertexCount;
      for (const v of g.pos) this.pos.push(v);
      for (const v of g.nor) this.nor.push(v);
      for (const v of g.uv) this.uv.push(v);
      for (const i of g.idx) this.idx.push(i + base);
      if (g.keepUV) this.keepUV = true;
    }
    return this;
  }

  clone(): Geo {
    const g = new Geo();
    g.pos = this.pos.slice();
    g.nor = this.nor.slice();
    g.uv = this.uv.slice();
    g.idx = this.idx.slice();
    g.keepUV = this.keepUV;
    return g;
  }

  /** Applique une transformation linéaire orthogonale (rotation ou symétrie) puis une translation. */
  private map(f: (x: number, y: number, z: number) => P3, t: P3 = [0, 0, 0]): this {
    for (let i = 0; i < this.pos.length; i += 3) {
      const p = f(this.pos[i], this.pos[i + 1], this.pos[i + 2]);
      const n = f(this.nor[i], this.nor[i + 1], this.nor[i + 2]);
      for (let k = 0; k < 3; k++) {
        this.pos[i + k] = p[k] + t[k];
        this.nor[i + k] = n[k];
      }
    }
    return this;
  }

  move(x: number, y: number, z: number): this {
    return this.map((a, b, c) => [a, b, c], [0, 0, 0]).shift(x, y, z);
  }

  private shift(x: number, y: number, z: number): this {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] += x;
      this.pos[i + 1] += y;
      this.pos[i + 2] += z;
    }
    return this;
  }

  /** Mêmes conventions de signe que Babylon (repère main gauche). */
  rotX(a: number): this {
    const c = Math.cos(a), s = Math.sin(a);
    return this.map((x, y, z) => [x, y * c - z * s, y * s + z * c]);
  }
  rotY(a: number): this {
    const c = Math.cos(a), s = Math.sin(a);
    return this.map((x, y, z) => [x * c + z * s, y, -x * s + z * c]);
  }
  rotZ(a: number): this {
    const c = Math.cos(a), s = Math.sin(a);
    return this.map((x, y, z) => [x * c - y * s, x * s + y * c, z]);
  }

  mirrorX(): this {
    return this.map((x, y, z) => [-x, y, z]);
  }
  mirrorZ(): this {
    return this.map((x, y, z) => [x, y, -z]);
  }
  swapXZ(): this {
    return this.map((x, y, z) => [z, y, x]);
  }
  swapYZ(): this {
    return this.map((x, y, z) => [x, z, y]);
  }
  swapXY(): this {
    return this.map((x, y, z) => [y, x, z]);
  }

  scale(sx: number, sy: number, sz: number): this {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] *= sx;
      this.pos[i + 1] *= sy;
      this.pos[i + 2] *= sz;
      const nx = this.nor[i] / sx, ny = this.nor[i + 1] / sy, nz = this.nor[i + 2] / sz;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.nor[i] = nx / l;
      this.nor[i + 1] = ny / l;
      this.nor[i + 2] = nz / l;
    }
    return this;
  }

  /** Oriente l'axe Y local vers `dir`, puis place l'origine en `at`. */
  orient(at: P3, dir: P3): this {
    const l = Math.hypot(...dir) || 1;
    const y: P3 = [dir[0] / l, dir[1] / l, dir[2] / l];
    const ref: P3 = Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    let x = sub3(ref, scale3(y, dot3(ref, y)));
    x = scale3(x, 1 / Math.hypot(...x));
    const z = cross3(x, y);
    return this.map(
      (a, b, c) => [
        a * x[0] + b * y[0] + c * z[0],
        a * x[1] + b * y[1] + c * z[1],
        a * x[2] + b * y[2] + c * z[2],
      ],
      [0, 0, 0],
    ).shift(...at);
  }

  /** Sépare les triangles en deux géométries selon un critère sur leur centre et leur normale. */
  split(test: (cx: number, cy: number, cz: number, nx: number, ny: number, nz: number) => boolean): [Geo, Geo] {
    const yes = new Geo(), no = new Geo();
    for (let t = 0; t < this.idx.length; t += 3) {
      const [a, b, c] = [this.idx[t], this.idx[t + 1], this.idx[t + 2]];
      const m = (arr: number[], k: number) => (arr[3 * a + k] + arr[3 * b + k] + arr[3 * c + k]) / 3;
      const g = test(m(this.pos, 0), m(this.pos, 1), m(this.pos, 2), m(this.nor, 0), m(this.nor, 1), m(this.nor, 2)) ? yes : no;
      for (const i of [a, b, c]) {
        g.idx.push(
          g.vert(
            this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2],
            this.nor[3 * i], this.nor[3 * i + 1], this.nor[3 * i + 2],
            this.uv[2 * i], this.uv[2 * i + 1],
          ),
        );
      }
    }
    return [yes, no];
  }

  /** Babylon affiche les faces dont (b-a)×(c-a) s'oppose à la normale. */
  fixWinding(): this {
    const { pos: p, nor: n, idx } = this;
    for (let t = 0; t < idx.length; t += 3) {
      const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2];
      const u: P3 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
      const v: P3 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const f = cross3(u, v);
      const s = f[0] * (n[a] + n[b] + n[c]) + f[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + f[2] * (n[a + 2] + n[b + 2] + n[c + 2]);
      if (s > 0) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
    }
    return this;
  }

  /** Projection UV cubique : 1 unité de texture = `size` mm. */
  boxUV(size = 100): this {
    if (this.keepUV) return this;
    for (let i = 0, j = 0; i < this.pos.length; i += 3, j += 2) {
      const ax = Math.abs(this.nor[i]), ay = Math.abs(this.nor[i + 1]), az = Math.abs(this.nor[i + 2]);
      const [x, y, z] = [this.pos[i] / size, this.pos[i + 1] / size, this.pos[i + 2] / size];
      const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
      this.uv[j] = u;
      this.uv[j + 1] = v;
    }
    return this;
  }

  bounds(): { min: P3; max: P3 } {
    const min: P3 = [Infinity, Infinity, Infinity], max: P3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.pos.length; i++) {
      const k = i % 3;
      min[k] = Math.min(min[k], this.pos[i]);
      max[k] = Math.max(max[k], this.pos[i]);
    }
    return { min, max };
  }
}

// ---------------------------------------------------------------- vecteurs

export const sub3 = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add3 = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale3 = (a: P3, s: number): P3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// ---------------------------------------------------------------- profils 2D

export function circle(cx: number, cy: number, r: number, n = 32): P2[] {
  return arc(cx, cy, r, 0, TAU, n).slice(0, -1);
}

/** Arc de `a0` à `a1` (radians), extrémités comprises : n segments. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 16): P2[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as P2;
  });
}

export function rect(w: number, h: number, cx = 0, cy = 0): P2[] {
  return [
    [cx - w / 2, cy - h / 2],
    [cx + w / 2, cy - h / 2],
    [cx + w / 2, cy + h / 2],
    [cx - w / 2, cy + h / 2],
  ];
}

export function roundRect(w: number, h: number, r: number, cx = 0, cy = 0, n = 5): P2[] {
  const x = w / 2 - r, y = h / 2 - r;
  return [
    ...arc(cx + x, cy + y, r, 0, Math.PI / 2, n),
    ...arc(cx - x, cy + y, r, Math.PI / 2, Math.PI, n),
    ...arc(cx - x, cy - y, r, Math.PI, 1.5 * Math.PI, n),
    ...arc(cx + x, cy - y, r, 1.5 * Math.PI, TAU, n),
  ];
}

/** Arrondit les angles d'un polygone. `r` peut être donné sommet par sommet. */
export function roundCorners(poly: P2[], r: number | number[], n = 4): P2[] {
  const out: P2[] = [];
  const N = poly.length;
  for (let i = 0; i < N; i++) {
    const p = poly[i], a = poly[(i + N - 1) % N], b = poly[(i + 1) % N];
    const ri = Array.isArray(r) ? r[i] : r;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const d = Math.min(ri, la * 0.45, lb * 0.45);
    if (d <= 0) {
      out.push(p);
      continue;
    }
    const s: P2 = [p[0] + ((a[0] - p[0]) / la) * d, p[1] + ((a[1] - p[1]) / la) * d];
    const e: P2 = [p[0] + ((b[0] - p[0]) / lb) * d, p[1] + ((b[1] - p[1]) / lb) * d];
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]);
    }
  }
  return out;
}

export function convexHull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: P2[]) => {
    const h: P2[] = [];
    for (const q of list) {
      while (h.length > 1 && area2(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}

/** Enveloppe convexe de cercles [x, y, rayon]. */
export function hullOfCircles(circles: [number, number, number][], n = 40): P2[] {
  return convexHull(circles.flatMap(([x, y, r]) => circle(x, y, r, n)));
}

/** Profil denté : pignons, poulies crantées, couronne de démarreur. */
export function gear(teeth: number, rOut: number, rRoot: number, fill = 0.5): P2[] {
  const out: P2[] = [];
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const w = (step * fill) / 2;
    const at = (r: number, b: number) => out.push([r * Math.cos(b), r * Math.sin(b)]);
    at(rRoot, a - w * 1.35);
    at(rOut, a - w * 0.8);
    at(rOut, a + w * 0.8);
    at(rRoot, a + w * 1.35);
  }
  return out;
}

export const signedArea = (p: P2[]) =>
  p.reduce((s, a, i) => {
    const b = p[(i + 1) % p.length];
    return s + (a[0] * b[1] - b[0] * a[1]) / 2;
  }, 0);

const area2 = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const same = (a: P2, b: P2) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

function segmentsTouch(a: P2, b: P2, c: P2, d: P2): boolean {
  const o1 = area2(a, b, c), o2 = area2(a, b, d), o3 = area2(c, d, a), o4 = area2(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  const on = (p: P2, q: P2, r: P2, o: number) =>
    Math.abs(o) < 1e-9 &&
    r[0] >= Math.min(p[0], q[0]) - 1e-9 && r[0] <= Math.max(p[0], q[0]) + 1e-9 &&
    r[1] >= Math.min(p[1], q[1]) - 1e-9 && r[1] <= Math.max(p[1], q[1]) + 1e-9;
  return on(a, b, c, o1) || on(a, b, d, o2) || on(c, d, a, o3) || on(c, d, b, o4);
}

/**
 * Triangule un polygone percé (découpe d'oreilles).
 * Les indices renvoyés visent la concaténation [extérieur, trou 1, trou 2, ...].
 * L'extérieur doit être anti-horaire et les trous horaires.
 */
export function triangulate(outer: P2[], holes: P2[][] = []): number[] {
  const pts: P2[] = [...outer];
  let poly = outer.map((_, i) => i);
  const edges: [number, number][] = poly.map((i) => [i, (i + 1) % outer.length]);
  const rings = holes.map((h) => {
    const s = pts.length;
    pts.push(...h);
    const ring = h.map((_, i) => s + i);
    ring.forEach((v, i) => edges.push([v, ring[(i + 1) % ring.length]]));
    return ring;
  });

  // Relie chaque trou au contour par le plus court segment qui ne croise rien.
  const bridged = new Set<number>();
  const maxX = (r: number[]) => Math.max(...r.map((i) => pts[i][0]));
  rings.sort((a, b) => maxX(b) - maxX(a));
  for (const ring of rings) {
    const pairs: [number, number, number][] = [];
    ring.forEach((h) => {
      for (const o of poly) {
        if (bridged.has(o)) continue;
        pairs.push([(pts[h][0] - pts[o][0]) ** 2 + (pts[h][1] - pts[o][1]) ** 2, h, o]);
      }
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const ok = pairs.find(([, h, o]) =>
      edges.every(([a, b]) => a === h || b === h || a === o || b === o || !segmentsTouch(pts[h], pts[o], pts[a], pts[b])),
    );
    if (!ok) throw new Error("Triangulation : trou impossible à relier au contour");
    const [, h, o] = ok;
    const at = poly.indexOf(o), k = ring.indexOf(h);
    poly = [...poly.slice(0, at + 1), ...ring.slice(k), ...ring.slice(0, k), h, o, ...poly.slice(at + 1)];
    bridged.add(o).add(h);
    edges.push([h, o]);
  }

  // Découpe des oreilles sur une liste chaînée.
  const n = poly.length;
  const next = poly.map((_, i) => (i + 1) % n), prev = poly.map((_, i) => (i + n - 1) % n);
  const P = (i: number) => pts[poly[i]];
  const alive = new Uint8Array(n).fill(1);
  const isEar = (i: number) => {
    const a = P(prev[i]), b = P(i), c = P(next[i]);
    if (area2(a, b, c) <= 1e-9) return false;
    for (let j = next[next[i]]; j !== prev[i]; j = next[j]) {
      const p = P(j);
      if (same(p, a) || same(p, b) || same(p, c)) continue;
      if (area2(a, b, p) >= -1e-9 && area2(b, c, p) >= -1e-9 && area2(c, a, p) >= -1e-9) return false;
    }
    return true;
  };
  const out: number[] = [];
  let left = n, i = 0, idle = 0;
  while (left > 3) {
    if (idle > left || isEar(i)) {
      const flat = Math.abs(area2(P(prev[i]), P(i), P(next[i]))) < 1e-9;
      if (!flat) out.push(poly[prev[i]], poly[i], poly[next[i]]);
      next[prev[i]] = next[i];
      prev[next[i]] = prev[i];
      alive[i] = 0;
      left--;
      idle = 0;
      i = next[next[i]];
      while (!alive[i]) i = next[i];
    } else {
      i = next[i];
      idle++;
    }
  }
  out.push(poly[prev[i]], poly[i], poly[next[i]]);
  return out;
}

// ---------------------------------------------------------------- solides

function edgeNormals(c: P2[]): P2[] {
  return c.map((p, i) => {
    const q = c[(i + 1) % c.length];
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  });
}

function clean(c: P2[], ccw: boolean): P2[] {
  const out = c.filter((p, i) => !same(p, c[(i + 1) % c.length]));
  return signedArea(out) > 0 === ccw ? out : out.reverse();
}

/** Extrusion d'un profil XY le long de +Z, de 0 à `depth`. */
export function extrude(outline: P2[], depth: number, opt: ExtrudeOptions = {}): Geo {
  const g = new Geo();
  const b = Math.min(opt.bevel ?? 0, depth * 0.45);
  const cosSmooth = Math.cos(deg(opt.smooth ?? 35));
  const contours = [clean(outline, true), ...(opt.holes ?? []).map((h) => clean(h, false))];
  const inset: P2[][] = [];

  for (const c of contours) {
    const N = c.length, en = edgeNormals(c);
    const soft = c.map((_, i) => {
      const a = en[(i + N - 1) % N], e = en[i];
      return a[0] * e[0] + a[1] * e[1] > cosSmooth;
    });
    const avg = c.map((_, i) => {
      const a = en[(i + N - 1) % N], e = en[i];
      const s: P2 = [a[0] + e[0], a[1] + e[1]], l = Math.hypot(...s) || 1;
      return [s[0] / l, s[1] / l] as P2;
    });
    const ins = c.map((p, i) => {
      const a = en[(i + N - 1) % N], e = en[i];
      const k = b / Math.max(0.35, 1 + a[0] * e[0] + a[1] * e[1]);
      return [p[0] - (a[0] + e[0]) * k, p[1] - (a[1] + e[1]) * k] as P2;
    });
    inset.push(ins);

    const strip = (ca: P2[], za: number, cb: P2[], zb: number, slope: number) => {
      const w = Math.sqrt(1 - slope * slope);
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const n0 = soft[i] ? avg[i] : en[i], n1 = soft[j] ? avg[j] : en[i];
        g.quad(
          g.vert(ca[i][0], ca[i][1], za, n0[0] * w, n0[1] * w, slope),
          g.vert(ca[j][0], ca[j][1], za, n1[0] * w, n1[1] * w, slope),
          g.vert(cb[j][0], cb[j][1], zb, n1[0] * w, n1[1] * w, slope),
          g.vert(cb[i][0], cb[i][1], zb, n0[0] * w, n0[1] * w, slope),
        );
      }
    };
    if (b > 0) {
      strip(ins, 0, c, b, -Math.SQRT1_2);
      strip(c, b, c, depth - b, 0);
      strip(c, depth - b, ins, depth, Math.SQRT1_2);
    } else {
      strip(c, 0, c, depth, 0);
    }
  }

  const caps = b > 0 ? inset : contours;
  const tri = triangulate(caps[0], caps.slice(1));
  for (const [z, nz] of [[0, -1], [depth, 1]]) {
    const base = g.vertexCount;
    for (const c of caps) for (const p of c) g.vert(p[0], p[1], z, 0, 0, nz);
    for (const i of tri) g.idx.push(base + i);
  }
  return g;
}

/** Extrusion le long de X d'un profil donné en (z, y). */
export const extX = (profileZY: P2[], x0: number, x1: number, opt?: ExtrudeOptions) =>
  extrude(profileZY, x1 - x0, opt).swapXZ().move(x0, 0, 0);
/** Extrusion le long de Y d'un profil donné en (x, z). */
export const extY = (profileXZ: P2[], y0: number, y1: number, opt?: ExtrudeOptions) =>
  extrude(profileXZ, y1 - y0, opt).swapYZ().move(0, y0, 0);
/** Extrusion le long de Z d'un profil donné en (x, y). */
export const extZ = (profileXY: P2[], z0: number, z1: number, opt?: ExtrudeOptions) =>
  extrude(profileXY, z1 - z0, opt).move(0, 0, z0);

/**
 * Tournage autour de Y d'un profil (rayon, y) parcouru dans le sens anti-horaire
 * (du bas de l'axe vers l'extérieur, puis vers le haut).
 */
export function lathe(profile: P2[], seg = 32, opt: { smooth?: number; closed?: boolean; from?: number; to?: number } = {}): Geo {
  const g = new Geo();
  const cosSmooth = Math.cos(deg(opt.smooth ?? 35));
  const p = opt.closed ? [...profile, profile[0]] : profile;
  const M = p.length - 1;
  const en: P2[] = [];
  for (let i = 0; i < M; i++) {
    const dx = p[i + 1][0] - p[i][0], dy = p[i + 1][1] - p[i][1], l = Math.hypot(dx, dy) || 1;
    en.push([dy / l, -dx / l]);
  }
  const a0 = opt.from ?? 0, a1 = opt.to ?? TAU;
  const nAt = (edge: number, other: number): P2 => {
    const e = en[edge];
    const o = other >= 0 && other < M ? en[other] : opt.closed ? en[(other + M) % M] : undefined;
    if (!o || e[0] * o[0] + e[1] * o[1] <= cosSmooth) return e;
    const s: P2 = [e[0] + o[0], e[1] + o[1]], l = Math.hypot(...s) || 1;
    return [s[0] / l, s[1] / l];
  };
  for (let i = 0; i < M; i++) {
    if (same(p[i], p[i + 1])) continue;
    const na = nAt(i, i - 1), nb = nAt(i, i + 1);
    let last: [number, number] | undefined;
    for (let k = 0; k <= seg; k++) {
      const a = a0 + ((a1 - a0) * k) / seg, c = Math.cos(a), s = Math.sin(a);
      const lo = g.vert(p[i][0] * c, p[i][1], p[i][0] * s, na[0] * c, na[1], na[0] * s, k / seg, 0);
      const hi = g.vert(p[i + 1][0] * c, p[i + 1][1], p[i + 1][0] * s, nb[0] * c, nb[1], nb[0] * s, k / seg, 1);
      if (last) {
        if (p[i][0] > 1e-6) g.idx.push(last[0], lo, hi);
        if (p[i + 1][0] > 1e-6) g.idx.push(last[0], hi, last[1]);
      }
      last = [lo, hi];
    }
  }
  return g;
}

/** Tournage autour de X : le profil est donné en (rayon, x). */
export const latheX = (profile: P2[], seg = 32, opt?: Parameters<typeof lathe>[2]) => lathe(profile, seg, opt).swapXY();
/** Tournage autour de Z : le profil est donné en (rayon, z). */
export const latheZ = (profile: P2[], seg = 32, opt?: Parameters<typeof lathe>[2]) => lathe(profile, seg, opt).swapYZ();

const dist3 = (a: P3, b: P3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Cylindre (ou tronc de cône si `r1` est donné) entre deux points. */
export function cyl(r: number, a: P3, b: P3, opt: { seg?: number; bevel?: number; r1?: number } = {}): Geo {
  const h = dist3(a, b), r1 = opt.r1 ?? r, c = Math.min(opt.bevel ?? 0, h * 0.45);
  const prof: P2[] = c > 0 ? [[0, 0], [r - c, 0], [r, c], [r1, h - c], [r1 - c, h], [0, h]] : [[0, 0], [r, 0], [r1, h], [0, h]];
  return lathe(prof, opt.seg ?? 24).orient(a, sub3(b, a));
}

/** Tube creux entre deux points. */
export function pipe(ro: number, ri: number, a: P3, b: P3, seg = 32): Geo {
  const h = dist3(a, b);
  return lathe([[ri, 0], [ro, 0], [ro, h], [ri, h]], seg, { closed: true }).orient(a, sub3(b, a));
}

/** Pavé aux arêtes adoucies, centré en `c`. */
export function box(w: number, h: number, d: number, c: P3 = [0, 0, 0], bevel = 0): Geo {
  const outline = bevel > 0 ? roundRect(w, h, bevel, 0, 0, 2) : rect(w, h);
  return extrude(outline, d, { bevel, smooth: 50 }).move(c[0], c[1], c[2] - d / 2);
}

/** Courbe lisse passant par les points (Catmull-Rom). */
export function curve(points: P3[], perSegment = 8): P3[] {
  const out: P3[] = [];
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((j) =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3),
      ) as P3);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Tube plein le long d'un chemin, avec extrémités fermées. */
export function tube(path: P3[], r: number | ((t: number) => number), seg = 14, caps = true): Geo {
  const g = new Geo();
  const n = path.length;
  const rad = typeof r === "number" ? () => r : r;
  const unit = (v: P3) => scale3(v, 1 / (Math.hypot(...v) || 1));
  const tan = path.map((_, i) => unit(sub3(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
  let u = unit(cross3(tan[0], Math.abs(tan[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  let len = 0;
  const rings: number[][] = [];
  for (let i = 0; i < n; i++) {
    u = unit(sub3(u, scale3(tan[i], dot3(u, tan[i]))));
    const v = cross3(tan[i], u);
    if (i > 0) len += dist3(path[i - 1], path[i]);
    const ri = rad(i / (n - 1));
    const ring: number[] = [];
    for (let k = 0; k <= seg; k++) {
      const a = (TAU * k) / seg;
      const d = add3(scale3(u, Math.cos(a)), scale3(v, Math.sin(a)));
      ring.push(g.vert(...add3(path[i], scale3(d, ri)), ...d, k / seg, len / 100));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < seg; k++) g.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]);
  if (caps) {
    for (const [i, s] of [[0, -1], [n - 1, 1]]) {
      const nn = scale3(tan[i], s);
      const c = g.vert(...path[i], ...nn);
      const ring = rings[i].map((q) => g.vert(g.pos[3 * q], g.pos[3 * q + 1], g.pos[3 * q + 2], ...nn));
      for (let k = 0; k < seg; k++) g.idx.push(c, ring[k], ring[k + 1]);
    }
  }
  return g;
}

/** Vis à tête hexagonale. `at` : appui sous tête. `dir` : du corps vers la tête. */
export function bolt(at: P3, dir: P3, size: number, length: number, opt: { washer?: boolean; seg?: number } = {}): Geo {
  const r = size / 2, head = size * 0.65, across = size * 0.92;
  const g = new Geo();
  g.add(extrude(circle(0, 0, across, 6), head, { bevel: size * 0.09, smooth: 10 }).swapYZ());
  if (opt.washer ?? true) g.add(cyl(across * 1.15, [0, 0, 0], [0, size * 0.14, 0], { seg: 16 }));
  if (length > 0) {
    // Filetage figuré par des stries : inutile de modéliser l'hélice à cette échelle.
    const prof: P2[] = [[0, -length], [r * 0.8, -length]];
    const threaded = Math.min(length * 0.55, size * 3), pitch = Math.max(size * 0.18, threaded / 14);
    for (let y = -length + pitch / 2; y < -length + threaded; y += pitch) prof.push([r, y], [r * 0.84, y + pitch / 2]);
    prof.push([r, -length + threaded + pitch / 2], [r, 0]);
    g.add(lathe(prof, opt.seg ?? 10, { smooth: 5 }));
  }
  return g.orient(at, dir);
}

// ---------------------------------------------------------------- courroies

export interface Pulley {
  /** Centre en (z, y). */
  z: number;
  y: number;
  r: number;
  /** true : la courroie passe à l'extérieur de la boucle sur ce galet (dos de la courroie). */
  back?: boolean;
}

/** Chemin fermé d'une courroie autour de poulies données dans le sens anti-horaire du plan (z, y). */
export function beltPath(pulleys: Pulley[], step = 4): P2[] {
  const n = pulleys.length;
  const tangent = (a: Pulley, b: Pulley): [P2, P2] => {
    const sa = a.back ? -1 : 1, sb = b.back ? -1 : 1;
    const dx = b.z - a.z, dy = b.y - a.y, d = Math.hypot(dx, dy);
    // Normale commune n (à droite du sens de marche) telle que (B - A)·n = sa·ra - sb·rb ;
    // la courroie touche chaque poulie en C + s·r·n.
    const k = (sa * a.r - sb * b.r) / d;
    const base = Math.atan2(dy, dx);
    const ang = base - Math.acos(Math.max(-1, Math.min(1, k)));
    const nx = Math.cos(ang), ny = Math.sin(ang);
    return [
      [a.z + sa * a.r * nx, a.y + sa * a.r * ny],
      [b.z + sb * b.r * nx, b.y + sb * b.r * ny],
    ];
  };
  const spans = pulleys.map((p, i) => tangent(p, pulleys[(i + 1) % n]));
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = pulleys[i];
    const inn = spans[(i + n - 1) % n][1], exit = spans[i][0];
    const a0 = Math.atan2(inn[1] - p.y, inn[0] - p.z);
    let da = Math.atan2(exit[1] - p.y, exit[0] - p.z) - a0;
    if (p.back) while (da > 0) da -= TAU;
    else while (da < 0) da += TAU;
    const m = Math.max(2, Math.ceil((Math.abs(da) * p.r) / step));
    out.push(...arc(p.z, p.y, p.r, a0, a0 + da, m));
    const end = spans[i][1], len = Math.hypot(end[0] - exit[0], end[1] - exit[1]);
    const cuts = Math.max(1, Math.round(len / 20));
    for (let k = 1; k < cuts; k++) out.push([exit[0] + ((end[0] - exit[0]) * k) / cuts, exit[1] + ((end[1] - exit[1]) * k) / cuts]);
  }
  return out.filter((p, i) => !same(p, out[(i + 1) % out.length]));
}

/** Bande de courroie, UV déroulés sur la longueur (u) pour animer son défilement. */
export function belt(path: P2[], x0: number, x1: number, inner: number, outer: number, uvLength = 40): { inside: Geo; outside: Geo; length: number } {
  const inside = new Geo(), outside = new Geo();
  inside.keepUV = outside.keepUV = true;
  const N = path.length, en = edgeNormals(path);
  const nv = path.map((_, i) => {
    const a = en[(i + N - 1) % N], e = en[i];
    const l = Math.hypot(a[0] + e[0], a[1] + e[1]) || 1;
    return [(a[0] + e[0]) / l, (a[1] + e[1]) / l] as P2;
  });
  const s = [0];
  for (let i = 0; i < N; i++) {
    const p = path[i], q = path[(i + 1) % N];
    s.push(s[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const total = s[N];
  const scale = Math.round(total / uvLength) / total;
  const at = (i: number, o: number): P2 => {
    const k = i % N;
    return [path[k][0] + nv[k][0] * o, path[k][1] + nv[k][1] * o];
  };
  for (let i = 0; i < N; i++) {
    const u0 = s[i] * scale, u1 = s[i + 1] * scale;
    const n0 = nv[i], n1 = nv[(i + 1) % N];
    const face = (g: Geo, o: number, sign: number) => {
      const a = at(i, o), b = at(i + 1, o);
      g.quad(
        g.vert(x0, a[1], a[0], 0, n0[1] * sign, n0[0] * sign, u0, 0),
        g.vert(x0, b[1], b[0], 0, n1[1] * sign, n1[0] * sign, u1, 0),
        g.vert(x1, b[1], b[0], 0, n1[1] * sign, n1[0] * sign, u1, 1),
        g.vert(x1, a[1], a[0], 0, n0[1] * sign, n0[0] * sign, u0, 1),
      );
    };
    face(outside, outer, 1);
    face(inside, inner, -1);
    for (const [x, sx] of [[x0, -1], [x1, 1]]) {
      const a = at(i, inner), b = at(i + 1, inner), c = at(i + 1, outer), d = at(i, outer);
      outside.quad(
        outside.vert(x, a[1], a[0], sx, 0, 0, u0, 0.02),
        outside.vert(x, b[1], b[0], sx, 0, 0, u1, 0.02),
        outside.vert(x, c[1], c[0], sx, 0, 0, u1, 0.05),
        outside.vert(x, d[1], d[0], sx, 0, 0, u0, 0.05),
      );
    }
  }
  return { inside, outside, length: total };
}

// ---------------------------------------------------------------- lots par matière

/** Géométrie d'une pièce regroupée par matière : un maillage (donc un appel d'affichage) par matière. */
export class GeoSet {
  readonly map = new Map<string, Geo>();
  add(material: string, ...geos: Geo[]): this {
    let g = this.map.get(material);
    if (!g) this.map.set(material, (g = new Geo()));
    g.add(...geos);
    return this;
  }
}
