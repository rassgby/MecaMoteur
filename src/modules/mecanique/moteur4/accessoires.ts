/** Accessoires montés autour du moteur : carter de distribution, poulies, alternateur, alimentation, allumage, échappement. */
import {
  bolt, box, circle, curve, cyl, extX, extY, extZ, Geo, GeoSet, hullOfCircles, lathe, latheX, pipe, roundRect, tube, type P2, type P3,
} from "../../../core/geo.ts";
import type { PartShape } from "../../../core/types.ts";
import { ACC_X, ALTERNATOR, CAM_Y, CAM_Z, CYL_X, DAMPER_R, PUMP, SPROCKET, TENSIONER } from "./cotes.ts";

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function timingCover(): PartShape {
  const g = new GeoSet();
  const hull = (e: number) =>
    hullOfCircles([
      [CAM_Z, CAM_Y, SPROCKET.cam + 8 + e], [-CAM_Z, CAM_Y, SPROCKET.cam + 8 + e], [PUMP.z, PUMP.y, 42 + e],
      [TENSIONER.z, TENSIONER.y, 30 + e], [0, 0, 42 + e],
    ], 44);
  const crankHole = circle(0, 0, 34, 36);
  g.add("plastique", extX(hull(0), -229, -225.5, { holes: [crankHole], bevel: 1.2 }));
  g.add("plastique", extX(hull(0), -226.5, -189, { holes: [hull(-3)] }));
  g.add("plastique", extX(hull(7), -192.5, -189, { holes: [hull(-3)], bevel: 0.6 }));
  // Reliefs concentriques au droit des poulies, nervures.
  for (const s of [1, -1]) {
    for (const r of [30, 46]) g.add("plastique", pipe(r, r - 3, [-231, CAM_Y, s * CAM_Z], [-228, CAM_Y, s * CAM_Z], 40));
    g.add("plastique", cyl(11, [-232, CAM_Y, s * CAM_Z], [-228, CAM_Y, s * CAM_Z], { seg: 28, bevel: 1 }));
  }
  g.add("plastique", pipe(37, 34, [-232, 0, 0], [-226, 0, 0], 36));
  for (const [y, w] of [[226, 150], [208, 138], [190, 126]]) g.add("plastique", box(3, 5, w, [-229.5, y, 0], 1));
  const lugs: [number, number][] = [[114, CAM_Y + 22], [-114, CAM_Y + 22], [101, 190], [-104, 190], [58, 18], [-54, 18]];
  for (const [z, y] of lugs) {
    g.add("plastique", cyl(9, [-196, y, z], [-189, y, z], { seg: 20, bevel: 0.6 }));
    g.add("acierSombre", bolt([-196, y, z], [-1, 0, 0], 6, 0));
  }
  return { pivot: [-210, 200, 0], still: g };
}

export function damper(): PartShape {
  const g = new GeoSet();
  const [a, b] = ACC_X, r = DAMPER_R;
  const rim: P2[] = [[r - 14, a - 2], [r, a - 2], [r, a + 1]];
  const pitch = (b - a - 2) / 5;
  for (let i = 0; i < 5; i++) rim.push([r - 4, a + 1 + (i + 0.5) * pitch], [r, a + 1 + (i + 1) * pitch]);
  rim.push([r, b + 2], [r - 14, b + 2]);
  g.add("acierSombre", latheX(rim, 56, { closed: true, smooth: 10 }));
  g.add("caoutchouc", latheX([[r - 18, a - 1], [r - 14, a - 1], [r - 14, b + 1], [r - 18, b + 1]], 56, { closed: true }));
  g.add("acierSombre", latheX([[16.2, a + 4], [24, a - 2], [28, a + 6], [r - 18, a + 6], [r - 18, b - 2], [24, b], [22, b + 6], [16.2, b + 6]], 48, { closed: true }));
  g.add("acier", cyl(24, [a - 4, 0, 0], [a + 5, 0, 0], { seg: 32, bevel: 1 }), bolt([-266, 0, 0], [-1, 0, 0], 16, 0));
  g.add("acier", cyl(16, [-266, 0, 0], [a - 4, 0, 0], { seg: 28 }));
  g.add("blanc", box(16, 2.6, 2.6, [(a + b) / 2, r - 1, 0]));
  return { pivot: [(a + b) / 2, 0, 0], moving: [{ key: "crank", geos: g, indices: [0] }] };
}

