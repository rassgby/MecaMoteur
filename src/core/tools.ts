/**
 * Outils à main et gant.
 *
 * Repère d'un outil, en mm : l'origine est à l'embouchure de la douille, +Y remonte le long de
 * l'axe de vissage, le manche part vers -Z à la hauteur `height`. La main le tient à `grip`.
 */
import { box, circle, curve, cyl, extY, GeoSet, hullOfCircles, lathe, type P2, type P3, pipe, roundRect, tube } from "./geo.ts";

export interface ToolDef {
  id: string;
  name: string;
  /** Nom court, pour les boutons et le plateau. */
  short: string;
  kind: "ratchet" | "torque" | "driver";
  size: number;
  height: number;
  grip: number;
  /** Longueur du manche, et demi-épaisseur : l'outil se pose sur le flanc. */
  length: number;
  half: number;
}

export const TOOLS: ToolDef[] = [
  { id: "cliquet8", name: "Cliquet, douille de 8", short: "Cliquet 8", kind: "ratchet", size: 8, height: 92, grip: 135, length: 190, half: 16 },
  { id: "cliquet13", name: "Cliquet, douille de 13", short: "Cliquet 13", kind: "ratchet", size: 13, height: 92, grip: 135, length: 190, half: 16 },
  { id: "visseuse8", name: "Visseuse, douille de 8", short: "Visseuse 8", kind: "driver", size: 8, height: 150, grip: 72, length: 128, half: 29 },
  { id: "dynamo8", name: "Clé dynamométrique, douille de 8", short: "Dynamo 8", kind: "torque", size: 8, height: 92, grip: 185, length: 250, half: 18 },
];

/** Douille et rallonge : la partie qui tourne avec la vis. */
function socket(size: number, top: number): GeoSet {
  const g = new GeoSet(), r = size * 0.5 + 3.4, wide = Math.max(r, 7.5);
  g.add("chrome", lathe([[r - 1.2, 0], [r, 1], [r, 13], [wide, 17], [wide, 27], [wide - 1.4, 28.5], [5, 28.5], [5, top]], 28, { smooth: 25 }));
  g.add("chrome", cyl(7.4, [0, 28, 0], [0, 40, 0], { seg: 24, bevel: 1.2 }));
  g.add("acierSombre", extY(circle(0, 0, r - 1.1, 24), 0.2, 0.6, { holes: [circle(0, 0, size * 0.55, 6)] }), cyl(size * 0.56, [0, 4, 0], [0, 4.5, 0], { seg: 6 }));
  // Bague de couleur : on reconnaît la taille d'un coup d'œil.
  g.add(size === 8 ? "orange" : "filtre", pipe(wide + 0.35, wide - 1, [0, 19, 0], [0, 24, 0], 28));
  return g;
}

export function toolShape(t: ToolDef): { rotor: GeoSet; body: GeoSet } {
  const g = new GeoSet(), h = t.height, z = (d: number): P3 => [0, h, -d];
  if (t.kind === "driver") {
    // Corps dans l'axe de la vis, poignée et batterie perpendiculaires.
    g.add("acierSombre", cyl(13, [0, 52, 0], [0, 76, 0], { seg: 28, bevel: 3 }), cyl(17, [0, 74, 0], [0, 92, 0], { seg: 28, bevel: 2 }));
    g.add("orange", lathe([[0, 90], [24, 90], [27, 98], [28, 150], [27, 186], [20, 196], [0, 197]], 32, { smooth: 30 }));
    for (const y of [160, 168, 176]) g.add("caoutchouc", pipe(28.4, 26, [0, y, 0], [0, y + 3.6, 0], 32));
    g.add("caoutchouc", tube(curve([[0, h - 6, -16], [0, h - 2, -50], [0, h + 3, -92], [0, h + 5, -112]], 6), 17, 18));
    g.add("orange", box(18, 20, 12, [0, h - 19, -44], 4));
    g.add("metalPeint", box(48, 74, 30, [0, h + 4, -118], 6));
    g.add("orange", box(49, 12, 31, [0, h + 26, -118], 3));
    return { rotor: socket(t.size, 60), body: g };
  }
  const long = t.kind === "torque", neck = long ? 7 : 6;
  // Tête : disque, anneau et levier d'inversion.
  const head: P2[] = hullOfCircles([[0, 0, 16.5], [0, -26, neck + 1]], 36);
  g.add("chrome", extY(head, h - 9, h + 9, { bevel: 2.5, smooth: 30 }));
  g.add("acierSombre", cyl(10.5, [0, h + 8.8, 0], [0, h + 10.4, 0], { seg: 28, bevel: 0.6 }), box(5, 3.5, 17, [0, h + 11.4, -4], 1));
  g.add("chrome", cyl(neck, z(20), z(long ? 128 : 88), { seg: 20 }));
  if (long) {
    // Fenêtre graduée, poignée moletée.
    g.add("blanc", box(9.5, 14.6, 40, [0, h, -92], 1));
    for (let i = 0; i < 7; i++) g.add("acierSombre", box(9.8, 0.9, i % 3 ? 1 : 1.8, [0, h + 7.2, -76 - i * 5.3]));
    g.add("orange", pipe(11.5, 6, z(126), z(134), 24));
  }
  const from = long ? 134 : 86;
  g.add("caoutchouc", lathe([[0, 0], [9, 0], [11.5, 4], [11, (t.length - from) * 0.5], [12.5, t.length - from - 5], [9, t.length - from], [0, t.length - from]], 24, { smooth: 30 }).orient(z(from), [0, 0, -1]));
  for (let d = from + 14; d < t.length - 10; d += 9) g.add("metalPeint", pipe(12.2, 10, z(d), z(d + 3), 24));
  return { rotor: socket(t.size, h - 6), body: g };
}

