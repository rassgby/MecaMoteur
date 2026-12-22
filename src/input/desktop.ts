/** Souris et écran tactile : tourner autour de la machine, saisir, double-cliquer. */
import { ArcRotateCamera, Matrix, type Scene, Vector3 } from "@babylonjs/core";
import type { Assembly, Grabber, Hit, Part, Ray3 } from "../core/assembly.ts";
import type { Hole, Screw, Tool } from "../core/toolkit.ts";
import type { Workshop } from "../core/workshop.ts";

const DRAG = 6; // pixels avant de considérer un glissement

export class DesktopInput {
  readonly camera: ArcRotateCamera;
  enabled = true;
  private canvas: HTMLCanvasElement;
  private scene: Scene;
  private shop: Workshop;
  private machine: Assembly;
  private cursor = { x: 0, y: 0 };
  private down?: { hit: Hit; x: number; y: number; movable: boolean };
  private dragging = false;
  private depth = 1;
  private lastClick = { on: undefined as Part | Screw | undefined, time: 0 };
  /** Bouton enfoncé avec un outil en main : dernière vis travaillée. */
  private working?: { last?: Hole };
  /** Bouton enfoncé sur une vis libre. */
  private screw?: { screw: Screw; x: number; y: number };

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
    c.wheelDeltaPercentage = 0.012;
    c.pinchDeltaPercentage = 0.01;
    c.panningSensibility = 1600;
    c.angularSensibilityX = c.angularSensibilityY = 700;
    c.inertia = 0.82;
    c.attachControl(canvas, true);
    // La caméra reste dans la pièce, au-dessus du sol.
    c.onAfterCheckInputsObservable.add(() => {
      c.target.set(clamp(c.target.x, -1.6, 1.6), clamp(c.target.y, 0.5, 2), clamp(c.target.z, -1.2, 1.4));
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
    window.addEventListener("keydown", (e) => e.key === "Escape" && this.take());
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

  private track(e: PointerEvent) {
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
      if (part && part.state === "held") {
        // En approchant du logement, la pièce rejoint sa profondeur.
        const { center } = this.machine.nearestSlot(part), q = this.project(center);
        const k = clamp(1.25 - Math.hypot(q.x - this.cursor.x, q.y - this.cursor.y) / 320, 0, 1);
        depth += (Vector3.Dot(center.subtract(r.o), r.d) - depth) * k;
      }
      const p = r.o.add(r.d.scale(depth));
      return Matrix.Translation(p.x, p.y, p.z);
    },
  };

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
    const p = hit.part;
    const movable = p.state === "free" || (p.state === "installed" && !p.def.fixed && (this.machine.explodeAmount > 0 || this.machine.canRemove(p).ok));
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
    if (d && !this.dragging && d.movable && Math.hypot(this.cursor.x - d.x, this.cursor.y - d.y) > DRAG && !this.shop.busy) {
      if (this.shop.running) {
        void this.shop.beforeTouch();
        this.down = undefined;
        this.holdCamera(false);
        return;
      }
      this.depth = d.hit.distance;
      this.dragging = this.machine.grab(d.hit.part, this.grabber, d.hit.point);
      this.canvas.style.cursor = "grabbing";
    }
    if (!this.down && !this.dragging && e.buttons === 0) {
      const ray = this.ray(), hit = this.shop.busy ? undefined : this.machine.pick(ray), reach = hit?.distance ?? 9;
      const small = this.shop.busy ? undefined : kit.pick(ray, reach), tool = kit.toolOf("souris");
      const hole = kit.enabled && !this.shop.busy ? (kit.pickHole(ray, reach, true) ?? (tool && kit.pickHole(ray, reach))) : undefined;
      kit.hover("souris", small?.tool ?? (tool ? undefined : small?.screw));
      this.shop.hover("souris", tool || small || hole ? undefined : hit?.part);
      this.canvas.style.cursor = hole || small ? "pointer" : !tool && hit && !hit.part.def.fixed ? "grab" : "default";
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

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
