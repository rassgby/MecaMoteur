import { deg, type P3 } from "../../../core/geo.ts";
import type { GasState, Pose } from "../../../core/types.ts";

/**
 * Cotes et cinématique du moteur, en mm.
 *
 * Repère : origine sur l'axe du vilebrequin, au milieu du moteur.
 * X le long du vilebrequin (distribution en -X, volant en +X), Y vers le haut,
 * Z vers l'admission (échappement en -Z).
 */
export const BORE = 78;
export const STROKE = 82;
export const CRANK = STROKE / 2;
export const ROD = 135;
export const CROWN = 30; // hauteur de compression : axe de piston -> calotte
export const DECK = CRANK + ROD + CROWN; // plan de joint du bloc : 206
export const HEAD = DECK + 1.5; // au-dessus du joint de culasse
export const CYL_X = [-129, -43, 43, 129];
export const MAIN_X = [-172, -86, 0, 86, 172];
export const HALF = 186; // demi-longueur du bloc

export const VALVE_TILT = deg(19);
export const VALVE_X = 16.5; // demi-écart entre les deux soupapes d'un même côté
export const VALVE_FOOT = { y: 214, z: 18 }; // centre de la tête de soupape fermée
export const VALVE_R = { in: 14, ex: 12 };
export const VALVE_LEN = 100;
export const SPRING = { from: 52, to: 90 };
export const LIFTER = { from: 86, to: 108, r: 14.5 };
export const CAM_BASE = 17;
export const CAM_LIFT = 7.5;
export const CAM_HALF = 70; // demi-ouverture de la came, en degrés d'arbre à cames
const CAM_S = LIFTER.to + CAM_BASE;
export const CAM_Z = VALVE_FOOT.z + CAM_S * Math.sin(VALVE_TILT);
export const CAM_Y = VALVE_FOOT.y + CAM_S * Math.cos(VALVE_TILT);

export const BELT_X: [number, number] = [-216, -196]; // plan de la distribution
export const ACC_X: [number, number] = [-252, -234]; // plan de la courroie d'accessoires
export const SPROCKET = { crank: 27, cam: 54, pump: 26, tensioner: 24 };
export const PUMP = { y: 130, z: 55 };
export const TENSIONER = { y: 130, z: -75 };
export const DAMPER_R = 66;
export const ALTERNATOR = { y: 75, z: -152, r: 27 };

/** Ordre d'allumage 1-3-4-2 : angle vilebrequin du PMH d'explosion de chaque cylindre. */
export const FIRE = [0, 540, 180, 360];
const PEAK = { in: 465, ex: 255 }; // levée maximale après le PMH d'explosion
/** Cylindres 1 et 4 en haut, 2 et 3 en bas quand le vilebrequin est à zéro. */
export const PIN_PHASE = [0, Math.PI, Math.PI, 0];

export type Side = "in" | "ex";
export const sideSign = (s: Side) => (s === "in" ? 1 : -1);

/** Point situé à `s` mm de la tête d'une soupape, le long de sa tige. */
export const alongValve = (x: number, side: Side, s: number): P3 => [
  x,
  VALVE_FOOT.y + s * Math.cos(VALVE_TILT),
  sideSign(side) * (VALVE_FOOT.z + s * Math.sin(VALVE_TILT)),
];
export const valveDir = (side: Side): P3 => [0, Math.cos(VALVE_TILT), sideSign(side) * Math.sin(VALVE_TILT)];

/** Soupape n (0 à 7) d'un côté : deux par cylindre. */
export const valveX = (n: number) => CYL_X[n >> 1] + (n % 2 ? VALVE_X : -VALVE_X);

const TWO = Math.PI * 2;
const mod = (a: number, m: number) => ((a % m) + m) % m;

export function crankPin(cyl: number, theta: number): { y: number; z: number } {
  const a = theta + PIN_PHASE[cyl];
  return { y: CRANK * Math.cos(a), z: -CRANK * Math.sin(a) };
}

export const pistonPinY = (cyl: number, theta: number) => {
  const p = crankPin(cyl, theta);
  return p.y + Math.sqrt(ROD * ROD - p.z * p.z);
};

/** Orientation du nez de came au calage, arbre à cames à zéro. */
export function lobeAngle(cyl: number, side: Side): number {
  const target = Math.atan2(-sideSign(side) * Math.sin(VALVE_TILT), -Math.cos(VALVE_TILT));
  return target + deg((PEAK[side] + FIRE[cyl]) / 2);
}

export function camLiftAt(offsetDeg: number): number {
  const u = Math.abs(offsetDeg) / CAM_HALF;
  return u >= 1 ? 0 : CAM_LIFT * (1 - u * u) ** 2;
}

export function valveLift(cyl: number, side: Side, theta: number): number {
  const d = mod(((theta * 180) / Math.PI - FIRE[cyl] - PEAK[side]) / 2 + 180, 360) - 180;
  return camLiftAt(d);
}

export function pose(key: string, i: number, theta: number): Pose {
  switch (key) {
    case "crank":
      return { pos: [0, 0, 0], rotX: -theta };
    case "piston":
      return { pos: [CYL_X[i], pistonPinY(i, theta), 0] };
    case "rod": {
      const p = crankPin(i, theta);
      return { pos: [CYL_X[i], p.y, p.z], rotX: Math.asin(-p.z / ROD) };
    }
    case "camIn":
    case "camEx":
      return { pos: [0, CAM_Y, key === "camIn" ? CAM_Z : -CAM_Z], rotX: -theta / 2 };
    case "pump":
      return { pos: [0, PUMP.y, PUMP.z], rotX: (-theta * SPROCKET.crank) / SPROCKET.pump };
    case "tensioner":
      return { pos: [0, TENSIONER.y, TENSIONER.z], rotX: (theta * SPROCKET.crank) / SPROCKET.tensioner };
    case "alternator":
      return { pos: [0, ALTERNATOR.y, ALTERNATOR.z], rotX: (-theta * DAMPER_R) / ALTERNATOR.r };
  }
  // Attelage de soupape : soupape, ressort, coupelle, poussoir.
  const [part, s] = key.split(":") as [string, Side];
  const lift = valveLift(i >> 1, s, theta);
  const tilt = VALVE_TILT * sideSign(s);
  const x = valveX(i);
  if (part === "spring") {
    const len = SPRING.to - SPRING.from;
    return { pos: alongValve(x, s, SPRING.from), rotX: tilt, scaleY: (len - lift) / len };
  }
  return { pos: alongValve(x, s, -lift), rotX: tilt };
}

export function gas(cyl: number, theta: number): GasState {
  const phase = mod(theta - deg(FIRE[cyl]), 2 * TWO);
  const crown = pistonPinY(cyl, theta) + CROWN;
  const top = HEAD + 5;
  const k = Math.min(3, Math.floor(phase / Math.PI));
  return {
    center: [CYL_X[cyl], (crown + top) / 2, 0],
    radius: BORE / 2 - 0.6,
    height: Math.max(1, top - crown),
    // 0 admission, 1 compression, 2 explosion, 3 échappement ; la phase part de l'explosion.
    stroke: ([2, 3, 0, 1] as const)[k],
    t: phase / Math.PI - k,
  };
}
