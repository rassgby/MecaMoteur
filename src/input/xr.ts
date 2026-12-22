/**
 * Casque : manettes Touch et mains nues.
 *
 * La gâchette, la poignée et le pincement font la même chose : saisir. Une pièce s'attrape
 * au contact ou à distance avec le rayon. Tout est lu directement dans la session WebXR,
 * sans télécharger de modèle de manette : l'atelier fonctionne sans accès à Internet.
 */
import {
  type AbstractMesh, Color3, DynamicTexture, Mesh, MeshBuilder, Quaternion, Ray, type Scene, StandardMaterial, TransformNode, Vector3, WebXRDefaultExperience,
  WebXRFeatureName, type WebXRHandTracking, type WebXRInputSource, type WebXRMotionControllerTeleportation, WebXRState,
} from "@babylonjs/core";
import type { Assembly, Grabber, Hit, Part, Ray3 } from "../core/assembly.ts";
import { box, cyl, GeoSet, lathe } from "../core/geo.ts";
import type { Materials } from "../core/materials.ts";
import { meshesOf } from "../core/mesh.ts";
import type { Room } from "../core/room.ts";
import type { KitHit } from "../core/toolkit.ts";
import { gloveShape } from "../core/tools.ts";
import type { Workshop } from "../core/workshop.ts";
import type { XrPanels } from "../ui/panels.ts";

const REACH = 0.045; // rayon de saisie au contact, en mètres
const FAR = 5;
const START = new Vector3(0, 0, -0.62);

/** Chaînes d'articulations WebXR reliées entre elles pour dessiner un gant. */
const FINGERS = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"];
const CHAINS = [
  ["wrist", "thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"],
  ...FINGERS.map((f) => ["wrist", `${f}-metacarpal`, `${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`]),
  FINGERS.map((f) => `${f}-phalanx-proximal`),
  ["thumb-metacarpal", "index-finger-phalanx-proximal"],
];
const BONES = CHAINS.flatMap((c) => c.slice(1).map((b, i): [string, string] => [c[i], b]));

class XrHand {
  readonly source: WebXRInputSource;
  readonly grabber: Grabber;
  private input: XrInput;
  private laser: Mesh;
  private dot: Mesh;
  private label: { mesh: Mesh; tex: DynamicTexture; text: string; color: string };
  private body?: TransformNode;
  /** Main gantée, fermée sur le manche d'un outil. */
  private fist?: TransformNode;
  private bones: AbstractMesh[] = [];
  private near = false;
  private uiDown = false;
  private pressed = new Set<string>();
  private buttons: boolean[] = [];
  private noticeUntil = 0;
  hover?: Hit;

