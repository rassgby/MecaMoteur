/** Bloc-cylindres, culasse, joint, couvre-culasse, carter d'huile : les pièces de fonderie et de tôlerie. */
import { Solid } from "../../../core/csg.ts";
import {
  arc, bolt, box, circle, curve, cyl, extX, extY, extZ, extrude, Geo, GeoSet, hullOfCircles, lathe, latheX, pipe,
  roundCorners, roundRect, tube, type P2, type P3,
} from "../../../core/geo.ts";
import type { ScrewSpec } from "../../../core/drive.ts";
import type { PartShape } from "../../../core/types.ts";
import {
  alongValve, BORE, CAM_Y, CAM_Z, CYL_X, DECK, HALF, HEAD, LIFTER, MAIN_X, PUMP, sideSign, VALVE_R, VALVE_X, type Side,
} from "./cotes.ts";

const mirror = (p: P2[]): P2[] => p.map(([z, y]) => [-z, y] as P2).reverse();
const SIDES: Side[] = ["in", "ex"];

const boreHoles = (r: number) => CYL_X.map((x) => circle(x, 0, r, 40));
const boltHoles = (r: number) => MAIN_X.flatMap((x) => [circle(x, 33, r, 14), circle(x, -33, r, 14)]);
const waterHoles = () => CYL_X.flatMap((x) => [roundRect(26, 6, 2.9, x, 54, 3), roundRect(26, 6, 2.9, x, -54, 3)]);

// ---------------------------------------------------------------- bloc

