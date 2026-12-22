import assert from "node:assert/strict";
import { test } from "node:test";
import { circle, cross3, cyl, dot3, extrude, type Geo, rect, signedArea, sub3, triangulate, type P2, type P3 } from "../src/core/geo.ts";
import { Solid } from "../src/core/csg.ts";
import { TOOLS } from "../src/core/tools.ts";
import { moteur4 } from "../src/modules/mecanique/moteur4/index.ts";
import { CAM_BASE, CAM_LIFT, CROWN, CYL_X, DECK, pistonPinY, valveLift } from "../src/modules/mecanique/moteur4/cotes.ts";

const ids = moteur4.parts.map((p) => p.id);
const byId = new Map(moteur4.parts.map((p) => [p.id, p]));

test("la triangulation d'une plaque percée conserve son aire", () => {
  const holes = [circle(-30, 0, 15, 30), circle(30, 0, 15, 30), circle(0, 25, 5, 12).reverse()].map((h) => (signedArea(h) > 0 ? h.reverse() : h)) as P2[][];
  const outer = rect(120, 80);
  const pts = [outer, ...holes].flat();
  const tri = triangulate(outer, holes);
  let area = 0;
  for (let i = 0; i < tri.length; i += 3) area += signedArea([pts[tri[i]], pts[tri[i + 1]], pts[tri[i + 2]]]);
  const expected = signedArea(outer) + holes.reduce((s, h) => s + signedArea(h), 0);
  assert.ok(Math.abs(area - expected) < 1e-6, `${area} au lieu de ${expected}`);
});

test("une extrusion chanfreinée a des normales unitaires", () => {
  const g = extrude(rect(20, 10), 5, { bevel: 1, holes: [circle(0, 0, 3)] });
  for (let i = 0; i < g.nor.length; i += 3) assert.ok(Math.abs(Math.hypot(g.nor[i], g.nor[i + 1], g.nor[i + 2]) - 1) < 1e-6);
});

test("toutes les références entre pièces existent", () => {
  assert.equal(new Set(ids).size, ids.length, "identifiants uniques");
  for (const p of moteur4.parts) {
    for (const a of p.after) assert.ok(byId.has(a), `${p.id} dépend de ${a}`);
    if (p.parent) assert.ok(byId.has(p.parent));
  }
  const inSteps = moteur4.steps.flatMap((s) => s.parts);
  assert.equal(new Set(inSteps).size, inSteps.length, "une pièce n'apparaît que dans une étape");
  assert.deepEqual([...inSteps].sort(), moteur4.parts.filter((p) => !p.fixed).map((p) => p.id).sort());
});

test("le parcours guidé respecte les dépendances, au démontage comme au remontage", () => {
  const installed = new Set(ids);
  const order = moteur4.steps.flatMap((s) => s.parts);
  for (const id of order) {
    const blockers = byId.get(id)!.after.filter((a) => installed.has(a));
    assert.deepEqual(blockers, [], `démontage de ${id}`);
    installed.delete(id);
  }
  for (const id of [...order].reverse()) {
    const missing = moteur4.parts.filter((p) => p.after.includes(id) && !installed.has(p.id)).map((p) => p.id);
    assert.deepEqual(missing, [], `remontage de ${id}`);
    assert.deepEqual(byId.get(id)!.after.filter((a) => installed.has(a)), [], `accès pour ${id}`);
    installed.add(id);
  }
  assert.equal(installed.size, ids.length);
});

test("une pièce masquée ne peut pas se démonter avant d'être visible", () => {
  const before = (id: string, seen = new Set<string>()): Set<string> => {
    for (const a of byId.get(id)!.after) if (!seen.has(a)) before(a, seen.add(a));
    return seen;
  };
  for (const p of moteur4.parts) {
    if (!p.inside) continue;
    for (const id of p.inside) assert.ok(byId.has(id), `${p.id} est dans ${id}`);
    const first = before(p.id);
    assert.ok(p.inside.some((id) => first.has(id)), `${p.id} resterait masquée`);
  }
});

test("la cinématique est cohérente", () => {
  assert.ok(Math.abs(pistonPinY(0, 0) + CROWN - DECK) < 1e-9, "piston 1 au point mort haut à zéro");
  let maxIn = 0;
  for (let d = 0; d < 720; d++) {
    const a = (d * Math.PI) / 180;
    for (let c = 0; c < 4; c++) {
      maxIn = Math.max(maxIn, valveLift(c, "in", a));
      // Soupapes fermées pendant l'explosion.
      const g = moteur4.gas(c, a);
      if (g.stroke === 2 && g.t < 0.4) assert.equal(valveLift(c, "in", a) + valveLift(c, "ex", a), 0);
      if (g.stroke === 0 && g.t > 0.3 && g.t < 0.8) assert.ok(valveLift(c, "in", a) > 2, `cylindre ${c + 1} à ${d}°`);
      // Jeu entre soupape d'admission ouverte et calotte de piston.
      const crown = pistonPinY(c, a) + CROWN;
      assert.ok(214 - 14 * Math.sin((19 * Math.PI) / 180) - valveLift(c, "in", a) - crown > 0.5, `contact soupape-piston ${c + 1} à ${d}°`);
    }
  }
  assert.ok(Math.abs(maxIn - CAM_LIFT) < 1e-6 && CAM_BASE > 0 && CYL_X.length === 4);
  const strokes = [0, 1, 2, 3].map((c) => moteur4.gas(c, 0.1).stroke);
  assert.deepEqual(strokes, [2, 3, 1, 0], "ordre d'allumage 1-3-4-2");
});

