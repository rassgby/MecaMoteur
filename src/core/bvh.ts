/**
 * Hiérarchie de volumes englobants, pour viser et toucher les pièces au triangle près.
 * Le pointage natif de Babylon parcourt tous les triangles à chaque image : trop lent dans un casque.
 */
import { cross3, dot3, sub3, type P3 } from "./geo.ts";

const LEAF = 8;

export class Bvh {
  private pos: Float32Array;
  private tri: Uint32Array;
  /** Par nœud : min xyz, max xyz. */
  private box: number[] = [];
  /** Par nœud : [premier, nombre] pour une feuille, [enfant gauche, -1] sinon (l'enfant droit suit). */
  private info: number[] = [];

  constructor(pos: Float32Array, idx: ArrayLike<number>) {
    this.pos = pos;
    const n = idx.length / 3;
    const order = Uint32Array.from({ length: n }, (_, i) => i);
    const c = new Float32Array(n * 3);
    for (let t = 0; t < n; t++)
      for (let k = 0; k < 3; k++) c[3 * t + k] = (pos[3 * idx[3 * t] + k] + pos[3 * idx[3 * t + 1] + k] + pos[3 * idx[3 * t + 2] + k]) / 3;

    const make = () => {
      this.box.push(0, 0, 0, 0, 0, 0);
      this.info.push(0, 0);
      return this.info.length / 2 - 1;
    };
    const fill = (node: number, from: number, to: number) => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      const cl = [Infinity, Infinity, Infinity], ch = [-Infinity, -Infinity, -Infinity];
      for (let i = from; i < to; i++) {
        const t = order[i];
        for (let k = 0; k < 3; k++) {
          for (let v = 0; v < 3; v++) {
            const x = pos[3 * idx[3 * t + v] + k];
            if (x < lo[k]) lo[k] = x;
            if (x > hi[k]) hi[k] = x;
          }
          const x = c[3 * t + k];
          if (x < cl[k]) cl[k] = x;
          if (x > ch[k]) ch[k] = x;
        }
      }
      for (let k = 0; k < 3; k++) {
        this.box[6 * node + k] = lo[k];
        this.box[6 * node + 3 + k] = hi[k];
      }
      const ext = [0, 1, 2].map((k) => ch[k] - cl[k]);
      const axis = ext.indexOf(Math.max(...ext));
      if (to - from <= LEAF || ext[axis] < 1e-9) {
        this.info[2 * node] = from;
        this.info[2 * node + 1] = to - from;
        return;
      }
      const mid = (from + to) >> 1;
      order.subarray(from, to).sort((a, b) => c[3 * a + axis] - c[3 * b + axis]);
      const left = make();
      make();
      this.info[2 * node] = left;
      this.info[2 * node + 1] = -1;
      fill(left, from, mid);
      fill(left + 1, mid, to);
    };
    if (n) fill(make(), 0, n);
    this.tri = new Uint32Array(n * 3);
    for (let i = 0; i < n; i++) for (let v = 0; v < 3; v++) this.tri[3 * i + v] = idx[3 * order[i] + v];
  }

  private vertex(i: number): P3 {
    const p = this.pos;
    return [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  }

  /** Distance au premier triangle touché que `accept` ne refuse pas, ou `max`. */
  ray(o: P3, d: P3, max: number, accept?: (t: number) => boolean): number {
    if (!this.info.length) return max;
    let best = max;
    const inv = d.map((x) => 1 / (x || 1e-12));
    const stack = [0];
    while (stack.length) {
      const n = stack.pop()!;
      let t0 = 0, t1 = best;
      for (let k = 0; k < 3; k++) {
        const a = (this.box[6 * n + k] - o[k]) * inv[k], b = (this.box[6 * n + 3 + k] - o[k]) * inv[k];
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 > t1) continue;
      const first = this.info[2 * n], count = this.info[2 * n + 1];
      if (count < 0) {
        stack.push(first, first + 1);
        continue;
      }
      for (let i = first; i < first + count; i++) {
        const a = this.vertex(this.tri[3 * i]);
        const e1 = sub3(this.vertex(this.tri[3 * i + 1]), a), e2 = sub3(this.vertex(this.tri[3 * i + 2]), a);
        const p = cross3(d, e2), det = dot3(e1, p);
        if (Math.abs(det) < 1e-14) continue;
        const s = sub3(o, a), u = dot3(s, p) / det;
        if (u < 0 || u > 1) continue;
        const q = cross3(s, e1), v = dot3(d, q) / det;
        if (v < 0 || u + v > 1) continue;
        const t = dot3(e2, q) / det;
        if (t > 0 && t < best && (!accept || accept(t))) best = t;
      }
    }
    return best;
  }

  /** Distance d'un point à la surface, bornée par `max`. */
  distance(o: P3, max: number): number {
    if (!this.info.length) return max;
    let best = max * max;
    const stack = [0];
    while (stack.length) {
      const n = stack.pop()!;
      let d2 = 0;
      for (let k = 0; k < 3; k++) {
        const x = Math.max(this.box[6 * n + k] - o[k], 0, o[k] - this.box[6 * n + 3 + k]);
        d2 += x * x;
      }
      if (d2 >= best) continue;
      const first = this.info[2 * n], count = this.info[2 * n + 1];
      if (count < 0) stack.push(first, first + 1);
      else
        for (let i = first; i < first + count; i++)
          best = Math.min(best, pointTriangle2(o, this.vertex(this.tri[3 * i]), this.vertex(this.tri[3 * i + 1]), this.vertex(this.tri[3 * i + 2])));
    }
    return Math.sqrt(best);
  }
}

/** Carré de la distance d'un point à un triangle (Ericson, Real-Time Collision Detection). */
function pointTriangle2(p: P3, a: P3, b: P3, c: P3): number {
  const ab = sub3(b, a), ac = sub3(c, a), ap = sub3(p, a);
  const to = (u: number, v: number) => {
    const d: P3 = [ap[0] - ab[0] * u - ac[0] * v, ap[1] - ab[1] * u - ac[1] * v, ap[2] - ab[2] * u - ac[2] * v];
    return dot3(d, d);
  };
  const d1 = dot3(ab, ap), d2 = dot3(ac, ap);
  if (d1 <= 0 && d2 <= 0) return to(0, 0);
  const bp = sub3(p, b), d3 = dot3(ab, bp), d4 = dot3(ac, bp);
  if (d3 >= 0 && d4 <= d3) return to(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(d1 / (d1 - d3), 0);
  const cp = sub3(p, c), d5 = dot3(ab, cp), d6 = dot3(ac, cp);
  if (d6 >= 0 && d5 <= d6) return to(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return to(1 - w, w);
  }
  const k = 1 / (va + vb + vc);
  return to(vb * k, vc * k);
}