export function block(): PartShape {
  const g = new GeoSet();

  // Fûts des cylindres : contour festonné qui laisse deviner les quatre chemises.
  const scallop: P2[] = [];
  for (let x = -176; x <= 176; x += 5.5) {
    const z = Math.max(36, ...CYL_X.map((c) => (Math.abs(x - c) < 53 ? Math.sqrt(53 * 53 - (x - c) ** 2) : 0)));
    scallop.push([x, -z]);
  }
  const barrels = [...scallop, ...scallop.map(([x, z]) => [x, -z] as P2).reverse()];
  g.add("fonte", extY(barrels, 72, 190, { holes: boreHoles(40), smooth: 40 }));

  const deck = roundRect(2 * HALF, 140, 9);
  const holes = [...boreHoles(40), ...boltHoles(6.5), ...waterHoles()];
  g.add("fonte", extY(deck, 188, DECK - 0.4, { holes }));
  g.add("usine", extY(deck, DECK - 0.4, DECK, { holes }));

  // Faces d'extrémité ; celle de la distribution porte le logement de pompe à eau.
  const front = hullOfCircles([[-64, 70, 8], [64, 70, 8], [-64, 198, 8], [64, 198, 8], [PUMP.z, PUMP.y, 37]], 24);
  g.add("fonte", extX(front, -HALF, -176, { holes: [circle(PUMP.z, PUMP.y, 30, 32)] }));
  g.add("fonte", pipe(37, 30, [-176, PUMP.y, PUMP.z], [-150, PUMP.y, PUMP.z]), cyl(37, [-152, PUMP.y, PUMP.z], [-148, PUMP.y, PUMP.z]));
  g.add("fonte", extX(roundRect(144, 144, 8, 0, 134), 176, HALF));

  // Carter-cylindres : plafond percé, deux flancs, cinq cloisons de paliers.
  g.add("fonte", extY(roundRect(2 * HALF, 130, 6), 62, 74, { holes: boreHoles(40) }));
  const wall: P2[] = [[54, 78], [62, 78], [93, 52], [93, -50], [84, -50], [84, 48], [56, 70]];
  const wallR = roundCorners(wall, [0, 6, 10, 0, 0, 8, 4]);
  g.add("fonte", extX(wallR, -HALF, HALF), extX(mirror(wallR), -HALF, HALF));
  const web: P2[] = [
    [-85, 0], [-27, 0], ...arc(0, 0, 27, Math.PI, 0, 20).slice(1, -1), [27, 0], [85, 0], [85, 48], [58, 71], [-58, 71], [-85, 48],
  ];
  for (const x of MAIN_X) {
    const end = Math.abs(x) > 100;
    const [a, b] = !end ? [x - 10, x + 10] : x < 0 ? [-HALF, -162] : [162, HALF];
    g.add("fonte", extX(web, a, b));
    g.add("bronze", latheX([[25.1, x - 9], [27, x - 9], [27, x + 9], [25.1, x + 9]], 20, { closed: true, from: -Math.PI / 2, to: Math.PI / 2 }));
  }
  // Semelle du carter d'huile.
  for (const s of [1, -1]) g.add("fonte", box(2 * HALF, 7, 15, [0, -46.5, s * 91], 1));

  // Bride de boîte de vitesses, ouverte vers le bas pour laisser sortir le vilebrequin.
  const ear = roundCorners([[88, -50], [120, -50], [132, -8], [122, 62], [84, 138], [66, 142], [66, 70], [88, 50]], [0, 8, 20, 20, 14, 6, 0, 0]);
  for (const s of [1, -1]) {
    const p = s > 0 ? ear : mirror(ear);
    g.add("fonte", extX(p, 176, 188, { bevel: 1.2, holes: [[118, 0], [108, 66], [76, 126], [108, -38]].map(([z, y]) => circle(s * z, y, 5.5, 14)) }));
  }

  // Détails de fonderie : nervures, pastilles de dessablage, bossages, rampe d'huile.
  for (const s of [1, -1]) {
    for (const x of [-129, -86, -43, 0, 43, 86, 129]) g.add("fonte", box(7, 92, 6, [x, 2, s * 95], 1.5));
    g.add("fonte", box(2 * HALF - 8, 7, 5, [0, 14, s * 95], 1.5));
    for (const x of CYL_X) {
      g.add("fonte", pipe(18, 14.5, [x, 124, s * 50], [x, 124, s * 54.5], 28));
      g.add("acierSombre", cyl(14.6, [x, 124, s * 50], [x, 124, s * 53.4], { seg: 28, bevel: 1 }));
    }
    for (const x of MAIN_X) g.add("fonte", cyl(11, [x, 74, s * 33], [x, 190, s * 33], { seg: 16 }));
  }
  g.add("fonte", cyl(10, [-HALF + 4, 68, -66], [HALF - 4, 68, -66], { seg: 18, bevel: 1 }));
  g.add("fonte", cyl(33, [112, 5, -90], [112, 5, -105], { seg: 32, bevel: 1.5 }));
  g.add("usine", cyl(30, [112, 5, -105], [112, 5, -105.4], { seg: 32 }), cyl(9, [112, 5, -105], [112, 5, -118], { seg: 16 }));
  for (const x of [-110, 110]) for (const y of [-30, 30]) g.add("fonte", cyl(15, [x, y, 92], [x, y, 104], { seg: 20, bevel: 1 }));

  // Chemises : la surface de glissement des pistons.
  for (const x of CYL_X) g.add("chemise", pipe(40.2, BORE / 2, [x, 66, 0], [x, DECK - 0.1, 0], 48));

  return { pivot: [0, 90, 0], still: g };
}

/** Support : berceau solidaire du bloc et potence fixe, derrière le moteur. */
export function stand(): { cradle: GeoSet; post: GeoSet } {
  const cradle = new GeoSet(), post = new GeoSet();
  const cy = 90;
  for (const x of [-110, 110])
    for (const y of [-30, 30]) {
      const up = y > 0;
      cradle.add("support", tube(curve([[x, y, 104], [x, y, 150], [x * 0.62, cy + (up ? -14 : -44), 215], [x * 0.42, cy + (up ? 12 : -26), 262]], 8), 9, 14));
      cradle.add("acierSombre", cyl(15, [x, y, 104], [x, y, 111], { seg: 20, bevel: 1 }));
    }
  cradle.add("support", cyl(72, [0, cy, 258], [0, cy, 270], { seg: 48, bevel: 2 }));
  cradle.add("acier", cyl(30, [0, cy, 270], [0, cy, 330], { seg: 32, bevel: 1 }));
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + 0.2;
    cradle.add("acierSombre", cyl(5, [60 * Math.cos(a), cy + 60 * Math.sin(a), 253], [60 * Math.cos(a), cy + 60 * Math.sin(a), 259], { seg: 10 }));
  }
  // Potence : le bas arrive au sol, 1,12 m sous l'axe de rotation.
  const ground = cy - 1120;
  post.add("support", cyl(46, [0, cy, 296], [0, cy, 400], { seg: 36, bevel: 3 }));
  post.add("support", box(90, 1120 + 40, 90, [0, (cy + 40 + ground) / 2, 372], 8));
  post.add("support", box(700, 60, 80, [0, ground + 45, 372], 8), box(80, 60, 900, [0, ground + 45, 20], 8));
  for (const [x, z] of [[-330, 372], [330, 372], [0, -400]])
    post.add("caoutchouc", cyl(38, [x - 14, ground + 38, z], [x + 14, ground + 38, z], { seg: 24, bevel: 3 }));
  return { cradle, post };
}