export function alternator(): PartShape {
  const g = new GeoSet(), rot = new GeoSet();
  const { y, z, r } = ALTERNATOR;
  const at = (geo: Geo) => geo.move(0, y, z);
  g.add("alu", at(latheX([[0, -182], [40, -182], [54, -176], [57, -170], [57, -150], [0, -150]], 44)));
  g.add("acierSombre", at(latheX([[0, -150], [55, -150], [55, -122], [0, -122]], 44)));
  g.add("alu", at(latheX([[0, -122], [57, -122], [57, -100], [52, -90], [0, -90]], 44)));
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9;
    g.add("caoutchouc", at(box(14, 3, 6, [-160, 56, 0], 0.5).rotX(a)), at(box(12, 3, 6, [-110, 56, 0], 0.5).rotX(a)));
    if (i % 2 === 0) g.add("alu", at(box(3, 22, 4, [-183, 34, 0], 0.8).rotX(a)));
  }
  g.add("plastique", at(cyl(36, [-90, 0, 0], [-76, 0, 0], { seg: 32, bevel: 3 })), at(box(16, 12, 26, [-74, 22, 0], 2)));
  g.add("bronze", at(cyl(4, [-76, -16, 14], [-62, -16, 14], { seg: 12 })));
  // Pattes de fixation vers le bloc.
  const arm = hullOfCircles([[z + 40, y + 38, 13], [-58, 146, 13]], 20);
  const foot = hullOfCircles([[z + 34, y - 44, 13], [-96, 20, 13]], 20);
  g.add("alu", extX(arm, -170, -156, { bevel: 1.5 }), extX(foot, -166, -146, { bevel: 1.5 }));
  g.add("acierSombre", bolt([-170, 146, -58], [-1, 0, 0], 8, 0), bolt([-166, 20, -96], [-1, 0, 0], 8, 0));
  const [a, b] = ACC_X;
  const rim: P2[] = [[8, a - 2], [r, a - 2], [r, a + 1]];
  const pitch = (b - a - 2) / 5;
  for (let i = 0; i < 5; i++) rim.push([r - 4, a + 1 + (i + 0.5) * pitch], [r, a + 1 + (i + 1) * pitch]);
  rim.push([r, b + 2], [8, b + 2]);
  rot.add("acier", latheX(rim, 40, { closed: true, smooth: 10 }), cyl(8.5, [a - 6, 0, 0], [-180, 0, 0], { seg: 20, bevel: 1 }));
  rot.add("acierSombre", bolt([a - 2, 0, 0], [-1, 0, 0], 13, 0));
  for (let i = 0; i < 9; i++) rot.add("acierSombre", box(12, 16, 2, [-190, 36, 0], 0.4).rotX((i * 2 * Math.PI) / 9));
  return { pivot: [-140, y, z], still: g, moving: [{ key: "alternator", geos: rot, indices: [0] }] };
}

// ---------------------------------------------------------------- allumage

export function coilRail(): PartShape {
  const g = new GeoSet();
  g.add("plastique", box(330, 22, 36, [0, 373, 0], 4));
  for (const x of CYL_X) {
    g.add("plastique", box(48, 6, 28, [x, 386, 0], 2.5));
    g.add("caoutchouc", lathe([[0, 292], [9, 292], [9, 330], [12, 334], [12, 362], [0, 362]], 24).move(x, 0, 0));
    g.add("orange", box(20, 1.2, 5, [x, 389.4, 0], 0.4));
  }
  for (const x of [-86, 86]) g.add("acierSombre", bolt([x, 384, 0], [0, 1, 0], 6, 0));
  g.add("plastique", box(26, 16, 24, [176, 374, 0], 3));
  for (const z of [-7, 0, 7]) g.add("cable", tube(curve([[186, 374, z], [204, 376, z], [216, 366, z * 1.2], [220, 346, z * 1.4]], 8), 1.8, 8));
  g.add("plastique", box(16, 22, 26, [220, 336, 0], 3));
  return { pivot: [0, 373, 0], still: g };
}

