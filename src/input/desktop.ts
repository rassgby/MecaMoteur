/** Souris, clavier et écran tactile : se déplacer, zoomer, tourner autour de la machine, saisir, double-cliquer. */
import { ArcRotateCamera, Matrix, type Scene, Vector3 } from "@babylonjs/core";
import type { Assembly, Grabber, Hit, Part, Ray3 } from "../core/assembly.ts";
import type { Hole, Screw, Tool } from "../core/toolkit.ts";
import type { Workshop } from "../core/workshop.ts";

const DRAG = 6; // pixels avant de considérer un glissement
const WALK = 1.3; // mètres par seconde
const TURN = 1.5; // radians par seconde
const NEAR = 0.22; // distance minimale au point visé par le zoom
/** Murs, sol et plafond, avec une marge : l'œil reste entre ces bornes. */
const INSIDE = { min: new Vector3(-3.65, 0.2, -3.05), max: new Vector3(3.65, 2.9, 3.05) };
const CLEAR = 0.5; // on ne traverse pas la machine en marchant

/** Direction de marche : droite, haut, avant, rotation. */
type Move = [right: number, up: number, ahead: number, turn: number];
/** Touches repérées par leur place : KeyW est la touche Z d'un clavier AZERTY. */
const KEYS: Record<string, Move> = {
  ArrowUp: [0, 0, 1, 0], KeyW: [0, 0, 1, 0],
  ArrowDown: [0, 0, -1, 0], KeyS: [0, 0, -1, 0],
  ArrowLeft: [-1, 0, 0, 0], KeyA: [-1, 0, 0, 0],
  ArrowRight: [1, 0, 0, 0], KeyD: [1, 0, 0, 0],
  KeyR: [0, 1, 0, 0], KeyF: [0, -1, 0, 0],
  KeyQ: [0, 0, 0, 1], KeyE: [0, 0, 0, -1],
};

export class DesktopInput {
  readonly camera: ArcRotateCamera;
  enabled = true;
  private canvas: HTMLCanvasElement;
  private scene: Scene;
  private shop: Workshop;
  private machine: Assembly;
  private cursor = { x: 0, y: 0 };
  private down?: { hit: Hit; x: number; y: number; movable: boolean; told?: boolean };
  private dragging = false;
  private depth = 1;
  /** Distance réellement affichée, et réglage à la molette : le logement n'attire alors plus la pièce. */
  private shown = 1;
  private manual = false;
  private lastClick = { on: undefined as Part | Screw | undefined, time: 0 };
  /** Bouton enfoncé avec un outil en main : dernière vis travaillée. */
  private working?: { last?: Hole };
  /** Bouton enfoncé sur une vis libre. */
  private screw?: { screw: Screw; x: number; y: number };

  /** Touches et boutons de déplacement maintenus. */
  private keys = new Set<string>();
  private speed: Move = [0, 0, 0, 0];
  /** Zoom restant à parcourir (logarithme du rapport) et point qui reste fixe à l'écran. */
  private zooming?: { left: number; pivot: Vector3 };