test("chaque pièce a une géométrie valide et raisonnable pour le casque", () => {
  const t0 = performance.now();
  const shapes = moteur4.shapes();
  const ms = performance.now() - t0;
  assert.deepEqual(Object.keys(shapes).sort(), [...ids].sort());
  let total = 0, meshes = 0;
  const rows: string[] = [];
  for (const [id, s] of Object.entries(shapes)) {
    let tris = 0;
    const check = (g: Geo, mat: string, n = 1) => {
      assert.ok(g.idx.length > 0, `${id}/${mat} vide`);
      assert.ok(g.pos.every(Number.isFinite) && g.nor.every(Number.isFinite), `${id}/${mat} : valeur non finie`);
      assert.ok(Math.max(...g.idx.slice(0, 5000)) < g.vertexCount);
      tris += (g.idx.length / 3) * n;
      meshes += 1;
    };
    s.still?.map.forEach((g, m) => check(g, m));
    s.moving?.forEach((mv) => mv.geos.map.forEach((g, m) => check(g, m, mv.indices.length)));
    rows.push(`${id.padEnd(18)} ${Math.round(tris)}`);
    total += tris;
  }
  console.log(rows.join("\n"));
  console.log(`total ${Math.round(total)} triangles, ${meshes} maillages, ${ms.toFixed(0)} ms`);
  assert.ok(total < 420_000, `${total} triangles`);
});

test("un perçage retire exactement le volume de l'outil", () => {
  // Volume signé d'une géométrie fermée, par le théorème de la divergence.
  const volume = (g: Geo) => {
    let v = 0;
    for (let t = 0; t < g.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.idx[t + k]);
      const P = (i: number): P3 => [g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]];
      const n: P3 = [g.nor[3 * a] + g.nor[3 * b] + g.nor[3 * c], g.nor[3 * a + 1] + g.nor[3 * b + 1] + g.nor[3 * c + 1], g.nor[3 * a + 2] + g.nor[3 * b + 2] + g.nor[3 * c + 2]];
      const f = cross3(sub3(P(b), P(a)), sub3(P(c), P(a)));
      v += (dot3(P(a), f) / 6) * Math.sign(dot3(f, n));
    }
    return v;
  };
  const plate = extrude(rect(100, 60), 20);
  const tool = cyl(8, [10, 5, -10], [10, 5, 30], { seg: 24 });
  const out = Solid.from(plate).drill(tool).toGeo();
  const expected = 100 * 60 * 20 - volume(tool) / 2;
  assert.ok(Math.abs(volume(out) - expected) < 1, `${volume(out)} au lieu de ${expected}`);
});

test("chaque vis a ses outils, et le manche passe au-dessus du moteur", () => {
  const shapes = moteur4.shapes();
  let count = 0;
  for (const p of moteur4.parts) {
    const screws = shapes[p.id].screws ?? [];
    if (!screws.length) continue;
    assert.equal(Math.min(...screws.map((s) => s.rank)), 0, `${p.id} : une vis au centre`);
    // Pièces encore montées quand on travaille ces vis.
    const above = new Set(p.after);
    for (const s of screws) {
      count++;
      for (const kind of ["ratchet", "torque"]) {
        const tool = TOOLS.find((t) => t.kind === kind && t.size === s.size);
        assert.ok(tool, `${p.id} : ${kind} de ${s.size}`);
        for (const q of moteur4.parts) {
          if (above.has(q.id)) continue;
          for (const geo of shapes[q.id].still?.map.values() ?? [])
            for (let i = 0; i < geo.pos.length; i += 3) {
              const d: P3 = [geo.pos[i] - s.at[0], geo.pos[i + 1] - s.at[1], geo.pos[i + 2] - s.at[2]], h = dot3(d, s.axis);
              const r = Math.hypot(d[0] - s.axis[0] * h, d[1] - s.axis[1] * h, d[2] - s.axis[2] * h);
              assert.ok(r > tool.length || h < tool.height - tool.half, `${tool.id} touche ${q.id}, ${h.toFixed(0)} mm au-dessus de la vis`);
            }
        }
      }
    }
  }
  assert.equal(count, 10);
});
