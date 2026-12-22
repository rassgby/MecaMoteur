/** Attelage mobile et distribution : vilebrequin, bielles, pistons, volant, arbres à cames, soupapes, courroie. */
import {
  arc, belt, beltPath, bolt, box, circle, convexHull, curve, cyl, extX, extrude, gear, Geo, GeoSet, hullOfCircles, lathe, latheX,
  pipe, tube, type P2, type P3,
} from "../../../core/geo.ts";
import type { MovingShape, PartShape } from "../../../core/types.ts";
import {
  ACC_X, alongValve, ALTERNATOR, BELT_X, CAM_BASE, CAM_Y, CAM_Z, camLiftAt, CRANK, crankPin, CYL_X, DAMPER_R, lobeAngle,
  LIFTER, MAIN_X, PUMP, pistonPinY, ROD, sideSign, SPRING, SPROCKET, TENSIONER, VALVE_LEN, VALVE_R, VALVE_X, type Side,
} from "./cotes.ts";
import { mirror } from "./fixe.ts";

const [BX0, BX1] = BELT_X;
const spin = (key: string, geos: GeoSet, indices = [0]): MovingShape => ({ key, geos, indices });
const ring8 = Array.from({ length: 8 }, (_, i) => i);

// ---------------------------------------------------------------- vilebrequin et volant

/** Flasque de vilebrequin : bras de manivelle et contrepoids. Maneton vers +Y. */
function crankWeb(): P2[] {
  const arm = convexHull([...circle(0, 0, 34, 40), ...circle(0, CRANK, 28, 40)]);
  const from = Math.PI * 1.13, to = Math.PI * 1.87;
  const full = Math.PI * 2;
  const angle = ([z, y]: P2) => (Math.atan2(y, z) - to + 2 * full) % full;
  // Au-dessus, le contour du bras ; en dessous, l'arc du contrepoids.
  const upper = arm.filter((p) => angle(p) < full - (to - from)).sort((p, q) => angle(p) - angle(q));
  return [...upper, ...arc(0, 0, 64, from, to, 24)];
}

export function crankshaft(): PartShape {
  const g = new GeoSet();
  const web = crankWeb();
  const webDown = web.map(([z, y]) => [-z, -y] as P2);
  CYL_X.forEach((x, i) => {
    const up = i === 0 || i === 3;
    const y = up ? CRANK : -CRANK;
    for (const s of [1, -1]) {
      const [a, b] = s > 0 ? [x + 12, x + 26] : [x - 26, x - 12];
      g.add("acier", extX(up ? web : webDown, a, b, { bevel: 1.5, smooth: 30 }));
    }
    g.add("usine", cyl(21, [x - 12.5, y, 0], [x + 12.5, y, 0], { seg: 36 }));
    g.add("acierSombre", cyl(2.6, [x, y + (up ? 20 : -20), 0], [x, y + (up ? 21.15 : -21.15), 0], { seg: 10 }));
  });
  const journals: [number, number][] = [[-186, -154], [-104, -68], [-18, 18], [68, 104], [154, 184]];
  for (const [a, b] of journals) g.add("usine", cyl(25, [a, 0, 0], [b, 0, 0], { seg: 36 }));
  g.add("usine", latheX([[0, -266], [15, -266], [16, -265], [16, -186], [0, -186]], 32));
  g.add("acier", box(60, 5, 5, [-222, 16.5, 0], 0.6));
  g.add("acier", latheX([[0, 184], [38, 184], [39, 185], [39, 196], [38, 197], [0, 197]], 40));
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    g.add("acierSombre", cyl(4.5, [196, 27 * Math.cos(a), 27 * Math.sin(a)], [197.15, 27 * Math.cos(a), 27 * Math.sin(a)], { seg: 12 }));
  }
  return { pivot: [0, 0, 0], moving: [spin("crank", g)] };
}

