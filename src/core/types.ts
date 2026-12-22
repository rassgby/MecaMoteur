import type { ScrewSpec } from "./drive.ts";
import type { GeoSet, P3 } from "./geo.ts";

/** Fiche pédagogique affichée quand la pièce est sélectionnée. */
export interface Sheet {
  role: string;
  material: string;
  data: [label: string, value: string][];
  tip?: string;
}

/** Description d'une pièce démontable. Longueurs en mm, angles en degrés, repère de la machine. */
export interface PartDef {
  id: string;
  name: string;
  /** Pièce qui la porte : elle la suit dans ses déplacements. Absent : bâti de la machine. */
  parent?: string;
  /** Pièces à déposer avant celle-ci. L'ordre de remontage s'en déduit. */
  after: string[];
  /** Direction de sortie, et course à parcourir avant que la pièce soit libre. */
  axis: P3;
  travel: number;
  /** Décalage dans la vue éclatée. */
  explode: P3;
  /** Orientation de la pièce posée sur l'établi. */
  rest?: P3;
  /** Pièces identiques : chacune peut prendre la place d'une autre du même groupe. */
  swapGroup?: string;
  /** Pièce qui cache l'intérieur : concernée par la transparence et la coupe. */
  shell?: boolean;
  /** Pièce placée devant le plan de coupe : masquée dans la vue en coupe. */
  front?: boolean;
  /** Pièces qui l'enferment : tant qu'elles sont toutes montées, on ne la voit pas et le casque ne la dessine pas. */
  inside?: string[];
  /** Le bâti ne se démonte pas. */
  fixed?: boolean;
  sheet: Sheet;
}

/** Étape des parcours guidés, dans l'ordre du démontage. */
export interface StepDef {
  title: string;
  parts: string[];
  /** true : la machine doit être retournée pour cette étape. */
  flipped?: boolean;
  remove: string;
  install: string;
  tool: string;
  torque?: string;
}

export interface MovingShape {
  /** Identifie le mouvement auprès de `MachineModule.pose`. */
  key: string;
  geos: GeoSet;
  /** Un exemplaire par numéro. */
  indices: number[];
}

export interface PartShape {
  /** Point de saisie de la pièce, dans le repère de la machine. */
  pivot: P3;
  still?: GeoSet;
  moving?: MovingShape[];
  /** Vis qui la tiennent. Absent : la pièce se retire directement, vis comprises. */
  screws?: ScrewSpec[];
}

export interface Pose {
  pos: P3;
  rotX?: number;
  scaleY?: number;
}

/** Volume de gaz d'un cylindre, coloré selon le temps moteur. */
export interface GasState {
  center: P3;
  radius: number;
  height: number;
  stroke: 0 | 1 | 2 | 3;
  /** Avancement dans le temps en cours, de 0 à 1. */
  t: number;
}

/** Une machine proposée par un département. */
export interface MachineModule {
  id: string;
  department: string;
  name: string;
  summary: string;
  parts: PartDef[];
  steps: StepDef[];
  /** Construit les géométries, à l'ouverture du module. */
  shapes(): Record<string, PartShape>;
  /** Support fixe (`post`) et support qui tourne avec la machine (`cradle`). */
  stand(): { cradle: GeoSet; post: GeoSet };
  /** Point autour duquel la machine se retourne. */
  pivot: P3;
  /** Position des éléments mobiles pour un angle moteur donné (radians). */
  pose(key: string, index: number, theta: number): Pose;
  cylinders: number;
  gas(cylinder: number, theta: number): GasState;
  strokeNames: [string, string, string, string];
  /** Défilement des courroies, en mm, pour un angle moteur donné. */
  beltTravel(theta: number): Record<string, number>;
}