  constructor(input: XrInput, source: WebXRInputSource) {
    this.input = input;
    this.source = source;
    const { scene } = input, id = source.uniqueId;
    this.laser = MeshBuilder.CreateCylinder(`rayon.${id}`, { diameterTop: 0.0014, diameterBottom: 0.004, height: 1, tessellation: 8 }, scene);
    this.laser.rotation.x = Math.PI / 2;
    this.laser.bakeCurrentTransformIntoVertices();
    this.laser.position.setAll(0);
    this.laser.material = input.laserMat;
    this.dot = MeshBuilder.CreateSphere(`point.${id}`, { diameter: 0.012, segments: 10 }, scene);
    this.dot.material = input.dotMat;
    for (const m of [this.laser, this.dot]) {
      m.isPickable = false;
      m.setEnabled(false);
      m.rotationQuaternion = Quaternion.Identity();
    }
    const tex = new DynamicTexture(`etiquette.${id}`, { width: 768, height: 128 }, scene, true);
    const mesh = MeshBuilder.CreatePlane(`etiquette.${id}`, { width: 0.3, height: 0.05 }, scene);
    const mat = new StandardMaterial(`etiquette.${id}`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.Black(); // la couleur vient de la texture
    mat.opacityTexture = tex;
    mat.emissiveTexture = tex;
    mesh.material = mat;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;
    mesh.setEnabled(false);
    tex.hasAlpha = true;
    this.label = { mesh, tex, text: "", color: "" };
    if (!source.inputSource.hand) {
      this.body = input.controllerBody(source);
      this.fist = input.fist(source);
    }

    this.grabber = {
      id,
      matrix: () => (this.near ? this.anchor : this.source.pointer).computeWorldMatrix(true),
      tip: () => this.tip(),
      pulse: (strength, ms) => {
        const pad = this.source.inputSource.gamepad as unknown as { hapticActuators?: { pulse?(s: number, ms: number): Promise<boolean> }[] } | undefined;
        void pad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch(() => {});
      },
    };
  }

  private get anchor(): TransformNode {
    return this.source.grip ?? this.source.pointer;
  }

  private ray(): Ray3 {
    const w = this.source.pointer.computeWorldMatrix(true);
    return { o: w.getTranslation(), d: Vector3.TransformNormal(Vector3.Forward(), w).normalize() };
  }

  /** Point de contact : le bout de l'index si la main est suivie, sinon l'avant de la manette. */
  private tip(): Vector3 {
    const joint = this.input.fingertip(this.source);
    if (joint) return joint;
    const r = this.ray();
    return r.o.add(r.d.scale(0.02));
  }

  get held(): Part | undefined {
    return this.input.machine.holding(this.grabber.id);
  }

  /** Affiche au-dessus de la main la raison d'un refus. */
  warn() {
    this.noticeUntil = performance.now() + 2600;
  }

  press(kind: string) {
    this.pressed.add(kind);
    const { kit } = this.input.shop;
    if (this.held || kit.holding(this.grabber.id) || this.uiDown) return;
    const ui = this.input.pickPanel(this.ray());
    if (ui && kind === "select") {
      this.uiDown = true;
      this.input.scene.simulatePointerDown(ui, { pointerId: this.pointerId, pointerType: "xr" } as PointerEventInit);
      this.grabber.pulse?.(0.25, 20);
      return;
    }
    if (this.input.shop.busy) return;
    if (this.input.shop.running) {
      void this.input.shop.beforeTouch();
      return;
    }
    const hit = this.find();
    if (!hit) return;
    if (hit.kit) {
      // Un outil ou une vis vient toujours dans la main, même pris de loin.
      this.near = true;
      if (this.input.machine.explodeAmount > 0) void this.input.shop.beforeTouch();
      if (hit.kit.tool) kit.grabTool(hit.kit.tool, this.grabber);
      else if (hit.kit.screw) kit.grabScrew(hit.kit.screw, this.grabber);
      return;
    }
    this.near = hit.near;
    if (!this.input.machine.grab(hit.hit!.part, this.grabber, hit.hit!.point)) {
      this.input.shop.select(hit.hit!.part);
      this.grabber.pulse?.(0.5, 120);
      this.warn();
    }
  }

  lift(kind: string) {
    this.pressed.delete(kind);
    if (this.uiDown && kind === "select") {
      this.uiDown = false;
      const ui = this.input.pickPanel(this.ray());
      if (ui) this.input.scene.simulatePointerUp(ui, { pointerId: this.pointerId, pointerType: "xr" } as PointerEventInit);
      return;
    }
    if (this.pressed.size === 0) this.drop();
  }

  private drop() {
    if (this.held) this.input.machine.release(this.grabber.id);
    this.input.shop.kit.release(this.grabber.id);
  }

  private get pointerId() {
    return this.source.inputSource.handedness === "left" ? 201 : 202;
  }

  /** Ce que la main peut prendre : une pièce, ou un outil ou une vis. Le contact passe avant le rayon. */
  private find(): { hit?: Hit; kit?: KitHit; near: boolean } | undefined {
    const m = this.input.machine, { kit } = this.input.shop, busy = (p: Part) => p.state === "moving" || p.state === "held" || p.state === "sliding";
    const touch = m.touch(this.tip(), REACH, busy);
    const small = kit.touch(this.tip(), REACH);
    if (small && small.distance < (touch?.distance ?? REACH) + 0.012) return { kit: small, near: true };
    if (touch) return { hit: touch, near: true };
    const hit = m.pick(this.ray(), FAR, busy), far = kit.pick(this.ray(), hit?.distance ?? FAR, 0.012);
    if (far) return { kit: far, near: false };
    return hit && { hit, near: false };
  }

  update(dt: number) {
    const { shop, scene } = this.input;
    const { kit } = shop, id = this.grabber.id;
    const part = this.held, tool = kit.toolOf(id), held = !!part || kit.holding(id), ray = this.ray();
    this.readPad(dt, !!part);
    if (this.source.inputSource.hand) this.drawGlove();
    this.closeFist();
    const ui = held ? undefined : this.input.pickPanel(ray);
    if (ui) scene.simulatePointerMove(ui, { pointerId: this.pointerId, pointerType: "xr" } as PointerEventInit);
    const found = held || ui || shop.busy ? undefined : this.find();
    this.hover = found?.hit;
    shop.hover(id, found?.hit?.part);
    kit.hover(id, found?.kit?.tool ?? found?.kit?.screw);

    const target = found?.hit ?? found?.kit;
    const length = ui ? ui.distance : target && !found!.near ? target.distance : 0;
    const visible = !held && !found?.near;
    this.laser.setEnabled(visible);
    this.dot.setEnabled(visible && length > 0);
    if (visible) {
      const l = length || 1.2;
      this.laser.position = ray.o.add(ray.d.scale(l / 2));
      this.laser.scaling.z = l;
      Quaternion.FromUnitVectorsToRef(Vector3.Forward(), ray.d, this.laser.rotationQuaternion!);
      this.dot.position = ray.o.add(ray.d.scale(l));
      this.dot.scaling.setAll(Math.max(0.6, l * 0.8));
    }

    // Étiquette : nom de la pièce visée ou tenue, ou raison d'un refus.
    const named = part ?? found?.hit?.part;
    const name = kit.status(id) ?? named?.def.name ?? found?.kit?.tool?.def.name ?? (found?.kit ? "Vis à reprendre" : undefined);
    const refused = performance.now() < this.noticeUntil && shop.notice?.kind === "error";
    if (refused) this.write(shop.notice!.text, "#FF9A86");
    else if (name) this.write(name, tool?.job ? "#FFD166" : "#FFFFFF");
    const show = refused || !!name;
    this.label.mesh.setEnabled(show);
    if (show) {
      // Outil en main : l'étiquette reste au-dessus de la tête, là où l'on regarde.
      const at = tool ? kit.headOf(tool) : refused || held || found?.near ? this.tip() : target!.point;
      const cam = scene.activeCamera!.globalPosition, dist = Vector3.Distance(cam, at);
      this.label.mesh.position = at.add(new Vector3(0, 0.05 + 0.035 * dist, 0));
      this.label.mesh.scaling.setAll(Math.max(0.6, dist));
    }
  }

  /** Tient l'outil : le gant remplace la manette, posé sur le manche plutôt que sur la main réelle. */
  private closeFist() {
    if (!this.fist || !this.body) return;
    const g = this.input.shop.kit.gripOf(this.grabber.id);
    this.fist.setEnabled(!!g);
    this.body.setEnabled(!g);
    if (!g) return;
    const up = Vector3.TransformNormal(Vector3.Up(), this.anchor.computeWorldMatrix(true));
    const y = up.subtract(g.fwd.scale(Vector3.Dot(up, g.fwd)));
    this.fist.position = g.pos;
    if (y.length() > 0.1) Quaternion.FromLookDirectionRHToRef(g.fwd, y.normalize(), this.fist.rotationQuaternion!);
  }

  private write(text: string, color: string) {
    const l = this.label;
    if (l.text === text && l.color === color) return;
    l.text = text;
    l.color = color;
    const c = l.tex.getContext() as unknown as CanvasRenderingContext2D;
    const font = (s: number) => (c.font = `600 ${s}px 'Avenir Next', Roboto, sans-serif`);
    c.clearRect(0, 0, 768, 128);
    let size = 52;
    font(size);
    while (size > 22 && c.measureText(text).width > 700) font(--size);
    const w = Math.min(760, c.measureText(text).width + 56);
    c.fillStyle = "rgba(20,27,32,0.94)";
    c.beginPath();
    c.roundRect(384 - w / 2, 18, w, 92, 22);
    c.fill();
    c.fillStyle = color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 384, 66);
    l.tex.update();
  }