export function flywheel(): PartShape {
  const g = new GeoSet();
  g.add("fonteBrute", latheX([[14, 198], [44, 198], [48, 202], [126, 202], [128, 204], [128, 220], [124, 224], [60, 224], [54, 218], [14, 218]], 64, { closed: true }));
  g.add("usine", latheX([[66, 224.05], [120, 224.05], [120, 224.6], [66, 224.6]], 64, { closed: true }));
  g.add("acier", extX(gear(108, 134, 128.5, 0.46), 203, 215, { holes: [circle(0, 0, 122, 64)], smooth: 8 }));
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    g.add("acierSombre", bolt([218, 27 * Math.cos(a), 27 * Math.sin(a)], [1, 0, 0], 9, 20));
  }
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * Math.PI) / 3;
    g.add("acierSombre", cyl(3.5, [224, 123 * Math.cos(a), 123 * Math.sin(a)], [225, 123 * Math.cos(a), 123 * Math.sin(a)], { seg: 10 }));
  }
  return { pivot: [211, 0, 0], moving: [spin("crank", g)] };
}

export function mainCaps(): PartShape {
  const g = new GeoSet();
  const notch = arc(0, 0, 27, 0, -Math.PI, 20);
  const inner: P2[] = [[47, 0], ...notch, [-47, 0], [-47, -22], [-34, -38], [34, -38], [47, -22]];
  const wide: P2[] = [[83.5, 0], ...notch, [-83.5, 0], [-83.5, -50], [83.5, -50]];
  for (const x of MAIN_X) {
    const end = Math.abs(x) > 100;
    const [a, b] = !end ? [x - 10, x + 10] : x < 0 ? [-186, -162] : [162, 186];
    g.add("fonteBrute", extX(end ? wide : inner, a, b, { bevel: 1.2 }));
    g.add("bronze", latheX([[25.1, x - 9], [27, x - 9], [27, x + 9], [25.1, x + 9]], 20, { closed: true, from: Math.PI / 2, to: Math.PI * 1.5 }));
    for (const z of [-38, 38]) {
      if (end) g.add("acierSombre", cyl(8, [x, -51, z], [x, -49, z], { seg: 6 }), cyl(5.5, [x, 0, z], [x, 26, z], { seg: 12 }));
      else {
        g.add("fonteBrute", cyl(11, [x, -30, z], [x, -12, z], { seg: 20 }));
        g.add("acierSombre", bolt([x, -30, z], [0, -1, 0], 11, 56));
      }
    }
  }
  return { pivot: [0, -24, 0], still: g };
}

// ---------------------------------------------------------------- piston, bielle, chapeau

function rodShape(): GeoSet {
  const g = new GeoSet();
  const inner = arc(0, 0, 23, Math.PI, 0, 18);
  const big: P2[] = [
    [23, 0], [37, 0], [37, 13], [31.5, 20], [18, 33], [12, 44], [-12, 44], [-18, 33], [-31.5, 20], [-37, 13], [-37, 0], [-23, 0],
    ...inner.slice(1, -1),
  ];
  g.add("acier", extX(big, -11.5, 11.5, { bevel: 1, smooth: 25 }));
  g.add("acier", extX([[12, 42], [8.5, 126], [-8.5, 126], [-12, 42]], -3, 3));
  // Ailes du profil en I.
  for (const s of [1, -1]) {
    const wing: P2[] = [[12.5, 40], [9, 126], [5.5, 126], [8, 40]];
    g.add("acier", extX(s > 0 ? wing : mirror(wing), -8, 8, { bevel: 1 }));
  }
  g.add("acier", extX(circle(0, ROD, 16, 36), -11.5, 11.5, { bevel: 1, holes: [circle(0, ROD, 11.6, 28)] }));
  g.add("bronze", pipe(11.7, 10.45, [-11.5, ROD, 0], [11.5, ROD, 0], 28));
  g.add("bronze", latheX([[21.1, -10.5], [23, -10.5], [23, 10.5], [21.1, 10.5]], 20, { closed: true, from: -Math.PI / 2, to: Math.PI / 2 }));
  return g;
}

