/**
 * La machine et ses pièces : construction, pointage, saisie, dépose et repose.
 *
 * Une pièce posée est rattachée à la pièce qui la porte ; une pièce déposée est libre dans
 * l'atelier. Ce fichier ignore d'où vient le geste (souris, manette, main) : il ne voit
 * que des `Grabber`.
 */
import {
  type AbstractMesh, Color3, type InstancedMesh, Matrix, Mesh, MeshBuilder, Plane, Quaternion, type Scene, StandardMaterial, TransformNode, Vector3,
} from "@babylonjs/core";
import type { ScrewSpec } from "./drive.ts";
import { deg, type P3 } from "./geo.ts";
import type { Materials } from "./materials.ts";
import { bvhOf, meshesOf, MM } from "./mesh.ts";
import type { Room, Table } from "./room.ts";
import type { MachineModule, PartDef } from "./types.ts";

const V = (p: P3) => new Vector3(p[0] * MM, p[1] * MM, p[2] * MM);
const ease = (t: number) => t * t * (3 - 2 * t);
const SNAP = 0.13; // distance d'accrochage, en mètres

export interface Ray3 {
  o: Vector3;
  d: Vector3;
}

export interface Grabber {
  id: string;
  /** Pose de la main dans l'atelier. */
  matrix(): Matrix;
  /** Souris : le glissement suit le curseur le long de l'axe de la pièce. */
  ray?(): Ray3;
  pulse?(strength: number, ms: number): void;
  /** Bout des doigts, pour tenir de petites choses. */
  tip?(): Vector3;
}

/** posée, en coulissement, tenue, libre sur l'établi, ou en déplacement automatique. */
export type PartState = "installed" | "sliding" | "held" | "free" | "moving";

export class Part {
  readonly def: PartDef;
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  readonly moving: { node: TransformNode; key: string; index: number }[] = [];
  readonly caps: Mesh[] = [];
  /** Point de saisie dans le repère de la machine, en mm, et vis de la pièce. */
  pivot: P3 = [0, 0, 0];
  screws: ScrewSpec[] = [];
  carrier!: TransformNode;
  parent?: Part;
  slot = Vector3.Zero();
  readonly axis: Vector3;
  readonly travel: number;
  readonly explode: Vector3;
  readonly rest: Quaternion;
  state: PartState = "installed";
  home = { pos: Vector3.Zero(), rot: Quaternion.Identity() };
  /** Encombrement en position de repos, relatif au point de saisie. */
  restBox = { min: Vector3.Zero(), max: Vector3.Zero() };
  /** Encombrement en position montée. */
  box = { min: Vector3.Zero(), max: Vector3.Zero() };
  ghost?: TransformNode;
  /** Enfermée dans la machine : inutile de la dessiner. */
  hidden = false;
  /** Décalage courant le long de l'axe de sortie, en mètres. */
  slide = 0;
  motion = 0;

  constructor(def: PartDef, scene: Scene) {
    this.def = def;
    this.node = new TransformNode(def.id, scene);
    this.node.rotationQuaternion = Quaternion.Identity();
    this.axis = new Vector3(...def.axis).normalize();
    this.travel = def.travel * MM;
    this.explode = V(def.explode);
    const [x, y, z] = def.rest ?? [0, 0, 0];
    this.rest = Quaternion.RotationAxis(Vector3.Right(), deg(x))
      .multiply(Quaternion.RotationAxis(Vector3.Up(), deg(y)))
      .multiply(Quaternion.RotationAxis(Vector3.Forward(), deg(z)));
  }

  get installed() {
    return this.state === "installed" || this.state === "sliding";
  }
}

interface Hold {
  part: Part;
  grabber: Grabber;
  kind: "slide" | "free" | "inspect";
  offset: Matrix;
  grabPoint: Vector3;
  start?: number;
  age: number;
}

export type AssemblyEvent =
  | { type: "removed" | "installed" | "grabbed" | "settled"; part: Part }
  | { type: "refused"; part: Part; action: "remove" | "install"; reasons: Part[]; message?: string };

export interface Verdict {
  ok: boolean;
  reasons: Part[];
  message?: string;
}

export interface Hit {
  part: Part;
  distance: number;
  point: Vector3;
}

export class Assembly {
  readonly module: MachineModule;
  readonly parts: Part[];
  readonly byId: Map<string, Part>;
  readonly tilt: TransformNode;
  readonly scene: Scene;
  private mats: Materials;
  private room: Room;
  private holds = new Map<string, Hold>();
  private tweens = new Set<(dt: number) => boolean>();
  private gas: { mesh: Mesh; mat: StandardMaterial }[] = [];
  private belts: { mesh: AbstractMesh; id: string }[] = [];
  private listeners: ((e: AssemblyEvent) => void)[] = [];
  private arrow: TransformNode;
  private arrowFor?: Part;
  private clock = 0;
  theta = 0;
  explodeAmount = 0;
  xray = false;
  cut = false;
  gasVisible = false;
  flipping = false;
  flipped = false;
  /** Règles supplémentaires posées par le mode en cours (parcours guidé). */
  policy: (part: Part, action: "remove" | "install") => Verdict = () => ({ ok: true, reasons: [] });