// ---------------------------------------------------------------- culasse

export function head(): PartShape {
  const g = new GeoSet();
  const side: P2[] = [[70, HEAD], [74, 222], [76, 262], [92, 286], [92, CAM_Y]];
  const inner: P2[] = [[84, CAM_Y], [84, 300]];
  const profile: P2[] = [...side, ...inner, ...mirror(inner), ...mirror(side)];

  // Un cylindre est percé une fois, puis recopié quatre fois.
  const pent: P2[] = [[-38.6, 200], [38.6, 200], [38.6, 207.6], [0, 220.2], [-38.6, 207.6]];
  const chamber = Solid.from(extX(pent, -39, 39)).intersect(cyl(38.4, [0, 199, 0], [0, 230, 0], { seg: 36 })).toGeo();
  const at = (x: number, s: Side, from: number, to: number, r: number, seg: number) =>
    cyl(r, alongValve(x, s, from), alongValve(x, s, to), { seg });
  const each = (f: (x: number, s: Side) => Geo) => SIDES.flatMap((s) => [f(-VALVE_X, s), f(VALVE_X, s)]);
  const port = (s: Side) => {
    const h = s === "in" ? 13 : 12;
    return extrude(roundRect(46, 2 * h, h - 0.5, 0, 243, 6), 90, {}).move(0, 0, 20).scale(1, 1, sideSign(s));
  };
  const slice = Solid.from(extX(profile, -43, 43, { smooth: 20 }))
    .drill(
      chamber,
      ...each((x, s) => at(x, s, 51, 132, LIFTER.r + 0.2, 22)),
      cyl(12.6, [0, 232, 0], [0, 345, 0], { seg: 22 }),
      ...[-43, 43].flatMap((x) => [-33, 33].map((z) => cyl(6.5, [x, 200, z], [x, 345, z], { seg: 12 }))),
    )
    .drill(
      ...each((x, s) => at(x, s, -6, 30, VALVE_R[s] - 1.6, 20)),
      cyl(7.2, [0, 210, 0], [0, 233, 0], { seg: 16 }),
      ...[-43, 43].flatMap((x) => [-33, 33].map((z) => cyl(9.6, [x, 285, z], [x, 345, z], { seg: 16 }))),
    )
    .drill(port("in"), port("ex"))
    .drill(...each((x, s) => at(x, s, 12, 53, 3.4, 8)))
    .toGeo()
    // Les plans de recopie, entre deux cylindres, ne se voient jamais.
    .split((x, _y, _z, nx) => Math.abs(nx) > 0.99 && Math.abs(Math.abs(x) - 43) < 0.01)[1];

  const [joint, rest] = slice.split((_x, y, _z, _nx, ny) => (ny < -0.99 && y < HEAD + 0.01) || (ny > 0.99 && y > CAM_Y - 0.01));
  for (const x of CYL_X) {
    g.add("alu", rest.clone().move(x, 0, 0));
    g.add("usine", joint.clone().move(x, 0, 0));
  }

  // Extrémités : une amorce de profil, puis la cloison qui porte les bouts d'arbres.
  const endWall: P2[] = [
    ...side,
    [CAM_Z + 13.8, CAM_Y],
    ...arc(CAM_Z, CAM_Y, 13.8, 0, -Math.PI, 14).slice(1, -1),
    [CAM_Z - 13.8, CAM_Y],
    [-CAM_Z + 13.8, CAM_Y],
    ...arc(-CAM_Z, CAM_Y, 13.8, 0, -Math.PI, 14).slice(1, -1),
    [-CAM_Z - 13.8, CAM_Y],
    ...mirror(side),
  ];
  const stub = Solid.from(extX(profile, 172, 180, { smooth: 20 }))
    .drill(...[-33, 33].map((z) => cyl(6.5, [172, 200, z], [172, 345, z], { seg: 12 })))
    .drill(...[-33, 33].map((z) => cyl(9.6, [172, 285, z], [172, 345, z], { seg: 16 })))
    .toGeo();
  g.add("alu", stub, stub.clone().mirrorX(), extX(endWall, -HALF, -180), extX(endWall, 180, HALF));

  // Paliers d'arbres à cames, sièges de soupapes, brides des conduits.
  for (const x of MAIN_X)
    for (const s of [1, -1]) {
      const saddle: P2[] = [[43.5, 298], [84, 298], [84, CAM_Y], [CAM_Z + 13.7, CAM_Y], ...arc(CAM_Z, CAM_Y, 13.7, 0, -Math.PI, 14).slice(1, -1), [CAM_Z - 13.7, CAM_Y], [43.5, CAM_Y]];
      const w = Math.abs(x) > 100 ? 7 : 8;
      g.add("alu", extX(s > 0 ? saddle : mirror(saddle), x - w, x + w));
    }
  for (const x of CYL_X)
    for (const s of SIDES)
      for (const dx of [-VALVE_X, VALVE_X])
        g.add("acier", pipe(VALVE_R[s] + 0.6, VALVE_R[s] - 1.6, alongValve(x + dx, s, 0.6), alongValve(x + dx, s, 6), 24));
  const flange = roundCorners([[-168, 222], [168, 222], [168, 264], [-168, 264]], 8);
  const ports = (h: number) => CYL_X.map((x) => roundRect(46, 2 * h, h - 0.5, x, 243, 6));
  g.add("usine", extZ(flange, 74, 78, { holes: ports(13) }), extZ(flange, -78, -74, { holes: ports(12) }));
  // Bossages taraudés qui reçoivent les vis du couvre-culasse.
  for (const x of COVER_X)
    for (const s of [1, -1]) {
      g.add("alu", cyl(5, [x, CAM_Y - 34, s * 92], [x, CAM_Y, s * 99], { seg: 20, r1: 8 }));
      g.add("acierSombre", cyl(3.2, [x, CAM_Y, s * 99], [x, CAM_Y + 0.15, s * 99], { seg: 14 }));
    }
  // Bouchons d'extrémité et anneau de levage.
  for (const y of [240, 275]) g.add("acierSombre", cyl(11, [HALF, y, 0], [HALF + 1.5, y, 0], { seg: 20, bevel: 0.5 }));
  return { pivot: [0, 268, 0], still: g };
}