function pistonShape(): GeoSet {
  const g = new GeoSet();
  const groove = (y0: number, y1: number, r: number): P2[] => [[38.6, y0], [r, y0], [r, y1], [38.6, y1]];
  g.add("aluPiston", lathe([
    [0, 21], [31, 21], [33.5, 17], [33.5, -24], [38.7, -24], [38.7, 5],
    ...groove(6, 9.4, 34.5), ...groove(13.5, 15.4, 35.2), ...groove(20, 21.6, 35.2),
    [38.4, 29], [37.6, 30], [27, 30], [25.5, 28.6], [0, 28.6],
  ], 56));
  const seg = (y0: number, y1: number, r0: number): P2[] => [[r0, y0], [39, y0], [39, y1], [r0, y1]];
  g.add("acierSombre", lathe(seg(13.7, 15.2, 35.5), 56, { closed: true }), lathe(seg(20.2, 21.4, 35.5), 56, { closed: true }));
  g.add("acier", lathe(seg(6.2, 7, 34.8), 56, { closed: true }), lathe(seg(8.4, 9.2, 34.8), 56, { closed: true }));
  g.add("usine", cyl(10.4, [-38.2, 0, 0], [38.2, 0, 0], { seg: 28, bevel: 0.8 }));
  for (const s of [1, -1]) g.add("aluPiston", pipe(16, 10.5, [s * 13.5, 0, 0], [s * 34.5, 0, 0], 28));
  // Repère de montage : la flèche se place côté distribution.
  g.add("acierSombre", extrude([[-32, 0], [-28, 3], [-28, 1], [-20, 1], [-20, -1], [-28, -1], [-28, -3]], 0.3).swapYZ().move(0, 28.6, 0));
  return g;
}

export function piston(i: number): PartShape {
  return {
    pivot: [CYL_X[i], pistonPinY(i, 0), 0],
    moving: [spin("piston", pistonShape(), [i]), spin("rod", rodShape(), [i])],
  };
}

export function rodCap(i: number): PartShape {
  const g = new GeoSet();
  const cap: P2[] = [
    [37, 0], ...arc(0, 0, 23, 0, -Math.PI, 18), [-37, 0], [-37, -13], [-30, -18],
    ...arc(0, 0, 32, Math.PI * 1.25, Math.PI * 1.75, 14), [30, -18], [37, -13],
  ];
  g.add("acier", extX(cap, -11.5, 11.5, { bevel: 1, smooth: 25 }));
  g.add("bronze", latheX([[21.1, -10.5], [23, -10.5], [23, 10.5], [21.1, 10.5]], 20, { closed: true, from: Math.PI / 2, to: Math.PI * 1.5 }));
  for (const z of [-30.5, 30.5]) g.add("acierSombre", bolt([0, -15.5, z], [0, -1, 0], 8, 34));
  // Numéro de cylindre : autant de points que son rang, pour ne pas croiser les chapeaux.
  for (let k = 0; k <= i; k++) g.add("blanc", cyl(1.5, [-6 + k * 4, -31.5, 0], [-6 + k * 4, -32.5, 0], { seg: 10 }));
  const p = crankPin(i, 0);
  return { pivot: [CYL_X[i], p.y - 16, 0], moving: [spin("rod", g, [i])] };
}

// ---------------------------------------------------------------- arbres à cames et soupapes

function lobe(): P2[] {
  const out: P2[] = [];
  for (let d = -180; d < 180; d += 5) {
    const a = (d * Math.PI) / 180;
    const h = CAM_BASE + camLiftAt(d);
    const dh = (camLiftAt(d + 0.5) - camLiftAt(d - 0.5)) / (Math.PI / 180);
    // Enveloppe d'un poussoir à fond plat : garantit un contact exact avec la levée calculée.
    out.push([h * Math.sin(a) + dh * Math.cos(a), h * Math.cos(a) - dh * Math.sin(a)]);
  }
  return out;
}