/** Desserte à roulettes. Origine au sol, plateau à la hauteur `top`. */
export function cartShape(w: number, d: number, top: number): GeoSet {
  const g = new GeoSet();
  for (const y of [top - 14, 260]) g.add("servante", box(w, 28, d, [0, y, 0], 8));
  // Rebord du plateau : rien ne roule par terre.
  for (const s of [-1, 1]) g.add("servante", box(w, 34, 10, [0, top + 3, s * (d / 2 - 5)], 3), box(10, 34, d, [s * (w / 2 - 5), top + 3, 0], 3));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - 24), z = sz * (d / 2 - 24);
    g.add("chrome", cyl(12, [x, 90, z], [x, top - 20, z], { seg: 18 }));
    g.add("caoutchouc", cyl(38, [x - 11, 38, z], [x + 11, 38, z], { seg: 24, bevel: 4 }));
    g.add("acierSombre", box(34, 36, 40, [x, 82, z], 4));
  }
  g.add("chrome", tube(curve([[w / 2 - 4, top - 30, -d / 2 + 60], [w / 2 + 40, top + 10, -d / 2 + 70], [w / 2 + 40, top + 10, d / 2 - 70], [w / 2 - 4, top - 30, d / 2 - 60]], 6), 9, 14));
  return g;
}

/** Bac aimanté : chaque vis y a son trou. */
export function trayShape(cols: number, rows: number, pitch: number): GeoSet {
  const g = new GeoSet(), w = cols * pitch + 14, d = rows * pitch + 14;
  const at = (i: number, n: number) => (i - (n - 1) / 2) * pitch;
  const holes: P2[][] = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) holes.push(circle(at(i, cols), at(j, rows), 4.2, 14));
  // Teinte franche : les vis en acier s'y voient de loin.
  g.add("filtre", extY(roundRect(w, d, 8), 24, 27, { holes, bevel: 0.6 }), extY(roundRect(w - 4, d - 4, 7), 0, 24.2));
  for (const h of holes) {
    const c = h.reduce((s, p) => [s[0] + p[0] / h.length, s[1] + p[1] / h.length], [0, 0]);
    g.add("acierSombre", cyl(4.2, [c[0], 24.25, c[1]], [c[0], 24.5, c[1]], { seg: 14 }));
  }
  return g;
}

/**
 * Main gantée fermée sur un manche. Le manche suit +Z, le pouce est vers l'avant ;
 * la paume est du côté +X pour la main droite.
 */
export function gloveShape(left: boolean): GeoSet {
  const g = new GeoSet(), s = left ? -1 : 1;
  const limb = (m: string, pts: P3[], r: number[]) => {
    const p = pts.map(([x, y, z]): P3 => [x * s, y, z]);
    g.add(m, tube(curve(p, 5), (t) => {
      const k = t * (r.length - 1), i = Math.min(r.length - 2, Math.floor(k));
      return r[i] + (r[i + 1] - r[i]) * (k - i);
    }, 14));
    for (const [i, q] of [p[0], p[p.length - 1]].entries()) {
      const e = i ? r[r.length - 1] : r[0];
      g.add(m, lathe([[0, -e], [e * 0.5, -e * 0.87], [e * 0.87, -e * 0.5], [e, 0], [e * 0.87, e * 0.5], [e * 0.5, e * 0.87], [0, e]], 14, { smooth: 60 }).move(...q));
    }
  };
  const glove = "metalPeint", grip = "orange";
  [[31, 9.2, 1], [11, 9.6, 1.04], [-9, 9.2, 1], [-28, 8, 0.88]].forEach(([z, r, k]) => {
    limb(glove, [[24, 34, z * 0.72], [30 * k, 2, z], [25 * k, -23 * k, z]], [r + 3, r + 2, r]);
    limb(grip, [[25 * k, -23 * k, z], [4, -30 * k, z], [-17 * k, -21 * k, z], [-22 * k, -2, z]], [r, r, r * 0.95, r * 0.8]);
  });
  limb(glove, [[20, 40, 16], [8, 32, 32], [-6, 24, 41]], [14, 12, 10]);
  limb(grip, [[-6, 24, 41], [-19, 10, 43], [-23, -6, 40]], [10, 9.4, 8]);
  // Paume et poignet.
  limb(glove, [[24, 32, 0], [24, 62, -3], [23, 96, -6]], [21, 23, 24]);
  limb("caoutchouc", [[23, 88, -6], [23, 112, -7]], [26, 27]);
  return g;
}