  /** Gant : un segment entre chaque paire d'articulations suivies par le casque. */
  private drawGlove() {
    const hand = this.input.handOf(this.source);
    if (!hand) return;
    if (!this.bones.length)
      this.bones = BONES.map(([a, b]) => {
        const m = this.input.boneMesh.createInstance(`${a}>${b}`);
        m.isPickable = false;
        m.rotationQuaternion = Quaternion.Identity();
        return m;
      });
    BONES.forEach(([a, b], i) => {
      const ja = hand.getJointMesh(a as never), jb = hand.getJointMesh(b as never), bone = this.bones[i];
      const dir = jb.position.subtract(ja.position), l = dir.length();
      bone.setEnabled(l > 0.001);
      if (l <= 0.001) return;
      const thick = Math.min(ja.scaling.x, jb.scaling.x);
      bone.position = Vector3.Center(ja.position, jb.position);
      bone.scaling.set(thick, l, thick);
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir.scale(1 / l), bone.rotationQuaternion!);
    });
  }

  /** Joystick et boutons, lus à la disposition standard « xr-standard ». */
  private readPad(dt: number, holding: boolean) {
    const pad = this.source.inputSource.gamepad;
    if (!pad || this.source.inputSource.hand) return;
    const dead = (v = 0) => (Math.abs(v) < 0.18 ? 0 : v);
    if (holding) this.input.machine.adjust(this.grabber.id, -dead(pad.axes[3]) * dt * 0.9, dead(pad.axes[2]) * dt * 2.6);
    [4, 5].forEach((b, i) => {
      const on = !!pad.buttons[b]?.pressed;
      if (on && !this.buttons[i]) {
        // Outil en main, A ou X inverse le cliquet.
        if (i === 0) this.input.shop.kit.flipWay(this.grabber.id) || void this.input.shop.flip();
        else this.input.shop.toggleXray();
      }
      this.buttons[i] = on;
    });
  }

  dispose() {
    this.drop();
    this.input.shop.hover(this.grabber.id);
    this.input.shop.kit.hover(this.grabber.id);
    for (const m of [this.laser, this.dot, this.label.mesh, this.body, this.fist, ...this.bones]) m?.dispose();
    this.label.tex.dispose();
  }
}