export function camshaft(side: Side): PartShape {
  const g = new GeoSet();
  g.add("acier", cyl(11.5, [-194, 0, 0], [181, 0, 0], { seg: 24 }));
  for (const x of MAIN_X) g.add("usine", cyl(13.5, [x - 8, 0, 0], [x + 8, 0, 0], { seg: 32, bevel: 0.8 }));
  g.add("usine", cyl(13.5, [-194, 0, 0], [-180, 0, 0], { seg: 32, bevel: 0.8 }));
  const outline = lobe();
  CYL_X.forEach((x, i) => {
    const a = lobeAngle(i, side), c = Math.cos(a), s = Math.sin(a);
    // Rotation autour de X : +Y va vers +Z pour un angle positif.
    const turned = outline.map(([z, y]) => [z * c + y * s, y * c - z * s] as P2);
    for (const dx of [-VALVE_X, VALVE_X]) g.add("usine", extX(turned, x + dx - 6.5, x + dx + 6.5, { bevel: 0.8, smooth: 40 }));
  });
  return { pivot: [0, CAM_Y, sideSign(side) * CAM_Z], moving: [spin(side === "in" ? "camIn" : "camEx", g)] };
}

export function camCaps(): PartShape {
  const g = new GeoSet();
  const w = CAM_Y;
  const cap: P2[] = [
    [84, w], [84, w + 9], [CAM_Z + 13, w + 21], [CAM_Z - 13, w + 21], [43.5, w + 9], [43.5, w], [CAM_Z - 13.7, w],
    ...arc(CAM_Z, w, 13.7, Math.PI, 0, 16).slice(1, -1), [CAM_Z + 13.7, w],
  ];
  for (const s of [1, -1]) {
    for (const x of MAIN_X) {
      const k = Math.abs(x) > 100 ? 7 : 8;
      g.add("alu", extX(s > 0 ? cap : mirror(cap), x - k, x + k, { bevel: 0.8 }));
      for (const z of [47.5, 79.5]) g.add("acierSombre", bolt([x, w + 9, s * z], [0, 1, 0], 5.5, 22, { washer: false }));
    }
    g.add("alu", box(330, 6, 5, [0, w + 4, s * 82], 0.8));
  }
  return { pivot: [0, w + 10, 0], still: g };
}

/** Axe local : +Y le long de la tige, origine à la tête de soupape (sauf ressort : à sa base). */
export function valves(side: Side): PartShape {
  const g = new GeoSet(), r = VALVE_R[side];
  g.add(side === "in" ? "acier" : "acierChaud", lathe([
    [0, 0], [r - 0.6, 0], [r, 0.8], [r, 2], [r - 2.2, 4.4], [r * 0.45, 8], [4.4, 14], [3, 24], [3, VALVE_LEN - 7], [2.4, VALVE_LEN - 6.2],
    [2.4, VALVE_LEN - 4.6], [3, VALVE_LEN - 3.8], [3, VALVE_LEN - 0.6], [2.4, VALVE_LEN], [0, VALVE_LEN],
  ], 24));
  return { pivot: alongValve(0, side, 40), moving: [spin(`valve:${side}`, g, ring8)] };
}

export function springs(): PartShape {
  const spring = new GeoSet(), seat = new GeoSet();
  const len = SPRING.to - SPRING.from, turns = 5.5, n = 78;
  const path: P3[] = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, a = t * turns * Math.PI * 2;
    // Spires jointives aux deux bouts, comme sur un vrai ressort rectifié.
    const e = t < 0.12 ? t * 0.35 : t > 0.88 ? 1 - (1 - t) * 0.35 : 0.042 + ((t - 0.12) / 0.76) * 0.916;
    return [10.4 * Math.cos(a), 1.6 + e * (len - 3.2), 10.4 * Math.sin(a)];
  });
  spring.add("ressort", tube(path, 1.6, 6));
  seat.add("acierSombre", lathe([[3.1, SPRING.to], [12.6, SPRING.to], [12.8, SPRING.to + 1.6], [8, SPRING.to + 2.4], [6.2, SPRING.to + 5], [3.1, SPRING.to + 5]], 20, { closed: true }));
  const sides: Side[] = ["in", "ex"];
  return {
    pivot: [0, 288, 0],
    moving: sides.flatMap((s) => [spin(`spring:${s}`, spring, ring8), spin(`seat:${s}`, seat, ring8)]),
  };
}