  constructor(module: MachineModule, scene: Scene, mats: Materials, room: Room, position: Vector3) {
    this.module = module;
    this.scene = scene;
    this.mats = mats;
    this.room = room;
    this.tilt = new TransformNode("bascule", scene);
    this.tilt.position = position;

    const origin = module.pivot;
    const stand = module.stand();
    const cradle = new TransformNode("berceau", scene);
    cradle.parent = this.tilt;
    const post = new TransformNode("potence", scene);
    post.position = position;
    for (const m of [...meshesOf("berceau", stand.cradle, cradle, mats, scene, { origin }), ...meshesOf("potence", stand.post, post, mats, scene, { origin })])
      room.shadows.addShadowCaster(m, false);

    const shapes = module.shapes();
    this.parts = module.parts.map((def) => new Part(def, scene));
    this.byId = new Map(this.parts.map((p) => [p.def.id, p]));
    for (const part of this.parts) {
      const { def } = part, shape = shapes[def.id];
      part.pivot = shape.pivot;
      part.screws = shape.screws ?? [];
      part.parent = def.parent ? this.byId.get(def.parent) : undefined;
      part.carrier = part.parent?.node ?? this.tilt;
      const base = part.parent ? shapes[def.parent!].pivot : origin;
      part.slot = V([shape.pivot[0] - base[0], shape.pivot[1] - base[1], shape.pivot[2] - base[2]]);
      part.node.parent = part.carrier;
      part.node.position.copyFrom(part.slot);
      const layer = def.shell ? "shell" : "solid";
      if (shape.still) part.meshes.push(...meshesOf(def.id, shape.still, part.node, mats, scene, { origin: shape.pivot, layer, pickable: true }));
      const frame = new TransformNode(`${def.id}.repere`, scene);
      frame.parent = part.node;
      frame.position = V(shape.pivot).negate();
      for (const mv of shape.moving ?? []) {
        let source: Mesh[] = [];
        mv.indices.forEach((index, n) => {
          const node = new TransformNode(`${def.id}.${mv.key}.${index}`, scene);
          node.parent = frame;
          part.moving.push({ node, key: mv.key, index });
          if (n === 0) {
            source = meshesOf(`${def.id}.${mv.key}`, mv.geos, node, mats, scene, { layer, pickable: true });
            part.meshes.push(...source);
          } else
            for (const m of source) {
              const inst = m.createInstance(`${m.name}.${index}`);
              inst.parent = node;
              inst.isPickable = false;
              part.meshes.push(inst);
            }
        });
      }
      for (const m of part.meshes) {
        // Les petites pièces en série restent à l'intérieur : inutile de calculer leur ombre.
        if (!shape.moving?.some((mv) => mv.indices.length > 1)) room.shadows.addShadowCaster(m, false);
        if (m.material?.name.startsWith("courroie")) this.belts.push({ mesh: m, id: def.id });
      }
    }
    // Chaque courroie défile à sa vitesse : elle a besoin de sa propre matière.
    for (const b of this.belts) {
      if (b.mesh.material!.name.startsWith("courroie/")) continue;
      b.mesh.material = b.mesh.material!.clone(`${b.id}.defilement`);
    }
    this.pose(0);
    this.measure();
    this.layout(room.tables);
    this.buildCaps();
    this.buildGas();
    this.arrow = this.buildArrow();
    scene.onBeforeRenderObservable.add(() => this.update(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000)));
  }

  on(f: (e: AssemblyEvent) => void) {
    this.listeners.push(f);
  }
  private emit(e: AssemblyEvent) {
    for (const f of this.listeners) f(e);
  }

  // -------------------------------------------------------------- construction

  private measure() {
    this.tilt.computeWorldMatrix(true);
    const p = new Vector3();
    for (const part of this.parts) {
      const world = part.node.computeWorldMatrix(true).clone().invert();
      const rot = Matrix.Identity();
      part.rest.toRotationMatrix(rot);
      const lo = new Vector3(Infinity, Infinity, Infinity), hi = lo.negate(), rlo = lo.clone(), rhi = hi.clone();
      for (const m of part.meshes) {
        const toPart = m.computeWorldMatrix(true).multiply(world);
        const pos = m.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], toPart, p);
          lo.minimizeInPlace(p);
          hi.maximizeInPlace(p);
          const r = Vector3.TransformCoordinates(p, rot);
          rlo.minimizeInPlace(r);
          rhi.maximizeInPlace(r);
        }
      }
      part.box = { min: lo, max: hi };
      part.restBox = { min: rlo, max: rhi };
    }
  }

  /** Range les pièces sur les établis, dans l'ordre du démontage : hautes au fond, basses devant. */
  private layout(tables: Table[]) {
    const CELL = 0.02, GAP = 0.036, LABEL = 0.045, MIN = 0.125;
    const order = this.module.steps.flatMap((s) => s.parts).map((id) => this.byId.get(id)!);
    const grids = tables.map((t) => ({
      t, nu: Math.floor((t.width - 0.04) / CELL), nv: Math.floor((t.depth - 0.06) / CELL), used: new Set<number>(),
      spots: [] as { label: string; x: number; z: number; w: number; d: number }[],
    }));
    const foot = order.map((part) => {
      const size = part.restBox.max.subtract(part.restBox.min);
      return { part, cu: Math.ceil((Math.max(size.x, MIN) + GAP) / CELL), cv: Math.ceil((size.z + GAP + LABEL) / CELL), tall: size.y > 0.12 };
    });
    const area = foot.reduce((s, f) => s + f.cu * f.cv, 0);
    let filled = 0;
    for (const { part, cu, cv, tall } of foot) {
      // Les tables se remplissent à parts égales, l'une après l'autre.
      const first = Math.min(grids.length - 1, Math.floor((filled / area) * grids.length));
      filled += cu * cv;
      const place = (g: (typeof grids)[number]): boolean => {
        for (let u = 0; u + cu <= g.nu; u++)
          for (let k = 0; k + cv <= g.nv; k++) {
            const v = tall ? g.nv - cv - k : k;
            let free = true;
            for (let i = u; i < u + cu && free; i++) for (let j = v; j < v + cv; j++) if (g.used.has(i * 1000 + j)) { free = false; break; }
            if (!free) continue;
            for (let i = u; i < u + cu; i++) for (let j = v; j < v + cv; j++) g.used.add(i * 1000 + j);
            const w = cu * CELL, d = cv * CELL;
            const x = u * CELL + w / 2 - (g.nu * CELL) / 2, z = v * CELL + d / 2 - (g.nv * CELL) / 2;
            g.spots.push({ label: part.def.name, x, z, w: w - 0.01, d: d - 0.01 });
            const { min, max } = part.restBox;
            part.home = this.onTable(part, g.t, new Vector3(x - (min.x + max.x) / 2, 0, z + LABEL / 2 - (min.z + max.z) / 2));
            return true;
          }
        return false;
      };
      if (![...grids.slice(first), ...grids.slice(0, first)].some(place)) throw new Error(`Plus de place sur les établis pour : ${part.def.name}`);
    }
    for (const g of grids) this.room.drawMat(g.t, g.spots);
  }

  /** Pose de repos sur une table, au point `local` (repère de la table). */
  private onTable(part: Part, t: Table, local: Vector3) {
    const yaw = Quaternion.RotationAxis(Vector3.Up(), t.yaw);
    const m = Matrix.Identity();
    yaw.toRotationMatrix(m);
    const pos = Vector3.TransformCoordinates(new Vector3(local.x, 0, local.z), m).add(t.center);
    pos.y = t.center.y + 0.003 - part.restBox.min.y;
    return { pos, rot: yaw.multiply(part.rest) };
  }

  /** Faces de coupe : l'intérieur des enveloppes, peint en aplat. */
  private buildCaps() {
    for (const part of this.parts) {
      if (!part.def.shell) continue;
      for (const m of part.meshes as Mesh[]) {
        const c = new Mesh(`${m.name}.coupe`, this.scene);
        m.geometry!.applyToMesh(c);
        c.parent = m.parent;
        c.material = this.mats.section;
        c.isPickable = false;
        c.setEnabled(false);
        part.caps.push(c);
      }
    }
  }

  private buildGas() {
    for (let i = 0; i < this.module.cylinders; i++) {
      const mesh = MeshBuilder.CreateCylinder(`gaz${i}`, { diameter: 2, height: 1, tessellation: 40 }, this.scene);
      const mat = new StandardMaterial(`gaz${i}`, this.scene);
      mat.disableLighting = true;
      mat.alpha = 0.5;
      mesh.material = mat;
      mesh.parent = this.tilt;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.gas.push({ mesh, mat });
    }
  }

  private buildArrow(): TransformNode {
    const root = new TransformNode("fleche", this.scene);
    root.rotationQuaternion = Quaternion.Identity();
    const mat = new StandardMaterial("fleche", this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.15, 0.8, 1);
    mat.alpha = 0.9;
    const shaft = MeshBuilder.CreateCylinder("tige", { diameter: 0.007, height: 0.05, tessellation: 12 }, this.scene);
    shaft.position.y = 0.025;
    const tip = MeshBuilder.CreateCylinder("pointe", { diameterTop: 0, diameterBottom: 0.022, height: 0.03, tessellation: 18 }, this.scene);
    tip.position.y = 0.064;
    for (const m of [shaft, tip]) {
      m.parent = root;
      m.material = mat;
      m.isPickable = false;
    }
    root.setEnabled(false);
    return root;
  }

  // -------------------------------------------------------------- mouvement moteur

  /** Place tous les éléments mobiles pour un angle moteur. */
  pose(theta: number) {
    this.theta = theta;
    for (const part of this.parts) {
      const a = part.state === "installed" ? theta : 0;
      for (const mv of part.moving) {
        const p = this.module.pose(mv.key, mv.index, a);
        mv.node.position.set(p.pos[0] * MM, p.pos[1] * MM, p.pos[2] * MM);
        mv.node.rotation.x = p.rotX ?? 0;
        mv.node.scaling.y = p.scaleY ?? 1;
      }
    }
    const travel = this.module.beltTravel(theta);
    for (const b of this.belts) {
      const t = (b.mesh.material as unknown as { albedoTexture?: { uOffset: number } }).albedoTexture;
      if (t) t.uOffset = -travel[b.id] / 28;
    }
  }

  private updateGas() {
    const show = this.gasVisible && (this.cut || this.xray);
    const colors: [number, number, number][] = [[0.2, 0.55, 1], [0.55, 0.35, 0.95], [1, 0.4, 0.05], [0.45, 0.45, 0.45]];
    this.gas.forEach(({ mesh, mat }, i) => {
      mesh.setEnabled(show);
      if (!show) return;
      const g = this.module.gas(i, this.theta), o = this.module.pivot;
      mesh.position.set((g.center[0] - o[0]) * MM, (g.center[1] - o[1]) * MM, (g.center[2] - o[2]) * MM);
      mesh.scaling.set(g.radius * MM, g.height * MM, g.radius * MM);
      const flash = g.stroke === 2 ? Math.max(0, 1 - g.t * 5) : 0;
      const c = colors[g.stroke];
      mat.emissiveColor.set(Math.min(1, c[0] + flash), Math.min(1, c[1] + flash * 0.8), Math.min(1, c[2] + flash * 0.5));
      mat.alpha = g.stroke === 1 ? 0.35 + 0.35 * g.t : g.stroke === 2 ? 0.75 - 0.35 * g.t : 0.4;
    });
  }

  // -------------------------------------------------------------- vues

  setView(v: { xray?: boolean; cut?: boolean }) {
    if (v.xray !== undefined) this.xray = v.xray;
    if (v.cut !== undefined) this.cut = v.cut;
    if (v.xray) this.cut = false;
    if (v.cut) this.xray = false;
    for (const p of this.parts) this.applyLayer(p);
    // Le plan de coupe passe par l'axe des cylindres et retire la moitié tournée vers l'utilisateur.
    const plane = this.cut ? new Plane(0, 0, -1, this.tilt.position.z) : null;
    for (const m of this.mats.shells()) {
      m.clipPlane = plane;
      m.alpha = this.xray ? 0.16 : 1;
      m.transparencyMode = this.xray ? 2 : 0;
      m.disableDepthWrite = this.xray;
    }
    this.mats.section.clipPlane = plane;
    this.room.refreshShadows();
  }

  /** Une enveloppe déposée redevient opaque et entière. */
  private applyLayer(part: Part) {
    const on = part.installed;
    if (part.def.front) part.node.setEnabled(!(on && this.cut));
    if (!part.def.shell) return;
    for (const m of part.meshes) {
      const name = m.material!.name.split("/")[0];
      m.material = this.mats.get(name, on ? "shell" : "solid");
    }
    for (const c of part.caps) c.setEnabled(on && this.cut);
  }

  /** Redessine les ombres après un changement extérieur. */
  refresh() {
    this.room.refreshShadows();
  }

  setExplode(amount: number) {
    this.explodeAmount = amount;
    for (const p of this.parts) if (p.state === "installed") p.node.position = p.slot.add(p.explode.scale(amount));
    this.room.refreshShadows();
  }

  async flip(to = !this.flipped): Promise<void> {
    if (this.flipping || to === this.flipped) return;
    this.flipping = true;
    this.flipped = to;
    const from = this.tilt.rotation.z, end = to ? Math.PI : 0;
    await this.tween(1.1, (t) => {
      this.tilt.rotation.z = from + (end - from) * ease(t);
    });
    this.flipping = false;
  }

  // -------------------------------------------------------------- règles de montage

  canRemove(part: Part): Verdict {
    if (part.def.fixed) return { ok: false, reasons: [], message: `${part.def.name} : il reste fixé au support.` };
    const reasons = part.def.after.map((id) => this.byId.get(id)!).filter((p) => p.installed);
    if (reasons.length) return { ok: false, reasons };
    return this.policy(part, "remove");
  }

  canInstall(part: Part): Verdict {
    const id = part.def.id;
    const under = this.parts.filter((p) => p.def.after.includes(id) && !p.installed);
    const over = part.def.after.map((a) => this.byId.get(a)!).filter((p) => p.installed);
    if (under.length || over.length) return { ok: false, reasons: [...under, ...over] };
    return this.policy(part, "install");
  }

  /** Emplacements libres possibles : le sien, ou celui d'une pièce identique. */
  private slotsFor(part: Part): Part[] {
    if (!part.def.swapGroup) return [part];
    return this.parts.filter((p) => p.def.swapGroup === part.def.swapGroup && !p.installed && p.state !== "moving");
  }

  private slotWorld(part: Part, slide = 0): { pos: Vector3; rot: Quaternion; axis: Vector3 } {
    const w = part.carrier.computeWorldMatrix(true);
    const rot = new Quaternion();
    w.decompose(undefined, rot, undefined);
    return {
      pos: Vector3.TransformCoordinates(part.slot.add(part.axis.scale(slide)), w),
      rot,
      axis: Vector3.TransformNormal(part.axis, w),
    };
  }

  /** Direction dans laquelle une pièce montée se retire, dans l'atelier. */
  exitAxis(part: Part): Vector3 {
    return this.slotWorld(part).axis.normalizeToNew();
  }

  /** Emplacement le plus proche où la pièce peut se remonter, et sa distance. */
  nearestSlot(part: Part): { owner: Part; distance: number; center: Vector3 } {
    const p = part.node.getAbsolutePosition();
    const middle = part.box.min.add(part.box.max).scale(0.5);
    let best: { owner: Part; distance: number; center: Vector3 } | undefined;
    for (const owner of this.slotsFor(part)) {
      const s = this.slotWorld(owner);
      // On accepte la pièce n'importe où sur son trajet d'approche.
      const along = Math.max(0, Math.min(part.travel, Vector3.Dot(p.subtract(s.pos), s.axis)));
      const distance = Vector3.Distance(p, s.pos.add(s.axis.scale(along)));
      if (!best || distance < best.distance) best = { owner, distance, center: s.pos.add(middle.applyRotationQuaternion(s.rot)) };
    }
    return best!;
  }

  // -------------------------------------------------------------- saisie

  holding(id: string): Part | undefined {
    return this.holds.get(id)?.part;
  }

  grab(part: Part, grabber: Grabber, point: Vector3): boolean {
    if (this.flipping || part.state === "moving" || part.state === "held" || part.state === "sliding") return false;
    let kind: Hold["kind"] = "free";
    if (part.state === "installed") {
      if (this.explodeAmount > 0.01) {
        if (part.def.fixed) return false;
        kind = "inspect";
      } else {
        const v = this.canRemove(part);
        if (!v.ok) {
          this.emit({ type: "refused", part, action: "remove", ...v });
          return false;
        }
        kind = "slide";
      }
    }
    const world = part.node.computeWorldMatrix(true);
    const offset = world.multiply(grabber.matrix().clone().invert());
    if (kind === "slide") part.state = "sliding";
    else {
      this.toWorld(part);
      part.state = "held";
      if (kind === "free") this.showGhost(part, true);
    }
    this.holds.set(grabber.id, { part, grabber, kind, offset, grabPoint: point.clone(), age: 0 });
    grabber.pulse?.(0.35, 30);
    this.emit({ type: "grabbed", part });
    return true;
  }

  /** Rapproche, éloigne ou fait tourner la pièce tenue (joystick, molette). */
  adjust(id: string, push: number, turn: number) {
    const h = this.holds.get(id);
    if (!h || h.kind === "slide") return;
    const t = h.offset.getTranslation(), l = t.length();
    if (push && l > 0.02) h.offset.setTranslation(t.scale(Math.max(0.12, Math.min(3, l + push)) / l));
    if (turn) h.offset = Matrix.RotationY(turn).multiply(h.offset);
  }

  release(id: string, near?: (center: Vector3) => boolean) {
    const h = this.holds.get(id);
    if (!h) return;
    this.holds.delete(id);
    const { part } = h;
    if (h.kind === "slide") {
      part.state = "moving";
      const from = part.slide;
      void this.tween(0.18, (t) => this.slideTo(part, from * (1 - ease(t)))).then(() => {
        if (part.state === "moving") part.state = "installed";
      });
      return;
    }
    this.showGhost(part, false);
    if (h.kind === "inspect") {
      void this.flyToSlot(part, part.explode.scale(this.explodeAmount), 0.45).then(() => this.seat(part, false));
      return;
    }
    const slot = this.nearestSlot(part);
    if (slot.distance < SNAP || near?.(slot.center)) {
      const v = this.canInstall(slot.owner);
      if (v.ok) {
        void this.install(part, slot.owner);
        return;
      }
      this.emit({ type: "refused", part, action: "install", ...v });
    }
    this.putDown(part);
  }

  /** Pose la pièce sous la main si un établi s'y trouve, sinon à sa place habituelle. */
  private putDown(part: Part) {
    const p = part.node.getAbsolutePosition();
    for (const t of this.room.tables) {
      const inv = Matrix.RotationY(-t.yaw), q = Vector3.TransformCoordinates(p.subtract(t.center), inv);
      const c = part.restBox.min.add(part.restBox.max).scale(0.5), half = part.restBox.max.subtract(part.restBox.min).scale(0.5);
      if (Math.abs(q.x + c.x) < t.width / 2 && Math.abs(q.z + c.z) < t.depth / 2 && p.y > t.center.y - 0.15) {
        const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
        const x = lim(q.x + c.x, t.width / 2 - half.x) - c.x, z = lim(q.z + c.z, t.depth / 2 - half.z) - c.z;
        void this.flyTo(part, () => this.onTable(part, t, new Vector3(x, 0, z)), 0.3, 0).then(() => this.rested(part));
        return;
      }
    }
    void this.flyHome(part);
  }

  // -------------------------------------------------------------- déplacements

  private toWorld(part: Part) {
    const pos = new Vector3(), rot = new Quaternion();
    part.node.computeWorldMatrix(true).decompose(undefined, rot, pos);
    part.node.parent = null;
    part.node.position = pos;
    part.node.rotationQuaternion = rot;
  }

  private slideTo(part: Part, d: number) {
    part.slide = d;
    part.node.position = part.slot.add(part.axis.scale(d));
  }

  private seat(part: Part, announce: boolean) {
    part.state = "installed";
    part.slide = 0;
    part.node.parent = part.carrier;
    part.node.rotationQuaternion = Quaternion.Identity();
    part.node.position = part.slot.add(part.explode.scale(this.explodeAmount));
    this.applyLayer(part);
    this.pose(this.theta);
    if (announce) this.emit({ type: "installed", part });
  }

  private detach(part: Part) {
    this.toWorld(part);
    part.slide = 0;
    this.applyLayer(part);
  }

  private rested(part: Part) {
    if (part.state !== "moving") return;
    part.state = "free";
    this.emit({ type: "settled", part });
  }

  /** Anime la pièce vers une pose qui peut elle-même bouger. */
  private flyTo(part: Part, target: () => { pos: Vector3; rot: Quaternion }, seconds: number, hop: number): Promise<void> {
    part.state = "moving";
    const p0 = part.node.position.clone(), r0 = part.node.rotationQuaternion!.clone();
    const id = ++part.motion;
    return this.tween(seconds, (t) => {
      if (part.motion !== id) return;
      const k = ease(t), g = target();
      part.node.position = Vector3.Lerp(p0, g.pos, k);
      part.node.position.y += Math.sin(Math.PI * k) * hop;
      Quaternion.SlerpToRef(r0, g.rot, k, part.node.rotationQuaternion!);
    });
  }

  private flyHome(part: Part, seconds = 0.75) {
    return this.flyTo(part, () => part.home, seconds, 0.12).then(() => this.rested(part));
  }

  private flyToSlot(part: Part, offset: Vector3, seconds: number) {
    return this.flyTo(part, () => {
      const w = part.carrier.computeWorldMatrix(true), rot = new Quaternion();
      w.decompose(undefined, rot, undefined);
      return { pos: Vector3.TransformCoordinates(part.slot.add(offset), w), rot };
    }, seconds, 0);
  }

  /** Remonte une pièce à l'emplacement de `owner` (elle-même, ou une pièce identique). */
  private async install(part: Part, owner: Part, quick = false): Promise<void> {
    if (owner !== part) [part.slot, owner.slot] = [owner.slot, part.slot];
    const d = Math.min(part.travel, 0.09);
    const near = this.nearestSlot(part).distance < 0.2;
    await this.flyToSlot(part, part.axis.scale(d), quick ? 0.35 : near ? 0.22 : 0.7);
    part.node.parent = part.carrier;
    part.node.rotationQuaternion = Quaternion.Identity();
    await this.tween(quick ? 0.12 : 0.24, (t) => this.slideTo(part, d * (1 - t * t)));
    this.seat(part, true);
  }

  /** Dépose automatique, jusqu'à l'établi. */
  async autoRemove(part: Part, force = false): Promise<boolean> {
    if (part.state !== "installed" || this.flipping) return false;
    if (!force) {
      const v = this.canRemove(part);
      if (!v.ok) {
        this.emit({ type: "refused", part, action: "remove", ...v });
        return false;
      }
    }
    part.state = "moving";
    await this.tween(0.3, (t) => this.slideTo(part, part.travel * ease(t)));
    this.detach(part);
    this.emit({ type: "removed", part });
    await this.flyHome(part);
    return true;
  }

  async autoInstall(part: Part): Promise<boolean> {
    if (part.state !== "free" || this.flipping) return false;
    const v = this.canInstall(part);
    if (!v.ok) {
      this.emit({ type: "refused", part, action: "install", ...v });
      return false;
    }
    await this.install(part, part);
    return true;
  }

  /** Remet toute la machine dans un état donné, sans passer par les étapes. */
  async resetAll(assembled: boolean): Promise<void> {
    for (const [id, h] of [...this.holds]) {
      this.showGhost(h.part, false);
      if (h.kind === "slide") this.seat(h.part, false);
      this.holds.delete(id);
    }
    // Laisse finir les mouvements en cours avant d'en lancer d'autres sur les mêmes pièces.
    while (this.parts.some((p) => p.state === "moving")) await this.tween(0.05, () => {});
    this.setExplode(0);
    const order = this.module.steps.flatMap((s) => s.parts).map((id) => this.byId.get(id)!);
    if (assembled) order.reverse();
    const jobs: Promise<unknown>[] = [];
    order.forEach((part, i) => {
      const done = assembled ? part.state === "installed" : part.state === "free";
      if (done) return;
      const run = async () => {
        if (assembled) {
          await this.flyToSlot(part, Vector3.Zero(), 0.7);
          this.seat(part, false);
        } else {
          this.detach(part);
          await this.flyHome(part, 0.8);
        }
      };
      part.state = "moving";
      jobs.push(this.tween(0.02 + i * 0.028, () => {}).then(run));
    });
    await Promise.all(jobs);
    this.room.refreshShadows();
  }

  tween(seconds: number, step: (t: number) => void): Promise<void> {
    return new Promise((resolve) => {
      let t = 0;
      this.tweens.add((dt) => {
        t = Math.min(1, t + dt / Math.max(seconds, 1e-3));
        step(t);
        if (t < 1) return true;
        resolve();
        return false;
      });
    });
  }

  // -------------------------------------------------------------- à chaque image

  private update(dt: number) {
    this.clock += dt;
    let dirty = this.holds.size > 0 || this.tweens.size > 0;
    for (const f of [...this.tweens]) if (!f(dt)) this.tweens.delete(f);
    for (const h of this.holds.values()) this.follow(h, dt);
    this.cull();
    this.updateGas();
    this.updateArrow();
    if (this.gasVisible) dirty = true;
    if (dirty) this.room.refreshShadows();
  }

  /** Ne dessine pas les pièces enfermées dans une machine close. */
  private cull() {
    const open = this.xray || this.cut || this.explodeAmount > 0;
    for (const p of this.parts) {
      if (!p.def.inside) continue;
      const hidden = !open && p.state === "installed" && p.def.inside.every((id) => this.byId.get(id)!.state === "installed");
      if (hidden === p.hidden) continue;
      p.hidden = hidden;
      for (const m of p.meshes) m.isVisible = !hidden;
    }
  }

  private follow(h: Hold, dt: number) {
    const { part, grabber } = h;
    h.age += dt;
    const target = h.offset.multiply(grabber.matrix());
    if (h.kind === "slide") {
      const s = this.slotWorld(part);
      let d: number;
      const ray = grabber.ray?.();
      if (ray) {
        // Point de l'axe (passant par le point saisi) le plus proche du curseur.
        const w = h.grabPoint.subtract(ray.o), b = Vector3.Dot(s.axis, ray.d), den = 1 - b * b;
        const k = den > 0.05 ? (b * Vector3.Dot(w, ray.d) - Vector3.Dot(w, s.axis)) / den : (h.start ?? 0) + dt * 0.12;
        h.start ??= k;
        d = k - h.start;
      } else d = Vector3.Dot(target.getTranslation().subtract(s.pos), s.axis);
      const before = part.slide;
      d = Math.max(0, d);
      if (d >= part.travel) {
        this.detach(part);
        part.state = "held";
        h.kind = "free";
        h.age = 0;
        this.showGhost(part, true);
        grabber.pulse?.(0.7, 45);
        this.emit({ type: "removed", part });
        return;
      }
      this.slideTo(part, d);
      // Crans légers pendant le coulissement.
      if (Math.floor(d / 0.012) !== Math.floor(before / 0.012)) grabber.pulse?.(0.18, 12);
      return;
    }
    // Une pièce saisie de loin vient se placer à portée de main.
    if (!grabber.ray) {
      const t = h.offset.getTranslation(), l = t.length();
      if (l > 0.55 && h.age < 1.2) h.offset.setTranslation(t.scale(Math.max(0.55, l - dt * 2.6) / l));
    }
    const pos = new Vector3(), rot = new Quaternion();
    target.decompose(undefined, rot, pos);
    if (grabber.ray) {
      // À la souris, on ne peut pas tourner la pièce : elle prend l'orientation de son logement.
      rot.copyFrom(this.slotWorld(part).rot);
      const m = Matrix.Identity();
      rot.toRotationMatrix(m);
      pos.copyFrom(grabber.matrix().getTranslation().subtract(Vector3.TransformNormal(part.box.min.add(part.box.max).scale(0.5), m)));
    }
    const k = grabber.ray ? 1 - Math.exp(-dt * 16) : h.age > 0.35 ? 1 : 1 - Math.exp(-dt * (12 + h.age * 160));
    part.node.position = Vector3.Lerp(part.node.position, pos, k);
    Quaternion.SlerpToRef(part.node.rotationQuaternion!, rot, k, part.node.rotationQuaternion!);
    this.updateGhost(part);
  }

  // -------------------------------------------------------------- aides visuelles

  ghosts = true;

  private showGhost(part: Part, on: boolean) {
    if (!on) {
      part.ghost?.setEnabled(false);
      return;
    }
    if (!this.ghosts) return;
    if (!part.ghost) {
      const root = new TransformNode(`${part.def.id}.fantome`, this.scene);
      const inv = part.node.computeWorldMatrix(true).clone().invert();
      for (const m of part.meshes) {
        const g = new Mesh(`${m.name}.fantome`, this.scene);
        const src = (m as InstancedMesh).sourceMesh ?? (m as Mesh);
        src.geometry!.applyToMesh(g);
        g.material = this.mats.ghost;
        g.isPickable = false;
        g.parent = root;
        g.rotationQuaternion = new Quaternion();
        m.computeWorldMatrix(true).multiply(inv).decompose(g.scaling, g.rotationQuaternion, g.position);
      }
      part.ghost = root;
    }
    this.updateGhost(part);
  }

  private updateGhost(part: Part) {
    if (!part.ghost || !this.ghosts) return;
    const { owner, distance } = this.nearestSlot(part);
    part.ghost.setEnabled(this.canInstall(owner).ok);
    part.ghost.parent = owner.carrier;
    part.ghost.position = owner.slot;
    this.mats.ghost.alpha = distance < SNAP ? 0.62 : 0.24 + 0.1 * Math.sin(this.clock * 5);
  }

  /** Flèche indiquant dans quel sens sortir une pièce. */
  pointOut(part?: Part) {
    this.arrowFor = part;
  }

  private updateArrow() {
    const p = this.arrowFor;
    const on = !!p && p.state === "installed" && this.explodeAmount < 0.01 && !this.gasVisible;
    this.arrow.setEnabled(on);
    if (!on || !p) return;
    const w = p.node.computeWorldMatrix(true);
    const c = p.box.min.add(p.box.max).scale(0.5), half = p.box.max.subtract(p.box.min).scale(0.5);
    const reach = Math.abs(p.axis.x) * half.x + Math.abs(p.axis.y) * half.y + Math.abs(p.axis.z) * half.z;
    const local = c.add(p.axis.scale(reach + 0.012 + 0.012 * Math.sin(this.clock * 4)));
    this.arrow.position = Vector3.TransformCoordinates(local, w);
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), Vector3.TransformNormal(p.axis, w).normalize(), this.arrow.rotationQuaternion!);
  }

  tint(part: Part, color: Color3 | null, alpha = 0.25) {
    for (const m of part.meshes) {
      const t = (m as InstancedMesh).sourceMesh ?? m;
      t.renderOverlay = !!color;
      if (color) {
        t.overlayColor = color;
        t.overlayAlpha = alpha;
      }
    }
  }

  // -------------------------------------------------------------- pointage

  private *targets(): Generator<{ part: Part; mesh: AbstractMesh; soft: boolean }> {
    for (const part of this.parts) {
      if (part.hidden || !part.node.isEnabled()) continue;
      const soft = this.xray && !!part.def.shell && part.installed;
      for (const mesh of part.meshes) yield { part, mesh, soft };
    }
  }

  pick(ray: Ray3, max = 12, ignore?: (p: Part) => boolean): Hit | undefined {
    let best: Hit | undefined, bestSoft: Hit | undefined;
    const inv = new Matrix(), o = new Vector3(), d = new Vector3(), to = new Vector3();
    for (const { part, mesh, soft } of this.targets()) {
      if (ignore?.(part)) continue;
      const limit = (soft ? bestSoft : best)?.distance ?? max;
      const s = mesh.getBoundingInfo().boundingSphere;
      s.centerWorld.subtractToRef(ray.o, to);
      const along = Vector3.Dot(to, ray.d);
      if (to.lengthSquared() - along * along > s.radiusWorld ** 2 || along + s.radiusWorld < 0 || along - s.radiusWorld > limit) continue;
      const tree = bvhOf((mesh as InstancedMesh).sourceMesh ?? mesh);
      if (!tree) continue;
      mesh.getWorldMatrix().invertToRef(inv);
      Vector3.TransformCoordinatesToRef(ray.o, inv, o);
      Vector3.TransformNormalToRef(ray.d, inv, d);
      const cutAway = this.cut && part.def.shell && part.installed ? (t: number) => ray.o.z + ray.d.z * t >= this.tilt.position.z : undefined;
      const t = tree.ray([o.x, o.y, o.z], [d.x, d.y, d.z], limit, cutAway);
      if (t >= limit) continue;
      const hit = { part, distance: t, point: ray.o.add(ray.d.scale(t)) };
      if (soft) bestSoft = hit;
      else best = hit;
    }
    return best ?? bestSoft;
  }

  /** Pièce la plus proche d'un point (saisie directe à la main). */
  touch(point: Vector3, radius: number, ignore?: (p: Part) => boolean): Hit | undefined {
    let best: Hit | undefined;
    const inv = new Matrix(), o = new Vector3();
    for (const { part, mesh, soft } of this.targets()) {
      if (soft || part.def.fixed || ignore?.(part)) continue;
      const limit = best?.distance ?? radius;
      const s = mesh.getBoundingInfo().boundingSphere;
      if (Vector3.Distance(s.centerWorld, point) - s.radiusWorld > limit) continue;
      const tree = bvhOf((mesh as InstancedMesh).sourceMesh ?? mesh);
      if (!tree) continue;
      mesh.getWorldMatrix().invertToRef(inv);
      Vector3.TransformCoordinatesToRef(point, inv, o);
      const t = tree.distance([o.x, o.y, o.z], limit);
      if (t < limit) best = { part, distance: t, point: point.clone() };
    }
    return best;
  }
}