export function gasket(): PartShape {
  const g = new GeoSet();
  g.add("joint", extY(roundRect(2 * HALF - 4, 138, 9), DECK, HEAD, { holes: [...boreHoles(40.5), ...boltHoles(7), ...waterHoles()] }));
  for (const x of CYL_X) g.add("cuivre", pipe(42.8, 39.6, [x, DECK - 0.1, 0], [x, HEAD + 0.1, 0], 48));
  return { pivot: [0, DECK, 0], still: g };
}

export function headBolts(): PartShape {
  const g = new GeoSet();
  for (const x of MAIN_X)
    for (const z of [-33, 33]) {
      g.add("acierSombre", bolt([x, 285, z], [0, 1, 0], 9.5, 158, { washer: false, seg: 12 }));
      g.add("acierSombre", cyl(9.2, [x, 285, z], [x, 287, z], { seg: 20 }));
    }
  return { pivot: [0, 285, 0], still: g };
}

// ---------------------------------------------------------------- couvre-culasse

/** Vis du pourtour, communes au couvercle et aux bossages de la culasse. */
const COVER_X = [-170, -86, 0, 86, 170];

export function valveCover(): PartShape {
  const g = new GeoSet();
  const red = "peinture";
  const outer = roundCorners([[96, CAM_Y], [96, 352], [84, 377], [34, 377], [25, 359], [25, 354]], [0, 12, 14, 12, 5, 0], 5);
  const inner = roundCorners([[92, CAM_Y], [92, 351], [81.5, 373], [36.5, 373], [28.5, 356], [28.5, 354]], [0, 10, 12, 10, 4, 0], 5);
  const hump = [...outer, ...inner.reverse()];
  g.add(red, extX(hump, -HALF + 3, HALF - 3, { smooth: 40 }), extX(mirror(hump), -HALF + 3, HALF - 3, { smooth: 40 }));
  g.add(red, extY(roundRect(2 * HALF, 54, 3), 354, 358, { holes: CYL_X.map((x) => circle(x, 0, 14, 28)) }));

  // Tympans : celui de la distribution laisse passer les arbres à cames.
  const top = roundCorners([[96, CAM_Y], [96, 352], [84, 377], [34, 377], [25, 358], [-25, 358], [-34, 377], [-84, 377], [-96, 352], [-96, CAM_Y]], [0, 12, 14, 12, 5, 5, 12, 14, 12, 0], 5);
  const notch = (z: number): P2[] => arc(z, CAM_Y, 14, Math.PI, 0, 14);
  const frontWall = [...top, ...notch(-CAM_Z), ...notch(CAM_Z)];
  g.add(red, extX(frontWall, -HALF, -HALF + 4), extX(top, HALF - 4, HALF));

  for (const x of CYL_X) g.add(red, pipe(15, 12.8, [x, 300, 0], [x, 361, 0], 28));
  // Semelle, vis, nervures usinées.
  for (const s of [1, -1]) {
    g.add(red, box(2 * HALF, 6, 14, [0, CAM_Y + 3, s * 95], 1.2));
    for (const x of COVER_X) {
      g.add(red, cyl(8, [x, CAM_Y, s * 99], [x, CAM_Y + 10, s * 99], { seg: 18, bevel: 1 }));
      g.add("acierSombre", cyl(3.3, [x, CAM_Y + 10, s * 99], [x, CAM_Y + 10.15, s * 99], { seg: 14 }));
    }
    for (let i = -2; i <= 2; i++) g.add("usine", box(300, 3, 3.6, [0, 378, s * CAM_Z + i * 9], 0.8));
  }
  // Demi-lunes d'étanchéité, au bout des arbres à cames.
  for (const z of [-CAM_Z, CAM_Z]) g.add("caoutchouc", extX(arc(z, CAM_Y + 0.5, 13.7, 0, -Math.PI, 14), 182, HALF + 0.6));
  // Bouchon de remplissage d'huile, côté volant.
  g.add(red, cyl(21, [HALF - 26, 374, CAM_Z], [HALF - 26, 381, CAM_Z], { seg: 32, bevel: 1 }));
  const cap = hullOfCircles([[0, 0, 19]], 32);
  g.add("plastique", extY(cap.map(([x, z]) => [x + HALF - 26, z + CAM_Z] as P2), 381, 393, { bevel: 2 }));
  g.add("plastique", box(34, 9, 7, [HALF - 26, 397, CAM_Z], 2));
  const screws = [1, -1].flatMap((s) => COVER_X.map((x): ScrewSpec => ({
    at: [x, CAM_Y + 10.15, s * 99], axis: [0, 1, 0], d: 6, length: 22, size: 8, turns: 2, lift: 16, torque: 9, rank: Math.round(Math.abs(x) / 86),
  })));
  return { pivot: [0, 352, 0], still: g, screws };
}