export function lifters(): PartShape {
  const g = new GeoSet(), { from, to, r } = LIFTER;
  g.add("usine", lathe([[0, to - 3.2], [r - 1.8, to - 3.2], [r - 1.8, from], [r, from], [r, to - 0.8], [r - 0.8, to], [0, to]], 28));
  return { pivot: [0, 312, 0], moving: (["in", "ex"] as Side[]).map((s) => spin(`lifter:${s}`, g, ring8)) };
}

// ---------------------------------------------------------------- distribution

function sprocket(teeth: number, r: number, hub: number, windows: number): Geo {
  const holes = [circle(0, 0, hub * 0.45, 20)];
  const mid = (r - 7 + hub) / 2, w = (r - 7 - hub) / 2 - 2;
  for (let i = 0; i < windows; i++) {
    const a = (i * 2 * Math.PI) / windows, h = ((Math.PI / windows) * 0.7);
    holes.push([...arc(0, 0, mid + w, a - h, a + h, 6), ...arc(0, 0, mid - w, a + h, a - h, 6)]);
  }
  const g = new Geo();
  g.add(extX(gear(teeth, r, r - 2.6), BX0, BX1, { holes: [circle(0, 0, r - 7, 40)], smooth: 12 }));
  g.add(extX(circle(0, 0, r - 6.5, 40), BX0 + 6, BX1 - 6, { holes }));
  g.add(extX(circle(0, 0, hub, 28), BX0 + 2, BX1, { bevel: 1, holes: [circle(0, 0, hub * 0.45, 20)] }));
  return g;
}

export function camSprocket(side: Side): PartShape {
  const g = new GeoSet();
  g.add("acier", sprocket(44, SPROCKET.cam, 17, 5));
  g.add("acierSombre", bolt([BX0 + 2, 0, 0], [-1, 0, 0], 12, 24));
  g.add("blanc", cyl(2, [BX0 - 0.4, 45.5, 0], [BX0 + 6, 45.5, 0], { seg: 12 }));
  return { pivot: [-206, CAM_Y, sideSign(side) * CAM_Z], moving: [spin(side === "in" ? "camIn" : "camEx", g)] };
}

export function crankSprocket(): PartShape {
  const g = new GeoSet();
  g.add("acier", extX(gear(22, SPROCKET.crank, SPROCKET.crank - 2.6), BX0, BX1, { holes: [circle(0, 0, 16.2, 28)], smooth: 12 }));
  for (const [a, b] of [[BX0 - 2, BX0], [BX1, BX1 + 2]]) g.add("acier", extX(circle(0, 0, 31, 40), a, b, { holes: [circle(0, 0, 16.2, 28)] }));
  g.add("blanc", cyl(1.8, [BX0 - 2.4, 26, 0], [BX0 - 1, 26, 0], { seg: 12 }));
  return { pivot: [-206, 0, 0], moving: [spin("crank", g)] };
}

const timingPath = () =>
  beltPath([
    { z: 0, y: 0, r: SPROCKET.crank },
    { z: PUMP.z, y: PUMP.y, r: SPROCKET.pump },
    { z: CAM_Z, y: CAM_Y, r: SPROCKET.cam },
    { z: -CAM_Z, y: CAM_Y, r: SPROCKET.cam },
    { z: TENSIONER.z, y: TENSIONER.y, r: SPROCKET.tensioner + 3, back: true },
  ]);

