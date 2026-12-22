/**
 * Mécanique du vissage, sans affichage ni WebXR.
 *
 * Les angles sont en radians et croissent dans le sens anti-horaire, vu depuis la tête de vis :
 * tourner dans ce sens desserre, comme sur tout filetage à droite.
 */
import { deg, type P3 } from "./geo.ts";

export interface ScrewSpec {
  /** Assise de la tête, dans le repère de la machine (mm). */
  at: P3;
  /** Direction de sortie. */
  axis: P3;
  /** Diamètre du filetage et longueur sous tête (mm). */
  d: number;
  length: number;
  /** Clé à utiliser (mm sur plats). */
  size: number;
  /** Tours pour la sortir, et hauteur gagnée (mm). Moins de tours qu'en réalité : le geste s'apprend en deux tours. */
  turns: number;
  lift: number;
  /** Couple final, en N·m. */
  torque: number;
  /** Ordre de serrage : 0 d'abord, puis en s'éloignant du centre. */
  rank: number;
}

/** 1 : desserrer ; -1 : serrer. */
export type Way = 1 | -1;

export interface Thread {
  spec: ScrewSpec;
  /** 0 : la tête touche ; `spec.turns` : la vis est libre. */
  turns: number;
  /** Serrée au couple. */
  tight: boolean;
  /** Orientation de la tête. */
  angle: number;
}

export type DriveEvent = "notch" | "broke" | "seated" | "torqued" | "out";

/** Une clé engagée sur une vis. Positions comptées dans le sens de travail (angle × sens). */
export interface Stroke {
  way: Way;
  hand: number;
  /** Dent du cliquet en prise. */
  pawl: number;
  /** Effort accumulé contre une vis qui ne tourne pas, en radians de manche. */
  strain: number;
  seated: boolean;
  clicked: boolean;
}

/** Il faut forcer avant qu'une vis serrée cède, puis au serrage jusqu'au déclic. */
export const BREAK = deg(14);
export const CLICK = deg(26);
const NOTCH = deg(9);
/** Le manche fléchit sous l'effort : il suit la main avec retard. */
const FLEX = 0.4;

const TAU = Math.PI * 2;
export const wrap = (a: number) => a - TAU * Math.round(a / TAU);

export const engage = (angle: number, way: Way): Stroke => ({ way, hand: angle, pawl: angle * way, strain: 0, seated: false, clicked: false });

export function reverse(s: Stroke) {
  s.way = -s.way as Way;
  s.pawl = s.hand * s.way;
  s.strain = 0;
  s.seated = s.clicked = false;
}

/** Angle du manche à l'écran. */
export const handleAngle = (s: Stroke) => (s.strain > 0 ? (s.pawl + s.strain * FLEX) * s.way : s.hand);

/** Avance ou recule la vis ; rend l'angle que la butée a refusé. */
function advance(t: Thread, way: Way, by: number): number {
  const room = way === 1 ? Infinity : t.turns * TAU;
  const done = Math.min(by, room);
  t.turns += (way * done) / TAU;
  if (t.turns < 1e-3 && way === -1) t.turns = 0; // au contact, aux arrondis près
  t.angle += way * done;
  return by - done;
}

/**
 * La main amène le manche à `angle`. Dans un sens la vis tourne, dans l'autre le cliquet revient à vide.
 * `torque` : l'outil mesure le couple. `allowed` : appelé quand le déclic serait atteint.
 */
export function swing(t: Thread, s: Stroke, angle: number, torque: boolean, allowed: () => boolean = () => true): DriveEvent[] {
  const events: DriveEvent[] = [];
  s.hand += wrap(angle - s.hand);
  const at = s.hand * s.way;
  if (at <= s.pawl) {
    s.strain = 0;
    s.clicked = false;
    // Retour : le doigt saute de dent en dent. Un tremblement plus petit qu'une dent ne fait rien.
    const teeth = Math.floor((s.pawl - at) / NOTCH);
    if (teeth > 0) {
      s.pawl -= teeth * NOTCH;
      events.push("notch");
    }
    return events;
  }
  const push = at - s.pawl;
  if (s.way === 1) {
    if (t.tight && push < BREAK) {
      s.strain = push;
      return events;
    }
    if (t.tight) {
      t.tight = false;
      events.push("broke");
    }
    s.strain = 0;
    s.pawl = at;
    advance(t, 1, push);
    if (t.turns >= t.spec.turns) {
      t.turns = t.spec.turns;
      events.push("out");
    }
    return events;
  }
  const refused = advance(t, -1, push);
  s.pawl = at - refused;
  s.strain = refused;
  if (refused > 0 && !s.seated) {
    s.seated = true;
    events.push("seated");
  }
  if (torque && refused >= CLICK && !s.clicked) {
    s.clicked = true;
    if (t.tight || allowed()) {
      t.tight = true;
      events.push("torqued");
    }
  }
  return events;
}

/** Visseuse : tourne seule. Son embrayage patine au contact, elle ne serre pas au couple. */
export function spin(t: Thread, way: Way, turns: number): DriveEvent[] {
  const events: DriveEvent[] = [];
  if (way === 1) {
    if (t.tight) {
      t.tight = false;
      events.push("broke");
    }
    advance(t, 1, turns * TAU);
    if (t.turns >= t.spec.turns) {
      t.turns = t.spec.turns;
      events.push("out");
    }
  } else if (t.turns > 0) {
    advance(t, -1, turns * TAU);
    if (t.turns === 0) events.push("seated");
  }
  return events;
}