// ---------------------------------------------------------------- carter d'huile et lubrification

export function oilPan(): PartShape {
  const g = new GeoSet();
  const m = "toleNoire";
  const out = roundCorners(
    [[-172, -52], [-172, -148], [-160, -164], [18, -164], [44, -116], [168, -104], [178, -94], [178, -52]],
    [0, 14, 12, 16, 20, 8, 8, 0], 5,
  );
  const c = 3.5;
  const inn = roundCorners(
    [[-172 + c, -52], [-172 + c, -147], [-158.5, -164 + c], [16, -164 + c], [42, -112.5], [166.5, -104 + c], [178 - c, -92.5], [178 - c, -52]],
    [0, 12, 10, 14, 18, 7, 7, 0], 5,
  );
  g.add(m, extZ([...out, ...inn.reverse()], -83, 83, { smooth: 40 }));
  for (const s of [1, -1]) g.add(m, extZ(out, s * 83 - 1.75, s * 83 + 1.75, { bevel: 1 }));
  g.add(m, extY(roundRect(2 * HALF, 200, 10), -53.5, -50, { holes: [roundRect(348, 164, 6)] }));
  // Emboutis de rigidité.
  for (const x of [-130, -90, -50, -10]) g.add(m, box(10, 60, 5, [x, -112, -85], 2), box(10, 60, 5, [x, -112, 85], 2));
  for (const x of [-160, -96, -32, 32, 96, 160]) for (const z of [-94, 94]) g.add("acierSombre", bolt([x, -53.5, z], [0, -1, 0], 6, 0));
  g.add("cuivre", cyl(12, [-60, -164, 40], [-60, -166, 40], { seg: 20 }));
  g.add("acier", bolt([-60, -166, 40], [0, -1, 0], 14, 0, { washer: false }));
  return { pivot: [0, -95, 0], still: g };
}