export function timingBelt(): PartShape {
  const g = new GeoSet();
  const b = belt(timingPath(), BX0 + 1, BX1 - 1, -0.6, 2.4, 28);
  g.add("courroieCrantee", b.inside).add("courroie", b.outside);
  return { pivot: [-206, 190, 0], still: g };
}

export function accessoryBelt(): PartShape {
  const g = new GeoSet();
  const path = beltPath([{ z: 0, y: 0, r: DAMPER_R - 2 }, { z: ALTERNATOR.z, y: ALTERNATOR.y, r: ALTERNATOR.r - 2 }]);
  const b = belt(path, ACC_X[0] + 1, ACC_X[1] - 1, 0, 3.6, 28);
  g.add("courroie2", b.inside, b.outside);
  return { pivot: [-243, 38, -76], still: g };
}

export function tensioner(): PartShape {
  const still = new GeoSet(), roll = new GeoSet();
  const { y, z } = TENSIONER;
  still.add("acier", extX(hullOfCircles([[z, y, 15], [z + 26, y + 34, 9], [z + 22, y - 26, 8]], 24), -190, -186, { bevel: 0.8 }));
  still.add("acierSombre", bolt([-190, y + 34, z + 26], [-1, 0, 0], 8, 0), bolt([BX0 + 1, y, z], [-1, 0, 0], 10, 24));
  still.add("ressort", tube(curve([[-193, y - 8, z - 6], [-193, y - 24, z + 4], [-193, y - 26, z + 22]], 8), 1.6, 8));
  roll.add("usine", latheX([[8, BX0 + 1], [SPROCKET.tensioner, BX0 + 1], [SPROCKET.tensioner, BX1 - 1], [8, BX1 - 1]], 40, { closed: true }));
  roll.add("acierSombre", latheX([[9, BX0 + 0.4], [17, BX0 + 0.4], [17, BX0 + 1.2], [9, BX0 + 1.2]], 32, { closed: true }));
  roll.add("blanc", cyl(1.6, [BX0 + 0.2, 20.5, 0], [BX0 + 2, 20.5, 0], { seg: 10 }));
  return { pivot: [-202, y, z], still, moving: [spin("tensioner", roll)] };
}

export function waterPump(): PartShape {
  const still = new GeoSet(), rot = new GeoSet();
  const { y, z } = PUMP;
  const lugs: [number, number, number][] = [0, 1, 2].map((i) => {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    return [z + 36 * Math.cos(a), y + 36 * Math.sin(a), 8];
  });
  still.add("alu", extX(hullOfCircles([[z, y, 34], ...lugs], 28), -191.5, -186, { bevel: 1 }));
  still.add("alu", cyl(29.4, [-186, y, z], [-166, y, z], { seg: 36, bevel: 1 }));
  for (const [lz, ly] of lugs) still.add("acierSombre", bolt([-191.5, ly, lz], [-1, 0, 0], 6, 0));
  rot.add("acier", cyl(8, [BX1 - 1, 0, 0], [-160, 0, 0], { seg: 20 }));
  rot.add("acier", extX(gear(21, SPROCKET.pump, SPROCKET.pump - 2.6), BX0, BX1, { smooth: 12, bevel: 0 }));
  rot.add("acierSombre", cyl(9, [BX0 - 1.5, 0, 0], [BX0, 0, 0], { seg: 24, bevel: 0.6 }));
  rot.add("blanc", cyl(1.6, [BX0 - 0.4, 17, 0], [BX0 + 1, 17, 0], { seg: 10 }));
  rot.add("bronze", cyl(26, [-164, 0, 0], [-161.5, 0, 0], { seg: 32 }));
  for (let i = 0; i < 6; i++) rot.add("bronze", box(8, 17, 2.4, [-157.5, 15.5, 0], 0.4).rotX((i * Math.PI) / 3));
  return { pivot: [-190, y, z], still, moving: [spin("pump", rot)] };
}