export function sparkPlug(i: number): PartShape {
  const g = new GeoSet(), x = CYL_X[i];
  const thread: P2[] = [[0, 214], [5.4, 214]];
  for (let y = 215; y < 231; y += 1.6) thread.push([6.8, y], [6, y + 0.8]);
  thread.push([6.8, 232], [0, 232]);
  g.add("acier", lathe(thread, 20, { smooth: 5 }));
  g.add("acier", lathe([[0, 232], [9.5, 232], [10, 234], [8.5, 236], [0, 236]], 24));
  g.add("acier", extY(circle(0, 0, 11, 6), 236, 246, { bevel: 1, smooth: 10 }));
  g.add("acier", lathe([[0, 246], [8, 246], [7, 250], [0, 250]], 24));
  g.add("ceramique", lathe([[0, 250], [6, 250], [5.6, 256], [6, 258], [5.4, 260], [5.8, 262], [5.2, 264], [5.4, 280], [4, 284], [0, 284]], 24));
  g.add("acier", lathe([[0, 284], [3.4, 284], [3.4, 287], [2.4, 289], [3.4, 291], [3, 294], [0, 294]], 16));
  g.add("ceramique", cyl(3, [0, 212, 0], [0, 214, 0], { seg: 16 }));
  g.add("bronze", cyl(1.2, [0, 210, 0], [0, 212, 0], { seg: 10 }));
  g.add("acier", tube(curve([[5, 214, 0], [5, 209, 0], [3.5, 208, 0], [-1, 208, 0]], 5), 1, 8));
  for (const part of g.map.values()) part.move(x, 0, 0);
  return { pivot: [x, 252, 0], still: g };
}

// ---------------------------------------------------------------- admission et injection

export function fuelRail(): PartShape {
  const g = new GeoSet();
  const ry = 298, rz = 132;
  g.add("usine", cyl(9, [-158, ry, rz], [158, ry, rz], { seg: 24, bevel: 1.5 }));
  g.add("acier", tube(curve([[-158, ry, rz], [-178, ry, rz], [-190, ry + 14, rz], [-190, ry + 36, rz - 4]], 8), 5, 12));
  for (const x of CYL_X) {
    const tip: P3 = [x, 256, 109], top: P3 = [x, ry - 4, rz - 2];
    const p = (t: number): P3 => [x, lerp(tip[1], top[1], t), lerp(tip[2], top[2], t)];
    g.add("acier", cyl(4, p(0), p(0.28), { seg: 16 }));
    g.add("vert", cyl(7, p(0.26), p(0.72), { seg: 20, bevel: 1 }));
    g.add("caoutchouc", cyl(6, p(0.72), p(0.82), { seg: 18 }));
    g.add("acier", cyl(8, p(0.8), p(1), { seg: 18 }));
    g.add("vert", box(12, 12, 16, [x, lerp(tip[1], top[1], 0.56) + 6, lerp(tip[2], top[2], 0.56) - 10], 1.5));
  }
  for (const x of [-86, 86]) {
    g.add("usine", box(16, 5, 34, [x, ry - 9, rz - 16], 1.5));
    g.add("acierSombre", bolt([x, ry - 6.5, rz - 26], [0, 1, 0], 7, 26));
  }
  return { pivot: [0, 290, 128], still: g };
}