export class XrInput {
  readonly scene: Scene;
  readonly shop: Workshop;
  readonly machine: Assembly;
  readonly laserMat: StandardMaterial;
  readonly dotMat: StandardMaterial;
  readonly hands = new Map<string, XrHand>();
  private xr!: WebXRDefaultExperience;
  private mats: Materials;
  private panels: XrPanels;
  private room: Room;
  private handTracking?: WebXRHandTracking;
  boneMesh!: Mesh;
  active = false;
  /** Cadence mesurée : si le casque peine, on espace davantage le calcul des ombres. */
  private pace = { frames: 0, time: 0 };
  onChange?: (active: boolean) => void;

  constructor(scene: Scene, shop: Workshop, mats: Materials, panels: XrPanels, room: Room) {
    this.scene = scene;
    this.shop = shop;
    this.machine = shop.machine;
    this.mats = mats;
    this.panels = panels;
    this.room = room;
    const flat = (name: string, c: Color3, alpha: number) => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.emissiveColor = c;
      m.alpha = alpha;
      return m;
    };
    shop.kit.on((e) => e.type === "refused" && e.by && this.hands.get(e.by)?.warn());
    this.laserMat = flat("rayon", new Color3(0.6, 0.9, 1), 0.55);
    this.dotMat = flat("point", new Color3(1, 1, 1), 0.95);
  }

  static supported(): Promise<boolean> {
    return navigator.xr?.isSessionSupported("immersive-vr").catch(() => false) ?? Promise.resolve(false);
  }

  async prepare() {
    const joint = MeshBuilder.CreateSphere("phalange", { diameter: 1, segments: 8 }, this.scene);
    joint.material = this.mats.get("plastique");
    joint.isPickable = false;
    this.boneMesh = MeshBuilder.CreateCylinder("os", { diameter: 1, height: 1, tessellation: 14 }, this.scene);
    this.boneMesh.material = joint.material;
    this.boneMesh.isPickable = false;
    this.boneMesh.isVisible = false;
    this.xr = await WebXRDefaultExperience.CreateAsync(this.scene, {
      disableDefaultUI: true,
      disablePointerSelection: true,
      disableNearInteraction: true,
      inputOptions: { doNotLoadControllerMeshes: true, disableOnlineControllerRepository: true },
      handSupportOptions: { jointMeshes: { sourceMesh: joint, scaleFactor: 2 }, handMeshes: { disableDefaultMeshes: true } },
      optionalFeatures: true,
    });
    const { baseExperience: base, input } = this.xr;
    // Babylon n'active pas le déplacement quand on se passe de son pointeur : on le demande nous-mêmes.
    const teleportation = base.featuresManager.enableFeature(WebXRFeatureName.TELEPORTATION, "stable", {
      xrInput: input,
      floorMeshes: [this.room.floor],
      defaultTargetMeshOptions: { teleportationFillColor: "#1B252B", teleportationBorderColor: "#F0B429", torusArrowMaterial: this.dotMat, disableAnimation: true },
    }) as WebXRMotionControllerTeleportation;
    teleportation.rotationAngle = Math.PI / 6;
    this.handTracking = base.featuresManager.getEnabledFeature(WebXRFeatureName.HAND_TRACKING) as WebXRHandTracking | undefined;

    base.onInitialXRPoseSetObservable.add((cam) => {
      cam.position.x = START.x;
      cam.position.z = START.z;
      cam.rotationQuaternion = Quaternion.Identity();
      cam.minZ = 0.03;
      cam.maxZ = 30;
    });
    base.onStateChangedObservable.add((state) => {
      if (state === WebXRState.IN_XR) this.begin();
      if (state === WebXRState.NOT_IN_XR) this.end();
    });
    input.onControllerAddedObservable.add((source) => {
      const hand = new XrHand(this, source);
      this.hands.set(source.uniqueId, hand);
      source.onDisposeObservable.addOnce(() => {
        hand.dispose();
        this.hands.delete(source.uniqueId);
      });
    });
    this.scene.onBeforeRenderObservable.add(() => {
      if (!this.active) return;
      const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() / 1000);
      this.keepPace();
      let holding = false;
      for (const h of this.hands.values()) {
        h.update(dt);
        // À la manette, on peut marcher un outil à la main. Mains nues, le pincement sert déjà à le tenir.
        holding ||= !!h.held || (!!h.source.inputSource.hand && this.shop.kit.holding(h.source.uniqueId));
      }
      // Pièce en main, le joystick sert à la manipuler et non à se déplacer.
      teleportation.teleportationEnabled = teleportation.rotationEnabled = teleportation.backwardsMovementEnabled = !holding;
    });
  }

  async enter() {
    const session = await this.xr.baseExperience.enterXRAsync("immersive-vr", "local-floor", undefined, { optionalFeatures: ["hand-tracking"] });
    const rates = session.supportedFrameRates;
    if (rates && Array.from(rates).includes(72)) await session.updateTargetFrameRate(72).catch(() => {});
    try {
      session.fixedFoveation = 0.6;
    } catch {
      // Réglage absent de certains navigateurs : sans conséquence.
    }
  }

  private keepPace() {
    const p = this.pace;
    p.frames++;
    p.time += this.scene.getEngine().getDeltaTime();
    if (p.frames < 144) return;
    const fps = (p.frames * 1000) / p.time;
    if (fps < 64) this.room.shadowStride = Math.min(24, this.room.shadowStride * 2);
    this.pace = { frames: 0, time: 0 };
  }

  private begin() {
    this.active = true;
    this.shop.hover("souris");
    this.room.shadowStride = 3;
    this.panels.setVisible(true);
    const { session } = this.xr.baseExperience.sessionManager;
    const route = (event: "selectstart" | "selectend" | "squeezestart" | "squeezeend", f: (h: XrHand) => void) =>
      session.addEventListener(event, (e) => {
        for (const h of this.hands.values()) if (h.source.inputSource === (e as XRInputSourceEvent).inputSource) f(h);
      });
    route("selectstart", (h) => h.press("select"));
    route("selectend", (h) => h.lift("select"));
    route("squeezestart", (h) => h.press("squeeze"));
    route("squeezeend", (h) => h.lift("squeeze"));
    this.onChange?.(true);
  }

  private end() {
    this.active = false;
    this.room.shadowStride = 1;
    this.panels.setVisible(false);
    this.onChange?.(false);
  }

  pickPanel(r: Ray3) {
    const hit = this.scene.pickWithRay(new Ray(r.o, r.d, 6), (m) => this.panels.meshes.includes(m as Mesh));
    if (!hit?.hit) return undefined;
    // Une pièce ou un outil devant le panneau garde la priorité.
    return this.machine.pick(r, hit.distance) || this.shop.kit.pick(r, hit.distance) ? undefined : hit;
  }

  handOf(source: WebXRInputSource) {
    return source.inputSource.hand ? this.handTracking?.getHandByControllerId(source.uniqueId) : undefined;
  }

  fingertip(source: WebXRInputSource): Vector3 | undefined {
    const hand = this.handOf(source);
    if (!hand) return undefined;
    const p = (j: string) => hand.getJointMesh(j as never).getAbsolutePosition();
    return Vector3.Center(p("index-finger-tip"), p("thumb-tip"));
  }

  fist(source: WebXRInputSource): TransformNode {
    const root = new TransformNode(`gant.${source.uniqueId}`, this.scene);
    root.rotationQuaternion = Quaternion.Identity();
    meshesOf("gant", gloveShape(source.inputSource.handedness === "left"), root, this.mats, this.scene);
    root.setEnabled(false);
    return root;
  }

  /** Manette stylisée, posée sur la prise en main fournie par le casque. */
  controllerBody(source: WebXRInputSource): TransformNode {
    const root = new TransformNode(`manette.${source.uniqueId}`, this.scene);
    root.parent = source.grip ?? source.pointer;
    const g = new GeoSet();
    // Le manche suit l'axe Z de la prise ; la tête est vers l'avant.
    g.add("plastique", lathe([[0, -62], [12, -62], [16, -52], [17, 0], [16, 36], [0, 36]], 24).swapYZ());
    g.add("plastique", cyl(23, [0, 2, 48], [0, 14, 52], { seg: 32, bevel: 3 }), box(30, 24, 30, [0, 0, 40], 6));
    g.add("usine", cyl(7, [0, 13, 52], [0, 22, 54], { seg: 20, bevel: 2 }));
    g.add("orange", cyl(4, [source.inputSource.handedness === "left" ? 13 : -13, 13, 46], [source.inputSource.handedness === "left" ? 13 : -13, 16.5, 47], { seg: 16, bevel: 1 }));
    meshesOf("manette", g, root, this.mats, this.scene);
    return root;
  }
}
