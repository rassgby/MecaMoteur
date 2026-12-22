/**
 * Outils et vis : prendre une clé, l'emboîter sur une vis, tourner, ranger la vis, resserrer.
 *
 * Comme pour les pièces, ce fichier ne connaît que des `Grabber`. Une main (ou une manette) donne
 * sa pose ; la souris donne un rayon, et l'outil travaille alors seul tant qu'on appuie.
 */
import { type AbstractMesh, Color3, type InstancedMesh, type Mesh, MeshBuilder, Quaternion, type Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { Assembly, Grabber, Part, Ray3, Verdict } from "./assembly.ts";
import { CLICK, type DriveEvent, engage, handleAngle, reverse, type ScrewSpec, spin, type Stroke, swing, type Thread, type Way } from "./drive.ts";
import { bolt, GeoSet } from "./geo.ts";
import type { Materials } from "./materials.ts";
import { meshesOf, MM } from "./mesh.ts";
import type { Room, Table } from "./room.ts";
import { cartShape, type ToolDef, TOOLS, toolShape, trayShape } from "./tools.ts";

const ENGAGE = 0.042; // l'embouchure s'emboîte à cette distance de la vis, en mètres
const PLACE = 0.06; // une vis tenue trouve son trou à cette distance
const HAND_TURNS = 1; // après ce nombre de tours, la vis se retire aux doigts
const DRIVER_SPEED = 2.6; // tours par seconde
const CART = { x: 0.68, z: -0.3, w: 0.66, d: 0.44, top: 0.86 };
const TRAY = { cols: 5, rows: 4, pitch: 27 };

const ease = (t: number) => t * t * (3 - 2 * t);
const UP = Vector3.Up();

export interface Hole {
  part: Part;
  spec: ScrewSpec;
  screw?: Screw;
}

export interface Screw extends Thread {
  node: TransformNode;
  /** Le même dessin en deux matières : la seconde suit le plan de coupe. */
  solid: InstancedMesh;
  shell: InstancedMesh;
  /** Pièce à laquelle elle appartient, et place dans le bac. */
  part: Part;
  tray: Vector3;
  hole?: Hole;
  state: "in" | "free" | "held" | "moving";
}

interface Job {
  hole: Hole;
  stroke: Stroke;
  /** Écart constant entre l'angle de la main et celui du manche, à la prise. */
  bias: number;
  warned: boolean;
  /** Souris : la main imaginaire va et vient. */
  back?: boolean;
}

export interface Tool {
  def: ToolDef;
  node: TransformNode;
  rotor: TransformNode;
  meshes: AbstractMesh[];
  home: { pos: Vector3; rot: Quaternion };
  /** rangé, tenu, laissé en place sur une vis, ou en retour vers la desserte. */
  state: "home" | "held" | "parked" | "moving";
  job?: Job;
  motion: number;
}

interface ToolHold {
  tool: Tool;
  grabber: Grabber;
  from: { pos: Vector3; rot: Quaternion };
  age: number;
  /** Trou quitté à l'instant : évite de s'y remboîter aussitôt. */
  left?: Hole;
  leftAt: number;
  working: boolean;
  target?: Hole;
  buzz: number;
}
interface ScrewHold {
  screw: Screw;
  grabber: Grabber;
  depth: number;
  target?: Hole;
}

export type KitEvent =
  | { type: "picked" | "dropped" | "engaged" | "placed" | DriveEvent; part?: Part }
  | { type: "refused"; part?: Part; text: string; mistake: boolean; by?: string };

export interface KitHit {
  tool?: Tool;
  screw?: Screw;
  distance: number;
  point: Vector3;
}

export interface ScrewCount {
  total: number;
  /** Vis dans leur trou, vis au contact ou serrées, vis au couple. */
  in: number;
  seated: number;
  tight: number;
}

export class Toolkit {
  readonly tools: Tool[] = [];
  readonly holes: Hole[] = [];
  readonly screws: Screw[] = [];
  enabled = false;
  /** Règle du mode en cours : a-t-on le droit de travailler cette pièce, dans ce sens ? */
  rule: (part: Part, way: Way) => Verdict = () => ({ ok: true, reasons: [] });
  /** Vis à mettre en évidence, et outils conseillés. */
  hints: { holes: Hole[]; empty: Hole[]; tools: string[] } = { holes: [], empty: [], tools: [] };

  private machine: Assembly;
  private scene: Scene;
  private room: Room;
  private root: TransformNode;
  private toolHolds = new Map<string, ToolHold>();
  private screwHolds = new Map<string, ScrewHold>();
  private listeners: ((e: KitEvent) => void)[] = [];
  private way = new Map<Part, Way>();
  /** Pièces dont les vis bougent toutes seules : la main ne s'en mêle pas. */
  private auto = new Set<Part>();
  private rings: { amber: AbstractMesh[]; cyan: AbstractMesh[] };
  private hovers = new Map<string, Tool | Screw>();
  private clock = 0;

  constructor(machine: Assembly, scene: Scene, mats: Materials, room: Room) {
    this.machine = machine;
    this.scene = scene;
    this.room = room;
    this.root = new TransformNode("desserte", scene);
    this.root.position.set(CART.x, 0, CART.z);
    const still = [
      ...meshesOf("desserte", cartShape(CART.w * 1000, CART.d * 1000, CART.top * 1000), this.root, mats, scene),
    ];

    // Plateau : une silhouette par outil, le bac à vis à droite.
    const table: Table = { center: new Vector3(CART.x, CART.top + 0.0005, CART.z), yaw: 0, width: CART.w - 0.02, depth: CART.d - 0.02 };
    const lane = 0.112, left = -table.width / 2 + 0.012;
    const spots = TOOLS.map((t, i) => ({ label: t.short, x: left + lane * (i + 0.5), z: 0, w: lane - 0.008, d: table.depth - 0.03 }));
    const trayAt = new Vector3(left + lane * TOOLS.length + 0.085, 0, 0.09);
    spots.push({ label: "Vis", x: trayAt.x, z: trayAt.z, w: 0.165, d: 0.18 });
    const mat = room.drawMat(table, spots);
    mat.unfreezeWorldMatrix();
    mat.setParent(this.root);

    TOOLS.forEach((def, i) => this.tools.push(this.build(def, mats, new Vector3(spots[i].x, 0, 0.13))));

    const tray = new TransformNode("bac", scene);
    tray.parent = this.root;
    tray.position.set(trayAt.x, CART.top + 0.001, trayAt.z + 0.012);
    still.push(...meshesOf("bac", trayShape(TRAY.cols, TRAY.rows, TRAY.pitch), tray, mats, scene));
    for (const m of still) room.shadows.addShadowCaster(m, false);

    this.buildScrews(mats, tray);
    this.rings = { amber: this.buildRings("ambre", new Color3(1, 0.62, 0.05)), cyan: this.buildRings("cyan", new Color3(0.15, 0.8, 1)) };
    this.root.setEnabled(false);
    this.settle();
    machine.on((e) => e.type === "installed" && e.part.screws.length && this.way.set(e.part, -1));
    scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000)));
  }

  on(f: (e: KitEvent) => void) {
    this.listeners.push(f);
  }
  private emit(e: KitEvent) {
    for (const f of this.listeners) f(e);
  }

  // -------------------------------------------------------------- construction

  private build(def: ToolDef, mats: Materials, at: Vector3): Tool {
    const node = new TransformNode(def.id, this.scene), rotor = new TransformNode(`${def.id}.douille`, this.scene);
    node.parent = this.root;
    rotor.parent = node;
    node.rotationQuaternion = Quaternion.Identity();
    const s = toolShape(def);
    const meshes = [...meshesOf(def.id, s.body, node, mats, this.scene), ...meshesOf(`${def.id}.douille`, s.rotor, rotor, mats, this.scene)];
    for (const m of meshes) this.room.shadows.addShadowCaster(m, false);
    // Couché sur le flanc, manche vers l'utilisateur, douille vers la gauche.
    const rot = Quaternion.RotationAxis(Vector3.Forward(), -Math.PI / 2);
    const pos = this.root.position.add(new Vector3(at.x - (def.height * MM) / 2, CART.top + 0.002 + def.half * MM, at.z));
    const tool: Tool = { def, node, rotor, meshes, home: { pos, rot }, state: "home", motion: 0 };
    node.parent = null;
    node.position.copyFrom(pos);
    node.rotationQuaternion.copyFrom(rot);
    return tool;
  }

  private buildScrews(mats: Materials, tray: TransformNode) {
    const sources = new Map<string, [Mesh, Mesh]>();
    const base = tray.position.add(this.root.position);
    for (const part of this.machine.parts)
      for (const spec of part.screws) {
        const key = `${spec.d}x${spec.length}`;
        let pair = sources.get(key);
        if (!pair) {
          const geo = bolt([0, 0, 0], [0, 1, 0], spec.d, spec.length, { seg: 12 });
          pair = (["solid", "shell"] as const).map((layer) => {
            const [m] = meshesOf(`vis.${key}.${layer}`, new GeoSet().add("acier", geo), this.root, mats, this.scene, { layer });
            m.isVisible = false;
            return m;
          }) as [Mesh, Mesh];
          sources.set(key, pair);
        }
        const n = this.screws.length, i = n % TRAY.cols, j = Math.floor(n / TRAY.cols);
        if (j >= TRAY.rows) throw new Error("Le bac à vis est trop petit.");
        const node = new TransformNode(`vis${n}`, this.scene);
        node.rotationQuaternion = Quaternion.Identity();
        const [solid, shell] = pair.map((m) => {
          const c = m.createInstance(`vis${n}`);
          c.parent = node;
          c.isPickable = false;
          return c;
        });
        this.room.shadows.addShadowCaster(solid, false);
        const spot = new Vector3((i - (TRAY.cols - 1) / 2) * TRAY.pitch * MM, 0.0272, ((TRAY.rows - 1) / 2 - j) * TRAY.pitch * MM);
        const hole: Hole = { part, spec };
        const screw: Screw = { spec, turns: 0, tight: true, angle: (n * 37) % 6, node, solid, shell, part, tray: base.add(spot), hole, state: "in" };
        hole.screw = screw;
        this.holes.push(hole);
        this.screws.push(screw);
      }
  }

  private buildRings(name: string, color: Color3): AbstractMesh[] {
    const mat = new StandardMaterial(`repere.${name}`, this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = color;
    mat.alpha = 0.92;
    const source = MeshBuilder.CreateTorus(`repere.${name}`, { diameter: 0.023, thickness: 0.0028, tessellation: 28 }, this.scene);
    source.material = mat;
    source.isPickable = false;
    source.isVisible = false;
    return Array.from({ length: 24 }, (_, i) => {
      const m = source.createInstance(`repere.${name}.${i}`);
      m.rotationQuaternion = Quaternion.Identity();
      m.isPickable = false;
      m.setEnabled(false);
      return m;
    });
  }

  // -------------------------------------------------------------- état

  holesOf(part: Part): Hole[] {
    return this.holes.filter((h) => h.part === part);
  }

  count(part: Part): ScrewCount {
    const c: ScrewCount = { total: 0, in: 0, seated: 0, tight: 0 };
    for (const h of this.holes) {
      if (h.part !== part) continue;
      c.total++;
      if (!h.screw) continue;
      c.in++;
      if (h.screw.turns === 0) c.seated++;
      if (h.screw.tight) c.tight++;
    }
    return c;
  }

  /** Toutes les vis sont au couple (ou la pièce n'en a pas). */
  done(part: Part): boolean {
    return !this.enabled || this.holesOf(part).every((h) => h.screw?.tight);
  }
  /** Plus aucune vis ne la retient. */
  loose(part: Part): boolean {
    return !this.enabled || this.holesOf(part).every((h) => !h.screw);
  }

  /** La pièce vient d'être reposée, ou une vis resserrée : on est en train de la remonter. */
  tightening(part: Part): boolean {
    return this.way.get(part) === -1;
  }

  /** Trous à travailler maintenant pour serrer : d'abord tout au contact, puis du centre vers les bords. */
  nextToTighten(part: Part): Hole[] {
    const holes = this.holesOf(part);
    const high = holes.filter((h) => h.screw && h.screw.turns > 0);
    if (high.length || holes.some((h) => !h.screw)) return high;
    const left = holes.filter((h) => !h.screw!.tight), rank = Math.min(...left.map((h) => h.spec.rank));
    return left.filter((h) => h.spec.rank === rank);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.root.setEnabled(on);
    for (const t of this.tools) t.node.setEnabled(on);
    this.settle();
  }

  /** Range tout : outils sur la desserte ; vis au couple, ou dans le bac si leur pièce est déposée. */
  settle() {
    for (const id of [...this.toolHolds.keys()]) this.toolHolds.delete(id);
    this.screwHolds.clear();
    this.hovers.clear();
    for (const t of this.tools) {
      t.job = undefined;
      t.motion++;
      t.state = "home";
      t.node.position.copyFrom(t.home.pos);
      t.node.rotationQuaternion!.copyFrom(t.home.rot);
      t.node.setEnabled(this.enabled);
    }
    this.way.clear();
    for (const h of this.holes) h.screw = undefined;
    this.screws.forEach((s, i) => {
      const hole = this.holes[i];
      if (!this.enabled || hole.part.installed) this.seat(s, hole, 0, true);
      else this.store(s);
    });
  }

  /** Avant de tout démonter : chaque vis rejoint le bac. */
  unscrewAll(): Promise<unknown> {
    const jobs = this.screws.filter((s) => s.state === "in").map((s) => {
      this.lift(s);
      return this.fly(s, 0.5);
    });
    return Promise.all(jobs);
  }

  private seat(s: Screw, hole: Hole, turns: number, tight: boolean) {
    s.hole = hole;
    hole.screw = s;
    s.state = "in";
    s.turns = turns;
    s.tight = tight;
    s.node.parent = hole.part.node;
    this.pose(s);
  }
  private store(s: Screw) {
    this.lift(s);
    s.state = "free";
    s.node.position.copyFrom(s.tray);
    s.node.rotationQuaternion = Quaternion.Identity();
  }
  /** Détache la vis de son trou, sans la déplacer à l'écran. */
  private lift(s: Screw) {
    if (s.hole) s.hole.screw = undefined;
    s.hole = undefined;
    s.tight = false;
    s.turns = s.spec.turns;
    if (s.node.parent) {
      const pos = new Vector3(), rot = new Quaternion();
      s.node.computeWorldMatrix(true).decompose(undefined, rot, pos);
      s.node.parent = null;
      s.node.position = pos;
      s.node.rotationQuaternion = rot;
    }
  }

  private local(h: Hole): Vector3 {
    const p = h.part.pivot, a = h.spec.at;
    return new Vector3((a[0] - p[0]) * MM, (a[1] - p[1]) * MM, (a[2] - p[2]) * MM);
  }
  private pose(s: Screw) {
    const h = s.hole!, axis = new Vector3(...h.spec.axis), rot = new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, axis, rot);
    s.node.position = this.local(h).add(axis.scale((s.turns / h.spec.turns) * h.spec.lift * MM));
    // Repère indirect : un angle positif de Babylon tourne dans le sens horaire vu de la tête.
    s.node.rotationQuaternion = Quaternion.RotationAxis(axis, -s.angle).multiply(rot);
  }

  /** Tête de la vis (ou bord du trou) dans l'atelier, avec un repère pour mesurer les angles. */
  frame(h: Hole): { seat: Vector3; n: Vector3; u: Vector3; v: Vector3 } {
    const w = h.part.node.computeWorldMatrix(true);
    const axis = new Vector3(...h.spec.axis), n = Vector3.TransformNormal(axis, w).normalize();
    const lift = h.screw ? (h.screw.turns / h.spec.turns) * h.spec.lift * MM : 0;
    const seat = Vector3.TransformCoordinates(this.local(h), w).add(n.scale(lift));
    const side = Math.abs(n.x) < 0.9 ? Vector3.Right() : Vector3.Forward();
    const u = side.subtract(n.scale(Vector3.Dot(side, n))).normalize();
    return { seat, n, u, v: Vector3.Cross(u, n) };
  }

  // -------------------------------------------------------------- pointage

  private canPick(s: Screw) {
    return s.state === "free" || (s.state === "in" && s.hole!.part.state === "installed" && s.turns >= HAND_TURNS && !this.tools.some((t) => t.job?.hole === s.hole));
  }

  private segments(t: Tool): [Vector3, Vector3, number][] {
    const w = t.node.computeWorldMatrix(true), d = t.def;
    const p = (y: number, z: number) => Vector3.TransformCoordinates(new Vector3(0, y * MM, z * MM), w);
    const top = d.kind === "driver" ? d.height + 45 : d.height;
    return [[p(d.height, 0), p(d.height, -d.length), d.half * MM * 0.8], [p(0, 0), p(top, 0), (d.kind === "driver" ? 26 : 9) * MM]];
  }

  /** Outil ou vis visés par un rayon. */
  pick(ray: Ray3, max: number, slack = 0.006): KitHit | undefined {
    if (!this.enabled) return undefined;
    let best: KitHit | undefined;
    const offer = (hit: KitHit) => {
      if (hit.distance > 0 && hit.distance < Math.min(max, best?.distance ?? Infinity)) best = hit;
    };
    for (const tool of this.tools) {
      if (tool.state === "held") continue;
      for (const [a, b, r] of this.segments(tool)) {
        const { t, gap } = raySegment(ray, a, b);
        if (gap < r + slack) offer({ tool, distance: t, point: ray.o.add(ray.d.scale(t)) });
      }
    }
    for (const screw of this.screws) {
      if (!this.canPick(screw)) continue;
      const c = screw.node.getAbsolutePosition(), t = Vector3.Dot(c.subtract(ray.o), ray.d);
      if (Vector3.Distance(ray.o.add(ray.d.scale(t)), c) < 0.008 + slack) offer({ screw, distance: t - 0.005, point: c.clone() });
    }
    return best;
  }

  /** Outil ou vis à portée de la main. */
  touch(p: Vector3, reach: number): KitHit | undefined {
    if (!this.enabled) return undefined;
    let best: KitHit | undefined;
    for (const tool of this.tools) {
      if (tool.state === "held") continue;
      for (const [a, b, r] of this.segments(tool)) {
        const d = Math.max(0, pointSegment(p, a, b) - r);
        if (d < Math.min(reach, best?.distance ?? Infinity)) best = { tool, distance: d, point: p.clone() };
      }
    }
    for (const screw of this.screws) {
      if (!this.canPick(screw)) continue;
      const d = Vector3.Distance(p, screw.node.getAbsolutePosition());
      if (d < Math.min(reach, best?.distance ?? Infinity)) best = { screw, distance: d, point: p.clone() };
    }
    return best;
  }

  /** On peut travailler ce trou : sa pièce est en place et la machine n'est pas en vue éclatée. */
  private ready(h: Hole) {
    return h.part.state === "installed" && this.machine.explodeAmount < 0.01 && !this.auto.has(h.part);
  }

  /** Vis en place (ou trou vide) sous le rayon, si rien ne la cache. */
  pickHole(ray: Ray3, blocked: number, empty = false): Hole | undefined {
    let best: Hole | undefined, near = 0.013;
    for (const h of this.holes) {
      if (!h.screw !== empty || !this.ready(h)) continue;
      const { seat, n } = this.frame(h), c = seat.add(n.scale(0.002)), t = Vector3.Dot(c.subtract(ray.o), ray.d);
      const gap = Vector3.Distance(ray.o.add(ray.d.scale(t)), c);
      if (t > 0 && gap < near && t < blocked + 0.03) [best, near] = [h, gap];
    }
    return best;
  }

  hover(pointer: string, target?: Tool | Screw) {
    if (target) this.hovers.set(pointer, target);
    else this.hovers.delete(pointer);
  }

  // -------------------------------------------------------------- prise en main

  toolOf(id: string): Tool | undefined {
    return this.toolHolds.get(id)?.tool;
  }
  screwOf(id: string): Screw | undefined {
    return this.screwHolds.get(id)?.screw;
  }
  holding(id: string): boolean {
    return this.toolHolds.has(id) || this.screwHolds.has(id);
  }

  grabTool(tool: Tool, grabber: Grabber) {
    if (tool.state === "held" || this.holding(grabber.id)) return;
    tool.motion++;
    tool.state = "held";
    if (tool.job && !grabber.ray) {
      // On reprend un outil laissé sur une vis : le manche ne saute pas vers la main.
      const s = tool.job.stroke, a = this.handAngle(tool.job.hole, grabber);
      tool.job.bias = a === undefined ? 0 : s.hand - a;
    } else tool.job = undefined;
    this.toolHolds.set(grabber.id, {
      tool, grabber, from: { pos: tool.node.position.clone(), rot: tool.node.rotationQuaternion!.clone() }, age: 0, leftAt: 0, working: false, buzz: 0,
    });
    grabber.pulse?.(0.4, 30);
    this.emit({ type: "picked" });
  }

  grabScrew(screw: Screw, grabber: Grabber) {
    if (!this.canPick(screw) || this.holding(grabber.id)) return;
    const depth = grabber.ray ? Vector3.Distance(grabber.ray().o, screw.node.getAbsolutePosition()) : 0;
    this.lift(screw);
    screw.state = "held";
    this.screwHolds.set(grabber.id, { screw, grabber, depth });
    grabber.pulse?.(0.3, 20);
    this.emit({ type: "picked" });
  }

  release(id: string) {
    const s = this.screwHolds.get(id);
    if (s) {
      this.followScrew(s, 1);
      this.screwHolds.delete(id);
      if (s.target && !s.target.screw) this.place(s.screw, s.target, s.grabber);
      else void this.fly(s.screw, 0.45).then(() => this.emit({ type: "dropped" }));
      return;
    }
    const h = this.toolHolds.get(id);
    if (!h) return;
    this.toolHolds.delete(id);
    if (h.tool.job && !h.grabber.ray) {
      // La douille reste emboîtée, comme en vrai. Une main que le casque perd de vue ne perd pas l'outil.
      h.tool.state = "parked";
      return;
    }
    this.putBack(h.tool);
  }

  private putBack(tool: Tool) {
    tool.job = undefined;
    tool.state = "moving";
    const id = ++tool.motion, p0 = tool.node.position.clone(), r0 = tool.node.rotationQuaternion!.clone();
    void this.machine.tween(0.5, (t) => {
      if (tool.motion !== id) return;
      const k = ease(t);
      tool.node.position = Vector3.Lerp(p0, tool.home.pos, k);
      tool.node.position.y += Math.sin(Math.PI * k) * 0.06;
      Quaternion.SlerpToRef(r0, tool.home.rot, k, tool.node.rotationQuaternion!);
    }).then(() => {
      if (tool.motion !== id) return;
      tool.state = "home";
      this.emit({ type: "dropped" });
    });
  }

  /** Inverse le levier du cliquet tenu par cette main. */
  flipWay(id: string): boolean {
    const h = this.toolHolds.get(id);
    if (!h) return false;
    const job = h.tool.job;
    if (job && h.tool.def.kind !== "torque") {
      reverse(job.stroke);
      this.way.set(job.hole.part, job.stroke.way);
      job.warned = false;
      h.grabber.pulse?.(0.5, 25);
      this.emit({ type: "notch" });
    }
    return true;
  }

  /** Souris : l'outil travaille tant que le bouton reste enfoncé. */
  work(id: string, hole: Hole): boolean {
    const h = this.toolHolds.get(id);
    if (!h) return false;
    h.working = this.fit(h, hole);
    return h.working;
  }
  /** L'outil tourne encore. */
  busy(id: string): boolean {
    return !!this.toolHolds.get(id)?.working;
  }
  rest(id: string) {
    const h = this.toolHolds.get(id);
    if (!h) return;
    h.working = false;
    h.tool.job = undefined;
  }

  // -------------------------------------------------------------- vis

  private place(screw: Screw, hole: Hole, grabber?: Grabber) {
    const v = this.rule(hole.part, -1);
    if (!v.ok || hole.part.state !== "installed") {
      this.refuse(hole.part, v.message ?? `Posez d'abord : ${hole.part.def.name}.`, false, grabber);
      void this.fly(screw, 0.45);
      return;
    }
    this.seat(screw, hole, hole.spec.turns, false);
    this.way.set(hole.part, -1);
    grabber?.pulse?.(0.5, 25);
    this.room.refreshShadows();
    this.emit({ type: "placed", part: hole.part });
  }

  /** Emmène une vis libre dans un trou vide de sa pièce. Sans vis précise : la première du bac. */
  async sendToHole(screw?: Screw, hole?: Hole) {
    hole ??= this.holes.find((h) => h.part === screw?.part && !h.screw && this.ready(h));
    screw ??= this.screws.find((s) => s.part === hole?.part && s.state === "free");
    if (!hole || screw?.state !== "free") return;
    await this.fly(screw, 0.4, hole);
    if (!hole.screw) this.place(screw, hole);
    else void this.fly(screw, 0.4);
  }

  private fly(s: Screw, seconds: number, hole?: Hole): Promise<void> {
    s.state = "moving";
    const p0 = s.node.position.clone(), r0 = s.node.rotationQuaternion!.clone();
    return this.machine.tween(seconds, (t) => {
      if (s.state !== "moving") return;
      const k = ease(t), f = hole && this.frame(hole), rot = Quaternion.Identity();
      if (f) Quaternion.FromUnitVectorsToRef(UP, f.n, rot);
      s.node.position = Vector3.Lerp(p0, f ? f.seat.add(f.n.scale(hole!.spec.lift * MM)) : s.tray, k);
      s.node.position.y += Math.sin(Math.PI * k) * 0.1;
      Quaternion.SlerpToRef(r0, rot, k, s.node.rotationQuaternion!);
    }).then(() => {
      if (s.state === "moving" && !hole) this.store(s);
    });
  }

  private refuse(part: Part | undefined, text: string, mistake: boolean, grabber?: Grabber) {
    grabber?.pulse?.(0.6, 120);
    this.emit({ type: "refused", part, text, mistake, by: grabber?.id });
  }

  /** Emboîte l'outil sur une vis, si c'est la bonne douille et le bon moment. */
  private fit(h: ToolHold, hole: Hole): boolean {
    const { tool, grabber } = h, { def } = tool, screw = hole.screw!;
    const no = (text: string, mistake: boolean) => {
      h.left = hole;
      h.leftAt = this.clock;
      this.refuse(hole.part, text, mistake, grabber);
      return false;
    };
    if (def.size !== hole.spec.size) return no(`Cette douille de ${def.size} n'entre pas : il faut une douille de ${hole.spec.size}.`, true);
    if (def.kind === "torque" && screw.tight && (this.way.get(hole.part) ?? 1) === 1) return no("La clé dynamométrique sert à serrer. Desserrez au cliquet.", true);
    // Le cliquet garde le sens du travail en cours : desserrer d'abord, serrer dès qu'une vis est reposée.
    const way: Way = def.kind === "torque" ? -1 : (this.way.get(hole.part) ?? 1);
    const v = this.rule(hole.part, way);
    if (!v.ok) return no(v.message ?? "Pas maintenant.", false);
    const start = this.handAngle(hole, grabber) ?? 0;
    tool.job = { hole, stroke: engage(start, way), bias: 0, warned: false };
    this.way.set(hole.part, way);
    grabber.pulse?.(0.45, 25);
    this.emit({ type: "engaged", part: hole.part });
    return true;
  }

  /** Angle de la main autour de la vis. Indéfini si elle est trop près de l'axe pour en décider. */
  private handAngle(hole: Hole, grabber: Grabber): number | undefined {
    const f = this.frame(hole);
    if (grabber.ray) {
      // À la souris, le manche part vers la droite et vers l'utilisateur.
      const c = this.scene.activeCamera!, d = c.getDirection(Vector3.Right()).scale(0.75).subtract(c.getDirection(Vector3.Forward()).scale(0.65));
      return Math.atan2(Vector3.Dot(d, f.v), Vector3.Dot(d, f.u));
    }
    const r = grabber.matrix().getTranslation().subtract(f.seat), x = Vector3.Dot(r, f.u), y = Vector3.Dot(r, f.v);
    return Math.hypot(x, y) < 0.045 ? undefined : Math.atan2(y, x);
  }

  // -------------------------------------------------------------- à chaque image

  private update(dt: number) {
    this.clock += dt;
    // Dans la vue en coupe, une vis en place est coupée avec sa pièce.
    for (const s of this.screws) {
      const shell = this.machine.cut && s.state === "in" && s.hole!.part.installed;
      if (s.shell.isEnabled(false) !== shell) {
        s.shell.setEnabled(shell);
        s.solid.setEnabled(!shell);
      }
    }
    if (!this.enabled) return;
    for (const t of this.tools) {
      if (t.state !== "parked") continue;
      if (!t.job?.hole.screw || t.job.hole.part.state !== "installed") this.putBack(t);
      else this.poseOnScrew(t);
    }
    for (const h of [...this.toolHolds.values()]) this.followTool(h, dt);
    for (const h of this.screwHolds.values()) this.followScrew(h, 1 - Math.exp(-dt * 22));
    if (this.toolHolds.size + this.screwHolds.size > 0) this.room.refreshShadows();
    this.drawHints();
  }

  private followTool(h: ToolHold, dt: number) {
    h.age += dt;
    const { tool, grabber } = h;
    if (tool.job && (!tool.job.hole.screw || tool.job.hole.part.state !== "installed")) tool.job = undefined;
    if (grabber.ray) this.mouseTool(h, dt);
    else this.handTool(h, dt);
    if (tool.job) this.poseOnScrew(tool);
    else tool.rotor.rotation.y = 0;
    // L'outil rejoint la main en douceur, puis la suit sans retard.
    if (h.age < 0.22) {
      const k = ease(h.age / 0.22);
      tool.node.position = Vector3.Lerp(h.from.pos, tool.node.position, k);
      Quaternion.SlerpToRef(h.from.rot, tool.node.rotationQuaternion!.clone(), k, tool.node.rotationQuaternion!);
    }
  }

  private handTool(h: ToolHold, dt: number) {
    const { tool, grabber } = h, { def } = tool;
    const m = grabber.matrix(), hand = m.getTranslation();
    if (tool.job) {
      const { hole } = tool.job, f = this.frame(hole), r = hand.subtract(f.seat);
      const up = Vector3.Dot(r, f.n), out = r.subtract(f.n.scale(up)).length();
      if (up - def.height * MM > 0.055 || up < -0.03 || out > def.grip * MM + 0.13) this.pullOff(h, hole);
      else {
        const a = this.handAngle(hole, grabber);
        if (a !== undefined) this.turn(h, a + tool.job.bias, dt);
        else if (def.kind === "driver") this.turn(h, tool.job.stroke.hand, dt);
        if (tool.job) return;
      }
    }
    // Main libre : le manche suit le poing, la douille se tourne d'elle-même vers la vis la plus proche.
    const fwd = Vector3.TransformNormal(Vector3.Forward(), m).normalize();
    let aim = UP, near = 0.3;
    for (const hole of this.holes) {
      if (!hole.screw || !this.ready(hole)) continue;
      const f = this.frame(hole), d = Vector3.Distance(f.seat, hand);
      if (d < near) [aim, near] = [f.n, d];
    }
    let y = aim.subtract(fwd.scale(Vector3.Dot(aim, fwd)));
    if (y.length() < 0.25) {
      const own = Vector3.TransformNormal(Vector3.Up(), tool.node.computeWorldMatrix(true));
      y = own.subtract(fwd.scale(Vector3.Dot(own, fwd)));
    }
    this.poseFree(tool, hand, fwd, y.normalize());

    const tip = tool.node.position;
    let hole: Hole | undefined, best = ENGAGE;
    for (const c of this.holes) {
      if (!c.screw || !this.ready(c) || this.tools.some((t) => t.job?.hole === c)) continue;
      const f = this.frame(c), d = Vector3.Distance(f.seat.add(f.n.scale(0.004)), tip);
      if (c === h.left) {
        if (d > 0.075 || this.clock - h.leftAt > 1.4) h.left = undefined;
        else continue;
      }
      if (d < best) [hole, best] = [c, d];
    }
    h.target = hole;
    if (hole && h.age > 0.22) this.fit(h, hole);
  }

  /** Pose l'outil d'après la main : `fwd` va de la main vers la tête, `y` remonte l'axe de vissage. */
  private poseFree(tool: Tool, hand: Vector3, fwd: Vector3, y: Vector3) {
    const { height, grip } = tool.def;
    tool.node.position = hand.add(fwd.scale(grip * MM)).subtract(y.scale(height * MM));
    Quaternion.FromLookDirectionRHToRef(fwd, y, tool.node.rotationQuaternion!);
  }

  private poseOnScrew(tool: Tool) {
    const { hole, stroke } = tool.job!, f = this.frame(hole), a = handleAngle(stroke);
    const d = f.u.scale(Math.cos(a)).add(f.v.scale(Math.sin(a)));
    tool.node.position = f.seat;
    Quaternion.FromLookDirectionRHToRef(d.negate(), f.n, tool.node.rotationQuaternion!);
    // La douille tourne avec la vis, pas avec le manche.
    tool.rotor.rotation.y = a - hole.screw!.angle + Math.PI / 2;
  }

  private pullOff(h: ToolHold, hole: Hole) {
    h.tool.job = undefined;
    h.left = hole;
    h.leftAt = this.clock;
    h.grabber.pulse?.(0.25, 15);
  }

  /** Souris : l'outil survole ce que montre le curseur ; bouton enfoncé, il travaille seul. */
  private mouseTool(h: ToolHold, dt: number) {
    const { tool, grabber } = h, ray = grabber.ray!();
    if (tool.job && h.working) {
      const s = tool.job.stroke, drive = !tool.job.back;
      const swingAt = Math.min(dt, 0.03) * (drive ? 5.5 : 9) * (s.strain > 0 ? 0.35 : 1);
      const base = this.handAngle(tool.job.hole, grabber)!;
      if (tool.def.kind === "driver") {
        this.turn(h, base, dt);
        return;
      }
      const next = s.hand + swingAt * (drive ? s.way : -s.way);
      const off = Math.atan2(Math.sin(next - base), Math.cos(next - base)) * s.way;
      if (drive && off > 0.7) tool.job.back = true;
      if (!drive && off < -0.7) tool.job.back = false;
      this.turn(h, next, dt);
      return;
    }
    tool.job = undefined;
    const wall = this.machine.pick(ray), hole = this.pickHole(ray, wall?.distance ?? 9);
    h.target = hole;
    const right = this.scene.activeCamera!.getDirection(Vector3.Right()), fore = this.scene.activeCamera!.getDirection(Vector3.Forward());
    const f = hole && this.frame(hole), y = f ? f.n : UP;
    const d = right.scale(0.75).subtract(fore.scale(0.65)), side = d.subtract(y.scale(Vector3.Dot(d, y))).normalize();
    const tip = f ? f.seat.add(f.n.scale(0.018)) : ray.o.add(ray.d.scale(Math.min((wall?.distance ?? 0.9) - 0.02, 0.9)));
    const k = 1 - Math.exp(-dt * 20);
    tool.node.position = Vector3.Lerp(tool.node.position, tip, k);
    const q = Quaternion.FromLookDirectionRH(side.negate(), y);
    Quaternion.SlerpToRef(tool.node.rotationQuaternion!.clone(), q, k, tool.node.rotationQuaternion!);
  }

  /** Fait tourner la vis engagée, et dit à la main ce qu'elle doit sentir. */
  private turn(h: ToolHold, angle: number, dt: number) {
    const { tool, grabber } = h, job = tool.job!, { hole, stroke } = job, screw = hole.screw!;
    const torque = tool.def.kind === "torque";
    const order = () => {
      const v = this.nextToTighten(hole.part).includes(hole);
      if (!v && !job.warned) {
        job.warned = true;
        const early = this.holesOf(hole.part).some((x) => !x.screw || x.screw.turns > 0);
        h.working = false;
        this.refuse(hole.part, early ? "Amenez d'abord toutes les vis au contact, puis serrez au couple." : "Serrez en partant du centre, puis vers les bords.", true, grabber);
      }
      return v;
    };
    let events: DriveEvent[];
    if (tool.def.kind === "driver") {
      stroke.hand = angle;
      stroke.strain = 0;
      const before = screw.turns;
      events = spin(screw, stroke.way, DRIVER_SPEED * dt);
      if (screw.turns === before) h.working = false; // déjà au contact
      else if ((h.buzz -= dt) <= 0) {
        h.buzz = 0.07;
        grabber.pulse?.(0.35, 60);
        this.emit({ type: "notch", part: hole.part });
      }
    } else events = swing(screw, stroke, angle, torque, order);
    if (screw.hole) this.pose(screw);
    // L'effort se sent de plus en plus.
    if (stroke.strain > 0 && (h.buzz -= dt) <= 0) {
      h.buzz = 0.05;
      grabber.pulse?.(Math.min(0.8, 0.1 + stroke.strain / CLICK * 0.6), 40);
    }
    for (const e of events) {
      if (e === "notch") grabber.pulse?.(0.22, 9);
      if (e === "broke") grabber.pulse?.(1, 60);
      if (e === "seated") grabber.pulse?.(0.6, 40);
      if (e === "torqued") {
        grabber.pulse?.(1, 90);
        if (this.done(hole.part)) this.way.delete(hole.part);
      }
      // À la souris, le travail s'arrête de lui-même.
      if (e === "torqued" || (e === "seated" && !torque)) h.working = false;
      if (e === "out") {
        grabber.pulse?.(0.5, 40);
        tool.job = undefined;
        h.working = false;
        this.lift(screw);
        void this.fly(screw, 0.55).then(() => this.emit({ type: "dropped" }));
      }
      this.emit({ type: e, part: hole.part });
    }
  }

  private followScrew(h: ScrewHold, k: number) {
    const { screw, grabber } = h;
    let hole: Hole | undefined, p: Vector3;
    const open = this.holes.filter((x) => !x.screw && x.part === screw.part && this.ready(x));
    if (grabber.ray) {
      const ray = grabber.ray();
      let best = 0.12, depth = h.depth;
      for (const x of open) {
        const c = this.frame(x).seat, t = Vector3.Dot(c.subtract(ray.o), ray.d), gap = Vector3.Distance(ray.o.add(ray.d.scale(t)), c);
        if (t > 0 && gap < best) {
          best = gap;
          depth = h.depth + (t - h.depth) * Math.min(1, (0.12 - gap) / 0.07);
          hole = gap < 0.032 ? x : undefined;
        }
      }
      p = ray.o.add(ray.d.scale(depth));
    } else {
      // Une vis se tient du bout des doigts, même prise de loin.
      p = grabber.tip?.() ?? grabber.matrix().getTranslation();
      let best = PLACE;
      for (const x of open) {
        const d = Vector3.Distance(this.frame(x).seat, p);
        if (d < best) [hole, best] = [x, d];
      }
    }
    if (hole !== h.target && hole) grabber.pulse?.(0.25, 15);
    h.target = hole;
    const rot = Quaternion.Identity(), f = hole && this.frame(hole);
    if (f) {
      Quaternion.FromUnitVectorsToRef(UP, f.n, rot);
      p = f.seat.add(f.n.scale(hole!.spec.lift * MM));
    }
    screw.node.position = Vector3.Lerp(screw.node.position, p, k);
    Quaternion.SlerpToRef(screw.node.rotationQuaternion!.clone(), rot, k, screw.node.rotationQuaternion!);
  }

  // -------------------------------------------------------------- aides visuelles

  private drawHints() {
    const pulse = 1 + 0.12 * Math.sin(this.clock * 5);
    let a = 0, c = 0;
    const ring = (list: AbstractMesh[], i: number, h: Hole) => {
      if (i >= list.length) return;
      const f = this.frame(h), m = list[i];
      m.setEnabled(true);
      m.position = f.seat.add(f.n.scale(0.0012));
      m.scaling.setAll(pulse);
      Quaternion.FromUnitVectorsToRef(UP, f.n, m.rotationQuaternion!);
    };
    for (const h of this.hints.holes) if (this.ready(h)) ring(this.rings.amber, a++, h);
    for (const h of this.hints.empty) if (this.ready(h)) ring(this.rings.cyan, c++, h);
    for (const t of this.toolHolds.values()) if (t.target && !t.tool.job && this.ready(t.target)) ring(this.rings.cyan, c++, t.target);
    for (let i = a; i < this.rings.amber.length; i++) this.rings.amber[i].setEnabled(false);
    for (let i = c; i < this.rings.cyan.length; i++) this.rings.cyan[i].setEnabled(false);
    const hovered = new Set(this.hovers.values());
    for (const t of this.tools) {
      const over = hovered.has(t) && t.state !== "held", advised = this.hints.tools.includes(t.def.id) && t.state === "home";
      for (const m of t.meshes) {
        m.renderOverlay = over || advised;
        if (over) [m.overlayColor, m.overlayAlpha] = [CYAN, 0.3];
        else if (advised) [m.overlayColor, m.overlayAlpha] = [AMBER, 0.16 + 0.14 * Math.sin(this.clock * 4)];
      }
    }
    for (const s of this.screws) {
      const big = hovered.has(s) && s.state === "free" ? 1.35 : 1;
      if (s.node.scaling.x !== big) s.node.scaling.setAll(big);
    }
  }

  /** Ce que dit l'étiquette au-dessus de l'outil ou de la vis tenus. */
  status(id: string): string | undefined {
    const s = this.screwHolds.get(id);
    if (s) return s.target ? "Lâchez pour engager la vis" : `Vis M${s.screw.spec.d} × ${s.screw.spec.length}`;
    const h = this.toolHolds.get(id);
    if (!h) return undefined;
    const job = h.tool.job;
    if (!job) return h.tool.def.name;
    const t = job.hole.screw!, turns = (n: number) => n.toFixed(1).replace(".", ",");
    if (job.stroke.way === 1) return t.tight ? "Forcez pour débloquer" : `Desserrer : ${turns(t.turns)} / ${t.spec.turns} tours`;
    if (h.tool.def.kind === "torque" && t.turns === 0) {
      if (t.tight) return `Clic : ${t.spec.torque} N·m`;
      return `${Math.round((Math.min(1, job.stroke.strain / CLICK)) * t.spec.torque)} / ${t.spec.torque} N·m`;
    }
    return t.turns === 0 ? (t.tight ? "Déjà au couple" : "Au contact") : `Serrer : encore ${turns(t.turns)} tour${t.turns >= 1.95 ? "s" : ""}`;
  }

  // -------------------------------------------------------------- automatique

  /** Sort toutes les vis d'une pièce, l'une après l'autre. */
  async autoOut(part: Part): Promise<void> {
    if (!this.enabled) return;
    const list = this.holesOf(part).filter((h) => h.screw?.state === "in").map((h) => h.screw!);
    this.dropJobs(part);
    this.auto.add(part);
    await Promise.all(list.map(async (s, i) => {
      await this.machine.tween(0.01 + i * 0.07, () => {});
      const from = s.turns, a = s.angle;
      s.tight = false;
      await this.machine.tween(0.4, (t) => {
        if (s.state !== "in") return;
        s.turns = from + (s.spec.turns - from) * t;
        s.angle = a + (s.turns - from) * Math.PI * 2;
        this.pose(s);
      });
      if (s.state !== "in") return;
      this.lift(s);
      this.emit({ type: "notch", part });
      await this.fly(s, 0.45);
    }));
    this.auto.delete(part);
  }

  /** Repose et serre toutes les vis d'une pièce, du centre vers les bords. */
  async autoIn(part: Part): Promise<void> {
    if (!this.enabled || part.state !== "installed") return;
    this.dropJobs(part);
    this.auto.add(part);
    const holes = this.holesOf(part).sort((a, b) => a.spec.rank - b.spec.rank);
    const free = this.screws.filter((s) => s.part === part && s.state === "free");
    await Promise.all(holes.map(async (h, i) => {
      await this.machine.tween(0.01 + i * 0.07, () => {});
      let s = h.screw;
      if (!s) {
        s = free.shift();
        if (!s) return;
        await this.fly(s, 0.4, h);
        this.seat(s, h, h.spec.turns, false);
      }
      const from = s.turns, a = s.angle;
      await this.machine.tween(0.4, (t) => {
        s.turns = from * (1 - t);
        s.angle = a - from * t * Math.PI * 2;
        this.pose(s);
      });
      s.turns = 0;
      s.tight = true;
      this.emit({ type: "torqued", part });
    }));
    this.auto.delete(part);
    this.way.delete(part);
  }

  private dropJobs(part: Part) {
    for (const t of this.tools) if (t.job?.hole.part === part) {
      t.job = undefined;
      if (t.state === "parked") this.putBack(t);
    }
    for (const h of [...this.screwHolds.values()]) if (h.screw.part === part) {
      this.screwHolds.delete(h.grabber.id);
      this.store(h.screw);
    }
  }

  /** Dessus de la tête de l'outil, dans l'atelier. */
  headOf(t: Tool): Vector3 {
    return Vector3.TransformCoordinates(new Vector3(0, (t.def.height + 20) * MM, 0), t.node.computeWorldMatrix(true));
  }

  /** Point de prise et direction du manche, pour y dessiner la main. */
  gripOf(id: string): { pos: Vector3; fwd: Vector3; engaged: boolean } | undefined {
    const t = this.toolHolds.get(id)?.tool;
    if (!t) return undefined;
    const w = t.node.computeWorldMatrix(true);
    return {
      pos: Vector3.TransformCoordinates(new Vector3(0, t.def.height * MM, -t.def.grip * MM), w),
      fwd: Vector3.TransformNormal(Vector3.Forward(), w).normalize(),
      engaged: !!t.job,
    };
  }

  /** Desserte et outils : repère utile au cadrage de la caméra. */
  readonly center = new Vector3(CART.x, CART.top, CART.z);
}

const CYAN = new Color3(0.1, 0.75, 1), AMBER = new Color3(1, 0.6, 0.05);

function pointSegment(p: Vector3, a: Vector3, b: Vector3): number {
  const ab = b.subtract(a), t = Math.max(0, Math.min(1, Vector3.Dot(p.subtract(a), ab) / Math.max(1e-9, ab.lengthSquared())));
  return Vector3.Distance(p, a.add(ab.scale(t)));
}

/** Plus courte distance entre un rayon (direction unitaire) et un segment, et position le long du rayon. */
function raySegment(r: Ray3, a: Vector3, b: Vector3): { t: number; gap: number } {
  const v = b.subtract(a), w = r.o.subtract(a);
  const B = Vector3.Dot(r.d, v), C = v.lengthSquared(), D = Vector3.Dot(r.d, w), E = Vector3.Dot(v, w), den = C - B * B;
  let s = den > 1e-9 ? (E - B * D) / den : 0;
  s = Math.max(0, Math.min(1, s));
  const p = a.add(v.scale(s)), t = Math.max(0, Vector3.Dot(p.subtract(r.o), r.d));
  return { t, gap: Vector3.Distance(r.o.add(r.d.scale(t)), p) };
}
