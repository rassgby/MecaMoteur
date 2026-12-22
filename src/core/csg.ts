/**
 * Perçages obliques par opérations booléennes (arbre BSP).
 *
 * Une facette que l'outil ne touche pas est conservée telle quelle : les solides obtenus
 * restent légers, ce qui compte pour l'affichage dans un casque autonome.
 */
import { cross3, dot3, Geo, scale3, sub3, type P3 } from "./geo.ts";

const EPS = 1e-4;

interface Vertex {
  p: P3;
  n: P3;
}
interface Poly {
  v: Vertex[];
  n: P3;
  w: number;
}
interface Node {
  n: P3;
  w: number;
  front?: Node;
  back?: Node;
}

function toPolys(g: Geo): Poly[] {
  const out: Poly[] = [];
  const at = (i: number): Vertex => ({
    p: [g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]],
    n: [g.nor[3 * i], g.nor[3 * i + 1], g.nor[3 * i + 2]],
  });
  for (let t = 0; t < g.idx.length; t += 3) {
    const v = [at(g.idx[t]), at(g.idx[t + 1]), at(g.idx[t + 2])];
    let n = cross3(sub3(v[1].p, v[0].p), sub3(v[2].p, v[0].p));
    const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    n = scale3(n, 1 / l);
    if (dot3(n, v[0].n) + dot3(n, v[1].n) + dot3(n, v[2].n) < 0) n = scale3(n, -1);
    out.push({ v, n, w: dot3(n, v[0].p) });
  }
  return out;
}

const flip = (p: Poly): Poly => ({ v: p.v.map((q) => ({ p: q.p, n: scale3(q.n, -1) })), n: scale3(p.n, -1), w: -p.w });

function split(plane: { n: P3; w: number }, poly: Poly): { front?: Poly; back?: Poly; coplanar: boolean } {
  const d = poly.v.map((q) => dot3(plane.n, q.p) - plane.w);
  const hasFront = d.some((x) => x > EPS), hasBack = d.some((x) => x < -EPS);
  if (!hasFront && !hasBack) return dot3(plane.n, poly.n) > 0 ? { front: poly, coplanar: true } : { back: poly, coplanar: true };
  if (!hasBack) return { front: poly, coplanar: false };
  if (!hasFront) return { back: poly, coplanar: false };
  const f: Vertex[] = [], b: Vertex[] = [];
  for (let i = 0; i < poly.v.length; i++) {
    const j = (i + 1) % poly.v.length, vi = poly.v[i], vj = poly.v[j];
    if (d[i] >= -EPS) f.push(vi);
    if (d[i] <= EPS) b.push(vi);
    if ((d[i] > EPS && d[j] < -EPS) || (d[i] < -EPS && d[j] > EPS)) {
      const t = d[i] / (d[i] - d[j]);
      const mix = (a: P3, c: P3): P3 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
      const m = { p: mix(vi.p, vj.p), n: mix(vi.n, vj.n) };
      f.push(m);
      b.push(m);
    }
  }
  return {
    front: f.length > 2 ? { ...poly, v: f } : undefined,
    back: b.length > 2 ? { ...poly, v: b } : undefined,
    coplanar: false,
  };
}

function build(polys: Poly[]): Node | undefined {
  if (!polys.length) return undefined;
  const pivot = polys[polys.length >> 1];
  const node: Node = { n: pivot.n, w: pivot.w };
  const front: Poly[] = [], back: Poly[] = [];
  for (const p of polys) {
    const s = split(node, p);
    if (s.coplanar) continue;
    if (s.front) front.push(s.front);
    if (s.back) back.push(s.back);
  }
  node.front = build(front);
  node.back = build(back);
  return node;
}

/** Garde ce qui est à l'extérieur du solide décrit par l'arbre. */
function outside(node: Node | undefined, poly: Poly): Poly[] {
  if (!node) return [poly];
  let lost = false;
  const walk = (n: Node, p: Poly): Poly[] => {
    const s = split(n, p);
    const out: Poly[] = [];
    if (s.front) out.push(...(n.front ? walk(n.front, s.front) : [s.front]));
    if (s.back) {
      if (n.back) out.push(...walk(n.back, s.back));
      else lost = true;
    }
    return out;
  };
  const kept = walk(node, poly);
  return lost ? kept : [poly];
}

const box = (ps: Poly[]) => {
  const min: P3 = [Infinity, Infinity, Infinity], max: P3 = [-Infinity, -Infinity, -Infinity];
  for (const p of ps) for (const { p: q } of p.v) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], q[k]);
    max[k] = Math.max(max[k], q[k]);
  }
  return { min, max };
};
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  [0, 1, 2].every((k) => a.min[k] <= b.max[k] + EPS && b.min[k] <= a.max[k] + EPS);

export class Solid {
  private polys: Poly[];
  private constructor(polys: Poly[]) {
    this.polys = polys;
  }

  static from(g: Geo): Solid {
    return new Solid(toPolys(g));
  }

  /** Retire des outils qui ne se chevauchent pas entre eux (une passe par groupe disjoint). */
  drill(...tools: Geo[]): this {
    const inverse = build(this.polys.map(flip));
    const added: Poly[] = [];
    for (const g of tools) {
      const tool = toPolys(g), zone = box(tool), tree = build(tool);
      this.polys = this.polys.flatMap((p) => (overlap(box([p]), zone) ? outside(tree, p) : [p]));
      for (const p of tool) added.push(...outside(inverse, p).map(flip));
    }
    this.polys.push(...added);
    return this;
  }

  intersect(g: Geo): this {
    const other = toPolys(g);
    const a = build(this.polys.map(flip)), b = build(other.map(flip));
    this.polys = [...this.polys.flatMap((p) => outside(b, p)), ...other.flatMap((p) => outside(a, p))];
    return this;
  }

  toGeo(): Geo {
    const g = new Geo();
    for (const { v } of this.polys) {
      const ids = v.map(({ p, n }) => {
        const l = Math.hypot(...n) || 1;
        return g.vert(...p, n[0] / l, n[1] / l, n[2] / l);
      });
      for (let i = 2; i < ids.length; i++) g.idx.push(ids[0], ids[i - 1], ids[i]);
    }
    return g;
  }
}