export function oilPump(): PartShape {
  const g = new GeoSet();
  const body = hullOfCircles([[0, -106, 24], [-22, -112, 16], [24, -98, 14]], 28);
  g.add("alu", extX(body, -134, -84, { bevel: 2 }));
  g.add("usine", extX(hullOfCircles([[0, -106, 21], [20, -100, 12]], 28), -138, -134, { bevel: 1 }));
  for (const [z, y] of [[-14, -118], [14, -118], [-14, -94], [16, -92]]) g.add("acierSombre", bolt([-138, y, z], [-1, 0, 0], 5, 0));
  // Patte de fixation, entre les bielles 1 et 2.
  g.add("alu", box(14, 52, 44, [-86, -62, 0], 2));
  g.add("acier", cyl(5, [-138, -106, 0], [-152, -106, 0], { seg: 14 }));
  g.add("acierSombre", latheX([[4, -152], [19, -152], [20, -149], [19, -146], [4, -146]], 28, { closed: true }).move(0, -106, 0));
  const suction: P3[] = [[-84, -112, 0], [-68, -114, 0], [-52, -124, 0], [-46, -142, 0]];
  g.add("acier", tube(curve(suction, 8), 8, 14));
  g.add("acier", lathe([[0, 0], [27, 0], [27, 5], [14, 13], [0, 13]], 28).move(-46, -155, 0));
  g.add("grille", lathe([[0, -0.6], [24, -0.6], [24, 0], [0, 0]], 28).move(-46, -155, 0));
  return { pivot: [-86, -106, 0], still: g };
}

export function oilFilter(): PartShape {
  const g = new GeoSet();
  const flutes = circle(0, 0, 38, 24).map(([x, y], i) => (i % 2 ? [x * 0.94, y * 0.94] : [x, y]) as P2);
  g.add("filtre", lathe([[0, 0], [38, 0], [38, 62], [36, 66], [0, 66]], 40).orient([112, 5, -109], [0, 0, -1]));
  g.add("filtre", extrude(flutes, 18, { bevel: 3, smooth: 5 }).move(112, 5, -192));
  g.add("caoutchouc", cyl(33, [112, 5, -106.5], [112, 5, -109], { seg: 32 }));
  g.add("blanc", pipe(38.4, 37.8, [112, 5, -128], [112, 5, -158], 40));
  return { pivot: [112, 5, -148], still: g };
}

export { mirror, SIDES };