  constructor(scene: Scene, canvas: HTMLCanvasElement, shop: Workshop) {
    this.scene = scene;
    this.canvas = canvas;
    this.shop = shop;
    this.machine = shop.machine;
    const c = new ArcRotateCamera("ecran", -Math.PI / 2 - 0.55, 1.24, 1.12, new Vector3(0, 1.13, 0.33), scene);
    c.minZ = 0.03;
    c.maxZ = 30;
    c.fov = 0.82;
    c.lowerRadiusLimit = 0.35;
    c.upperRadiusLimit = 3.4;
    c.lowerBetaLimit = 0.15;
    c.upperBetaLimit = 1.9;
    c.pinchDeltaPercentage = 0.01;
    c.panningSensibility = 1600;
    c.angularSensibilityX = c.angularSensibilityY = 700;
    c.inertia = 0.82;
    // Molette et clavier sont gérés ici : zoom vers le curseur, et marche au lieu de rotation.
    c.inputs.removeByType("ArcRotateCameraMouseWheelInput");
    c.inputs.removeByType("ArcRotateCameraKeyboardMoveInput");
    c.attachControl(canvas, true);
    // La caméra reste dans la pièce, au-dessus du sol.
    c.onAfterCheckInputsObservable.add(() => {
      c.target.set(clamp(c.target.x, -3.5, 3.5), clamp(c.target.y, 0.3, 2.2), clamp(c.target.z, -2.9, 2.9));
    });
    this.camera = c;

    canvas.addEventListener("pointerdown", (e) => this.onDown(e), { capture: true });
    canvas.addEventListener("pointermove", (e) => this.onMove(e));
    window.addEventListener("pointerup", () => this.onUp());
    window.addEventListener("pointercancel", () => this.onUp());
    canvas.addEventListener("pointerleave", () => !this.dragging && shop.hover("souris"));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    let screwing: Part | undefined;
    shop.subscribe(() => {
      // Pendant une étape guidée, la vue accompagne : au-dessus pour les vis, de côté pour sortir la pièce.
      if (!this.enabled || shop.busy || shop.screwing === screwing) return;
      screwing = shop.screwing;
      if (screwing) this.above();
      else if (this.camera.beta < 0.5) shop.onFrame?.("machine");
    });
    // Plus rien à visser : l'outil se range et la souris peut de nouveau saisir la pièce.
    shop.kit.on((e) => {
      if (this.enabled && e.part && ((e.type === "out" && shop.kit.loose(e.part)) || (e.type === "torqued" && shop.kit.done(e.part)))) queueMicrotask(() => this.take());
    });
    canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    window.addEventListener("keydown", (e) => this.onKey(e));
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    scene.onBeforeRenderObservable.add(() => this.travel(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000)));
  }

  private onKey(e: KeyboardEvent) {
    // Un raccourci du navigateur n'est pas un déplacement (et macOS n'annonce pas toujours le relâchement).
    if (e.ctrlKey || e.metaKey || e.altKey) return this.keys.clear();
    if (e.key === "Escape") return this.take();
    if (!this.enabled || e.target instanceof HTMLInputElement) return;
    if (e.key === "+" || e.key === "=") this.zoom(1);
    else if (e.key === "-") this.zoom(-1);
    else if (KEYS[e.code]) this.keys.add(e.code);
    else return;
    e.preventDefault();
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    if (!this.enabled) return;
    this.track(e);
    const pixels = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 400 : 1);
    // Pincer un pavé tactile envoie de très petites valeurs, avec ctrlKey.
    const amount = clamp(pixels * (e.ctrlKey ? 0.01 : 0.0016), -0.5, 0.5);
    // Pièce en main, la molette la rapproche ou l'éloigne.
    if (this.dragging) {
      if (this.machine.holding("souris")?.state !== "held") return; // encore dans son logement
      this.depth = clamp((this.manual ? this.depth : this.shown) * Math.exp(-amount), 0.3, 3);
      this.manual = true;
    } else this.zoomBy(amount, this.ray());
  }

  /** Avance (1) ou recule (-1) d'un cran vers le centre de la vue. */
  zoom(steps: number) {
    if (this.enabled) this.zoomBy(-0.25 * steps);
  }

  private zoomBy(amount: number, ray?: Ray3) {
    this.framing++; // l'utilisateur reprend la main sur le cadrage automatique
    const { offset, eye } = this.eye(), o = ray?.o ?? eye, d = ray?.d ?? offset.scale(-1 / offset.length());
    const reach = this.machine.pick({ o, d }, 12, (p) => p.state === "held")?.distance ?? this.camera.radius;
    this.zooming = { left: clamp((this.zooming?.left ?? 0) + amount, -1.5, 1.5), pivot: o.add(d.scale(reach)) };
  }

  /** Maintient ou relâche un déplacement, depuis un bouton à l'écran. */
  hold(code: string, on: boolean) {
    if (on && this.enabled) this.keys.add(code);
    else this.keys.delete(code);
  }

  /** Position de l'œil, déduite des réglages de la caméra. */
  private eye(): { offset: Vector3; eye: Vector3 } {
    const { alpha, beta, radius, target } = this.camera, s = Math.sin(beta);
    const offset = new Vector3(Math.cos(alpha) * s, Math.cos(beta), Math.sin(alpha) * s).scale(radius);
    return { offset, eye: target.add(offset) };
  }

  /** Fait avancer la marche et le zoom, une fois par image. */
  private travel(dt: number) {
    if (!this.enabled) {
      this.keys.clear();
      this.zooming = undefined;
      this.speed = [0, 0, 0, 0];
      return;
    }
    const c = this.camera, want: Move = [0, 0, 0, 0];
    for (const k of this.keys) KEYS[k]?.forEach((v, i) => (want[i] += v));
    const ease = 1 - Math.exp(-dt * 12);
    this.speed.forEach((v, i) => {
      const next = v + (clamp(want[i], -1, 1) - v) * ease;
      this.speed[i] = Math.abs(next) < 0.002 ? 0 : next;
    });
    const [right, up, ahead, turn] = this.speed;
    if (right || up || ahead || turn) {
      this.framing++;
      const { eye } = this.eye();
      if (turn) {
        // On tourne la tête sur place : l'œil ne bouge pas, le point visé si.
        c.alpha += turn * TURN * dt;
        c.target.copyFrom(eye.subtract(this.eye().offset));
      }
      const fx = -Math.cos(c.alpha), fz = -Math.sin(c.alpha), l = Math.max(1, Math.hypot(right, ahead)), k = (WALK * dt) / l;
      const step = new Vector3((fx * ahead + fz * right) * k, up * WALK * 0.6 * dt, (fz * ahead - fx * right) * k);
      // Contre la machine, on glisse autour au lieu de la traverser.
      const m = this.machine.tilt.position, ax = eye.x - m.x, az = eye.z - m.z, r = Math.hypot(ax, az) || 1;
      const inward = -(step.x * ax + step.z * az) / r;
      if (inward > 0 && r - inward < CLEAR && eye.y < 1.75) {
        step.x += (ax / r) * inward;
        step.z += (az / r) * inward;
      }
      c.target.addInPlace(contain(eye, step));
    }
    const z = this.zooming;
    if (z) {
      const part = Math.abs(z.left) < 0.002 ? z.left : z.left * ease;
      z.left -= part;
      const { offset, eye } = this.eye(), away = eye.subtract(z.pivot), reach = away.length();
      const radius = clamp(c.radius * Math.exp(part), c.lowerRadiusLimit!, c.upperRadiusLimit!);
      const k = part < 0 ? Math.max(Math.exp(part), Math.min(1, NEAR / reach)) : radius / c.radius;
      // Le point visé garde sa place à l'écran ; l'œil s'en approche ou s'en éloigne.
      const step = contain(eye, away.scale(k - 1));
      c.target.copyFrom(eye.add(step).subtract(offset.scale(radius / c.radius)));
      c.radius = radius;
      if (!z.left) this.zooming = undefined;
    }
  }

  private holdCamera(hold: boolean) {
    if (hold) this.camera.detachControl();
    else this.camera.attachControl(this.canvas, true);
  }

  /** Prend un outil, ou le repose si on l'avait déjà. */
  take(tool?: Tool) {
    const { kit } = this.shop, had = kit.toolOf("souris");
    if (this.working) this.onUp();
    if (had) kit.release("souris");
    if (!tool || tool === had || this.shop.busy || !this.enabled) return;
    void this.shop.beforeTouch();
    this.shop.hover("souris");
    kit.hover("souris");
    kit.grabTool(tool, this.grabber);
    this.above();
  }

  /** Vue plongeante : toutes les vis du couvercle sont visibles et rien ne les cache. */
  private above() {
    const { alpha, beta } = this.camera;
    if (!this.shop.screwable || this.machine.flipped || beta < 0.25) return;
    // Visée un peu au-delà du moteur : la rangée du fond se voit par-dessus le bombé du couvercle.
    this.frame(1.05, 1.3, undefined, 0.17, 0.35 - Math.sin(alpha) * 0.1, -Math.cos(alpha) * 0.1);
  }

  private double(on: Part | Screw): boolean {
    const now = performance.now(), again = this.lastClick.on === on && now - this.lastClick.time < 380;
    this.lastClick = { on, time: now };
    return again;
  }

  private framing = 0;
  /** Recule ou rapproche la caméra pour garder la vue utile à l'écran. */
  frame(radius: number, height: number, alpha?: number, beta?: number, z = 0.33, x = 0) {
    const c = this.camera, id = ++this.framing;
    this.zooming = undefined;
    // Écran en hauteur : on recule pour garder la machine entière.
    radius = Math.min(c.upperRadiusLimit!, radius * clamp((1.2 * this.canvas.clientHeight) / this.canvas.clientWidth, 1, 2.2));
    const from = { r: c.radius, t: c.target.clone(), a: c.alpha, b: c.beta }, to = new Vector3(x, height, z);
    // Par le plus court chemin, même après plusieurs tours de caméra.
    if (alpha !== undefined) alpha += Math.round((c.alpha - alpha) / (2 * Math.PI)) * 2 * Math.PI;
    void this.machine.tween(0.8, (t) => {
      if (id !== this.framing) return;
      const k = t * t * (3 - 2 * t);
      c.radius = from.r + (radius - from.r) * k;
      // Modifié sur place : réaffecter `target` ferait recalculer le rayon par Babylon.
      Vector3.LerpToRef(from.t, to, k, c.target);
      if (alpha !== undefined) c.alpha = from.a + (alpha - from.a) * k;
      if (beta !== undefined) c.beta = from.b + (beta - from.b) * k;
    });
  }

  /** Montre ensemble une pièce posée sur l'établi et la machine, si l'une des deux sort de la vue. */
  seek(part: Part) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, side = Math.min(210, w * 0.2);
    const a = this.machine.tilt.position, b = part.node.getAbsolutePosition();
    const seen = [a, b].every((p) => {
      const s = this.project(p);
      return s.x > side && s.x < w - side && s.y > 150 && s.y < h - 90;
    });
    if (seen) return;
    // Regard perpendiculaire à la ligne machine-pièce, depuis le côté libre de l'atelier.
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, sign = dx > 0 ? -1 : 1;
    const half = Math.atan(Math.tan(this.camera.fov / 2) * Math.min(1.5, w / h) * 0.5);
    const radius = clamp(l / 2 / Math.tan(half), 1.4, 2.9);
    this.frame(radius, 1, Math.atan2(dx * sign, -dz * sign), 1.02, (a.z + b.z) / 2, (a.x + b.x) / 2);
  }

  private track(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private ray(): Ray3 {
    const r = this.scene.createPickingRay(this.cursor.x, this.cursor.y, Matrix.Identity(), this.camera);
    return { o: r.origin, d: r.direction };
  }

  private project(p: Vector3): { x: number; y: number } {
    const v = this.camera.viewport.toGlobal(this.canvas.clientWidth, this.canvas.clientHeight);
    const s = Vector3.Project(p, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), v);
    return { x: s.x, y: s.y };
  }

  private readonly grabber: Grabber = {
    id: "souris",
    ray: () => this.ray(),
    matrix: () => {
      const r = this.ray();
      const part = this.machine.holding("souris");
      let depth = this.depth;
      if (part && part.state === "held" && !this.manual) {
        // En approchant du logement, la pièce rejoint sa profondeur.
        const { center } = this.machine.nearestSlot(part), q = this.project(center);
        const k = clamp(1.25 - Math.hypot(q.x - this.cursor.x, q.y - this.cursor.y) / 320, 0, 1);
        depth += (Vector3.Dot(center.subtract(r.o), r.d) - depth) * k;
      }
      this.shown = depth;
      const p = r.o.add(r.d.scale(depth));
      return Matrix.Translation(p.x, p.y, p.z);
    },
  };

  /** Cette pièce viendrait-elle si on la tirait maintenant ? */
  private movable(p: Part): boolean {
    return p.state === "free" || (p.state === "installed" && !p.def.fixed && (this.machine.explodeAmount > 0 || this.machine.canRemove(p).ok));
  }

  private onDown(e: PointerEvent) {
    if (!this.enabled || e.button !== 0) return;
    this.track(e);
    const { kit } = this.shop, ray = this.ray(), hit = this.machine.pick(ray), reach = hit?.distance ?? 9;
    if (kit.enabled && !this.shop.busy) {
      const empty = kit.pickHole(ray, reach, true), small = kit.pick(ray, reach);
      if (empty) {
        // Un clic sur un trou vide y amène la vis suivante.
        void kit.sendToHole(undefined, empty);
        return;
      }
      if (small?.tool) return this.take(small.tool);
      if (kit.toolOf("souris")) {
        const hole = kit.pickHole(ray, reach);
        if (hole) {
          this.holdCamera(true);
          this.working = { last: hole };
          kit.work("souris", hole);
        }
        return;
      }
      if (small?.screw) {
        this.screw = { screw: small.screw, x: this.cursor.x, y: this.cursor.y };
        this.holdCamera(true);
        return;
      }
    }
    if (!hit) return;
    const movable = this.movable(hit.part);
    this.down = { hit, x: this.cursor.x, y: this.cursor.y, movable };
    // Sur une pièce mobile, le glissement déplace la pièce et non la caméra.
    if (movable) this.holdCamera(true);
  }

  private onMove(e: PointerEvent) {
    if (!this.enabled) return;
    this.track(e);
    const { kit } = this.shop;
    if (this.working) {
      // Bouton maintenu, on passe d'une vis à la suivante.
      const ray = this.ray(), hole = kit.busy("souris") ? undefined : kit.pickHole(ray, this.machine.pick(ray)?.distance ?? 9);
      if (hole && hole !== this.working.last) kit.work("souris", (this.working.last = hole));
      return;
    }
    if (this.screw) {
      const s = this.screw;
      if (!kit.screwOf("souris") && Math.hypot(this.cursor.x - s.x, this.cursor.y - s.y) > DRAG) {
        kit.hover("souris");
        kit.grabScrew(s.screw, this.grabber);
        this.canvas.style.cursor = "grabbing";
      }
      return;
    }
    const d = this.down;
    if (d && !d.movable && !d.told && Math.hypot(this.cursor.x - d.x, this.cursor.y - d.y) > DRAG && !this.shop.busy) {
      // La vue tourne, mais on dit pourquoi la pièce ne vient pas.
      d.told = true;
      this.shop.explain(d.hit.part);
    }
    if (d && !this.dragging && d.movable && Math.hypot(this.cursor.x - d.x, this.cursor.y - d.y) > DRAG && !this.shop.busy) {
      if (this.shop.running) {
        void this.shop.beforeTouch();
        this.down = undefined;
        this.holdCamera(false);
        return;
      }
      this.depth = d.hit.distance;
      this.manual = false;
      this.dragging = this.machine.grab(d.hit.part, this.grabber, d.hit.point);
      this.canvas.style.cursor = "grabbing";
    }
    if (!this.down && !this.dragging && e.buttons === 0) {
      const ray = this.ray(), hit = this.shop.busy ? undefined : this.machine.pick(ray), reach = hit?.distance ?? 9;
      const small = this.shop.busy ? undefined : kit.pick(ray, reach), tool = kit.toolOf("souris");
      const hole = kit.enabled && !this.shop.busy ? (kit.pickHole(ray, reach, true) ?? (tool && kit.pickHole(ray, reach))) : undefined;
      kit.hover("souris", small?.tool ?? (tool ? undefined : small?.screw));
      this.shop.hover("souris", tool || small || hole ? undefined : hit?.part);
      this.canvas.style.cursor = hole || small ? "pointer" : !tool && hit && this.movable(hit.part) ? "grab" : "default";
    }
  }

  private onUp() {
    if (!this.enabled) return;
    const { kit } = this.shop;
    if (this.working) {
      this.working = undefined;
      kit.rest("souris");
      this.holdCamera(false);
      return;
    }
    if (this.screw) {
      const { screw } = this.screw;
      this.screw = undefined;
      this.holdCamera(false);
      this.canvas.style.cursor = "default";
      if (kit.screwOf("souris")) kit.release("souris");
      else if (this.double(screw)) void kit.sendToHole(screw);
      return;
    }
    const d = this.down;
    this.down = undefined;
    if (d?.movable) this.holdCamera(false);
    if (this.dragging) {
      this.dragging = false;
      this.canvas.style.cursor = "default";
      // C'est le curseur qui compte : un geste rapide devance la pièce.
      this.machine.release("souris", (center) => {
        const a = this.project(center);
        return Math.hypot(a.x - this.cursor.x, a.y - this.cursor.y) < 60;
      });
      return;
    }
    if (!d || Math.hypot(this.cursor.x - d.x, this.cursor.y - d.y) > DRAG) return;
    const again = this.double(d.hit.part);
    this.shop.select(d.hit.part);
    if (again) void this.shop.act(d.hit.part);
  }
}

/** Retire d'un déplacement ce qui ferait sortir l'œil de la pièce. */
function contain(eye: Vector3, step: Vector3): Vector3 {
  for (const a of ["x", "y", "z"] as const) {
    const to = eye[a] + step[a];
    if (step[a] > 0) step[a] = Math.max(0, Math.min(to, INSIDE.max[a]) - eye[a]);
    else step[a] = Math.min(0, Math.max(to, INSIDE.min[a]) - eye[a]);
  }
  return step;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