export function intakeManifold(): PartShape {
  const g = new GeoSet();
  const oval = (x: number, w: number, h: number) => roundRect(w, h, h / 2 - 0.5, x, 243, 6);
  const flange = roundRect(336, 44, 10, 0, 243);
  g.add("plastique", extZ(flange, 78, 90, { bevel: 1.5, holes: CYL_X.map((x) => oval(x, 46, 26)) }));
  for (const x of CYL_X) {
    const path = curve([[x, 243, 84], [x, 242, 112], [x, 240, 146], [x * 0.97, 248, 180], [x * 0.94, 274, 204], [x * 0.94, 300, 212]], 7);
    const runner = tube(path, 17, 20);
    g.add("plastique", runner);
    g.add("caoutchouc", pipe(24, 22.6, [x, 243, 77.4], [x, 243, 78.4], 24).move(-x, 0, 0).scale(1.15, 1, 1).move(x, 0, 0));
  }
  for (const x of [-86, 0, 86]) {
    g.add("plastique", box(5, 30, 60, [x, 250, 172], 1.5));
    g.add("acierSombre", bolt([x, 228, 90], [0, 0, 1], 8, 0), bolt([x, 258, 90], [0, 0, 1], 8, 0));
  }
  // Plénum et boîtier papillon.
  g.add("plastique", latheX([[0, -168], [30, -168], [42, -160], [44, -150], [44, 138], [40, 150], [32, 154], [0, 154]], 40).move(0, 318, 216));
  for (let x = -130; x <= 120; x += 25) g.add("plastique", latheX([[43, x], [46.5, x + 1], [46.5, x + 4], [43, x + 5]], 40, { closed: true }).move(0, 318, 216));
  const throttle: P3 = [154, 318, 216];
  g.add("alu", extX(roundRect(78, 78, 12, throttle[2], throttle[1]), 154, 162, { bevel: 1.5, holes: [circle(throttle[2], throttle[1], 27, 32)] }));
  g.add("alu", pipe(33, 27, [160, 318, 216], [204, 318, 216], 40), pipe(35, 32, [197, 318, 216], [203, 318, 216], 40));
  g.add("bronze", cyl(26.6, [180.5, 318, 216], [182, 318, 216], { seg: 36 }));
  g.add("acier", cyl(3, [181, 280, 216], [181, 356, 216], { seg: 12 }));
  g.add("plastique", box(32, 30, 34, [181, 364, 216], 4));
  for (const [dy, dz] of [[29, 29], [29, -29], [-29, 29], [-29, -29]]) g.add("acierSombre", bolt([162, 318 + dy, 216 + dz], [1, 0, 0], 6, 0));
  return { pivot: [0, 285, 170], still: g };
}

export function exhaustManifold(): PartShape {
  const g = new GeoSet();
  const m = "echappement";
  for (const x of CYL_X) {
    const shape = hullOfCircles([[x, 243, 25], [x - 26, 232, 10], [x + 26, 254, 10]], 28);
    g.add(m, extZ(shape, -87, -78, { bevel: 1, holes: [roundRect(42, 24, 11.5, x, 243, 6)] }));
    g.add("acierSombre", bolt([x - 27, 231, -87], [0, 0, -1], 8, 0), bolt([x + 27, 255, -87], [0, 0, -1], 8, 0));
    const end = 40 + (x > 40 ? 1 : -1) * (Math.abs(x) > 100 ? 15 : 7);
    const drop = Math.abs(x) > 100 ? 26 : 0;
    g.add(m, tube(curve([
      [x, 243, -82], [x, 243, -106], [lerp(x, end, 0.18), 236, -128 - drop * 0.5], [lerp(x, end, 0.62), 206, -140 - drop * 0.7],
      [lerp(x, end, 0.94), 168, -142 - drop * 0.3], [end, 140, -142],
    ], 8), 15.5, 18));
  }
  g.add(m, lathe([[0, 92], [27, 92], [27, 112], [36, 140], [36, 150], [30, 158], [0, 158]], 36).move(40, 0, -142));
  g.add(m, extY(hullOfCircles([[40, -142, 34], [40 - 42, -142, 12], [40 + 42, -142, 12]], 28), 82, 92, { bevel: 1, holes: [circle(40, -142, 23, 28)] }));
  for (const s of [1, -1]) g.add("acierSombre", bolt([40 + s * 42, 92, -142], [0, 1, 0], 9, 30));
  // Sonde lambda.
  g.add("acier", cyl(8, [40, 126, -170], [40, 130, -196], { seg: 6 }), cyl(6, [40, 130, -194], [40, 135, -224], { seg: 18, bevel: 1 }));
  g.add("cable", tube(curve([[40, 135, -222], [40, 138, -238], [56, 128, -248], [70, 104, -244]], 8), 2.6, 8));
  g.add("plastique", box(14, 26, 12, [71, 92, -243.5], 2.5));
  return { pivot: [0, 200, -112], still: g };
}
