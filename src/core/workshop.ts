/** Chef d'atelier : modes, étapes guidées, vues, évaluation. Les interfaces (écran, casque) s'y abonnent. */
import { Color3, type Scene } from "@babylonjs/core";
import type { Assembly, AssemblyEvent, Part, Verdict } from "./assembly.ts";
import type { Sounds } from "./audio.ts";
import type { Way } from "./drive.ts";
import type { KitEvent, Toolkit } from "./toolkit.ts";
import type { StepDef } from "./types.ts";

export type Mode = "libre" | "demontage" | "remontage" | "evaluation";

export const MODES: { id: Mode; name: string; hint: string }[] = [
  { id: "libre", name: "Exploration", hint: "Manipulez la machine librement" },
  { id: "demontage", name: "Démontage guidé", hint: "Étape par étape, dans l'ordre" },
  { id: "remontage", name: "Remontage guidé", hint: "Remontez la machine depuis l'établi" },
  { id: "evaluation", name: "Évaluation", hint: "Remontage chronométré, sans aide" },
];

export interface Notice {
  kind: "info" | "error" | "success";
  text: string;
  id: number;
}

export interface Result {
  seconds: number;
  errors: number;
}

const CYAN = new Color3(0.1, 0.75, 1), AMBER = new Color3(1, 0.6, 0.05), RED = new Color3(1, 0.1, 0.05);
const list = (names: string[]) => {
  const u = [...new Set(names)];
  const head = u.slice(0, 3);
  return head.join(", ") + (u.length > 3 ? ` et ${u.length - 3} autre${u.length > 4 ? "s" : ""}` : "");
};

export class Workshop {
  readonly machine: Assembly;
  readonly kit: Toolkit;
  private sounds: Sounds;
  private scene: Scene;
  mode: Mode = "libre";
  selected?: Part;
  running = false;
  rpm = 40;
  busy = false;
  notice?: Notice;
  result?: Result;
  errors = 0;
  private startedAt = 0;
  private listeners: (() => void)[] = [];
  private hovers = new Map<string, Part>();
  private flash = new Map<Part, number>();
  private tinted = new Set<Part>();
  private stamp = 0;
  private pending = false;

  constructor(machine: Assembly, kit: Toolkit, sounds: Sounds, scene: Scene) {
    this.machine = machine;
    this.kit = kit;
    this.sounds = sounds;
    this.scene = scene;
    machine.policy = (p, a) => this.rule(p, a);
    kit.rule = (p, w) => this.screwRule(p, w);
    kit.on((e) => this.onKit(e));
    machine.on((e) => this.onEvent(e));
    scene.onBeforeRenderObservable.add(() => this.frame(Math.min(0.05, scene.getEngine().getDeltaTime() / 1000)));
  }

  subscribe(f: () => void) {
    this.listeners.push(f);
    f();
  }
  /** Regroupe les notifications : une seule mise à jour des interfaces par image. */
  private changed() {
    if (this.pending) return;
    this.pending = true;
    this.scene.onAfterRenderObservable.addOnce(() => {
      this.pending = false;
      for (const f of this.listeners) f();
    });
  }
  private say(kind: Notice["kind"], text: string) {
    this.notice = { kind, text, id: ++this.stamp };
    this.changed();
  }

  // -------------------------------------------------------------- étapes

  get steps(): StepDef[] {
    return this.machine.module.steps;
  }
  private partsOf(s: StepDef): Part[] {
    return s.parts.map((id) => this.machine.byId.get(id)!);
  }
  get guided() {
    return this.mode === "demontage" || this.mode === "remontage";
  }

  /** Étape en cours : déduite de l'état réel de la machine, jamais mémorisée. */
  get stepIndex(): number {
    if (this.mode === "demontage") return this.steps.findIndex((s) => this.partsOf(s).some((p) => p.installed));
    if (this.mode === "remontage") {
      for (let i = this.steps.length - 1; i >= 0; i--) if (this.partsOf(this.steps[i]).some((p) => !p.installed || !this.kit.done(p))) return i;
    }
    return -1;
  }
  get step(): StepDef | undefined {
    return this.steps[this.stepIndex];
  }
  /** Rang de l'étape dans le parcours en cours, à partir de 1. */
  get stepRank(): number {
    const i = this.stepIndex;
    return i < 0 ? this.steps.length : this.mode === "remontage" ? this.steps.length - i : i + 1;
  }
  get counts(): { installed: number; total: number } {
    const all = this.machine.parts.filter((p) => !p.def.fixed);
    return { installed: all.filter((p) => p.installed).length, total: all.length };
  }
  get complete() {
    const c = this.counts;
    return c.installed === c.total && this.machine.parts.every((p) => this.kit.done(p));
  }
  get elapsed() {
    return this.result?.seconds ?? (this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0);
  }

  private rule(part: Part, action: "remove" | "install"): Verdict {
    if (this.kit.enabled) {
      const n = this.kit.count(part).in;
      if (action === "remove" && n > 0) return { ok: false, reasons: [part], message: `Encore ${n} vis à retirer, ${this.wrench(part)}.` };
      // On ne pose rien sur une pièce qui n'est pas encore serrée.
      const under = action === "install" ? this.machine.parts.find((p) => p.def.after.includes(part.def.id) && p.installed && !this.kit.done(p)) : undefined;
      if (under) return { ok: false, reasons: [under], message: `Serrez d'abord les vis : ${under.def.name}.` };
    }
    if (!this.guided) return { ok: true, reasons: [] };
    const wanted = this.mode === "demontage" ? "remove" : "install";
    const s = this.step;
    if (action !== wanted || !s || s.parts.includes(part.def.id)) return { ok: true, reasons: [] };
    return { ok: false, reasons: [], message: `Pas encore : l'étape en cours est « ${s.title} ».` };
  }

  private wrench(part: Part) {
    return `au cliquet, douille de ${part.screws[0]?.size}`;
  }

  /** A-t-on le droit de desserrer (1) ou de serrer (-1) les vis de cette pièce ? */
  private screwRule(part: Part, way: Way): Verdict {
    if (this.running) return { ok: false, reasons: [], message: "Arrêtez d'abord le moteur." };
    const over = part.def.after.map((id) => this.machine.byId.get(id)!).filter((p) => p.installed);
    if (over.length) return { ok: false, reasons: over, message: `Retirez d'abord : ${list(over.map((p) => p.def.name))}.` };
    const s = this.step;
    if (!this.guided || !s) return { ok: true, reasons: [] };
    if (!s.parts.includes(part.def.id)) return { ok: false, reasons: [], message: `Pas encore : l'étape en cours est « ${s.title} ».` };
    if (this.mode === "demontage" && way === -1) return { ok: false, reasons: [], message: "On démonte : desserrez au cliquet." };
    if (this.mode === "remontage" && way === 1) return { ok: false, reasons: [], message: "On remonte : cette vis est à serrer, pas à desserrer." };
    return { ok: true, reasons: [] };
  }

  /** Avec les vis et les outils, ou en tirant directement les pièces. */
  async setTools(on: boolean) {
    if (this.busy || on === this.kit.enabled) return;
    await this.stop();
    this.kit.setEnabled(on);
    this.machine.refresh();
    this.lastStep = -1;
    this.changed();
  }

  /** Y a-t-il des vis à portée d'outil ? */
  get screwable(): boolean {
    return this.machine.parts.some((p) => p.screws.length > 0 && p.installed && (this.screwRule(p, 1).ok || this.screwRule(p, -1).ok));
  }

  /** Pièce de l'étape dont les vis restent à desserrer ou à serrer. */
  get screwing(): Part | undefined {
    if (!this.kit.enabled || !this.step) return undefined;
    return this.partsOf(this.step).find((p) => p.installed && p.screws.length && !(this.mode === "demontage" ? this.kit.loose(p) : this.kit.done(p)));
  }

  /** Avancement du vissage de l'étape, ou de la pièce sélectionnée : « 4 vis sur 10 retirées ». */
  get screwText(): string | undefined {
    if (!this.kit.enabled) return undefined;
    const s = this.step, part = s ? this.partsOf(s).find((p) => p.screws.length) : this.selected?.screws.length ? this.selected : this.mode === "evaluation" ? this.machine.parts.find((p) => p.screws.length && p.installed) : undefined;
    if (!part) return undefined;
    const c = this.kit.count(part);
    if (this.mode === "demontage") return part.installed ? `Vis retirées : ${c.total - c.in} sur ${c.total}` : undefined;
    if (!part.installed) return undefined;
    if (this.mode === "libre" && c.tight === c.total) return `${c.total} vis serrées`;
    if (c.in < c.total) return `Vis en place : ${c.in} sur ${c.total}`;
    if (c.seated < c.total) return `Vis au contact : ${c.seated} sur ${c.total}`;
    return `Vis au couple : ${c.tight} sur ${c.total}`;
  }

  /** Ce qu'il faut faire maintenant avec les vis de l'étape, à la main ou à la souris. */
  screwHelp(mouse = false): string | undefined {
    const s = this.step, part = this.kit.enabled && s ? this.partsOf(s).find((p) => p.screws.length) : undefined;
    if (!part?.installed) return undefined;
    const c = this.kit.count(part), { size, torque } = part.screws[0];
    if (this.mode === "demontage") return !c.in ? "Toutes les vis sont retirées. Soulevez la pièce." : `Prenez le cliquet ou la visseuse, douille de ${size}. ${mouse ? "Maintenez le clic sur une vis pour la sortir." : "Posez la douille sur une vis et tournez vers la gauche."}`;
    if (c.in < c.total) return mouse ? "Cliquez sur chaque cercle bleu pour y engager une vis." : "Reprenez les vis dans le bac et engagez-les une à une dans leurs trous.";
    if (c.seated < c.total) return `Amenez chaque vis au contact, au cliquet ou à la visseuse, douille de ${size}.`;
    return `Terminez à la clé dynamométrique : ${torque} N·m, du centre vers les bords, jusqu'au déclic.`;
  }

  /** Repères lumineux : quoi faire ensuite. L'évaluation n'en donne aucun. */
  private advise() {
    const kit = this.kit, h = kit.hints;
    h.holes = h.empty = [];
    h.tools = [];
    if (!kit.enabled || this.busy || this.running || this.mode === "evaluation") return;
    const inHand = kit.tools.some((t) => t.state === "held" || t.state === "parked") || kit.screws.some((s) => s.state === "held");
    const s = this.step;
    const parts = s ? this.partsOf(s) : this.machine.parts.filter((p) => p.screws.length && (inHand || this.selected === p || (kit.tightening(p) && !kit.done(p))));
    for (const p of parts) {
      if (!p.screws.length || p.state !== "installed" || !this.screwRule(p, this.mode === "demontage" ? 1 : -1).ok) continue;
      const holes = kit.holesOf(p), c = kit.count(p), undo = this.mode === "demontage" || (this.mode === "libre" && !kit.tightening(p));
      if (undo) {
        h.holes = h.holes.concat(holes.filter((x) => x.screw));
        if (c.in) h.tools = ["cliquet8", "visseuse8"];
        continue;
      }
      h.empty = h.empty.concat(holes.filter((x) => !x.screw));
      h.holes = h.holes.concat(kit.nextToTighten(p));
      if (c.in === c.total) h.tools = c.seated < c.total ? ["cliquet8", "visseuse8"] : ["dynamo8"];
    }
    if (inHand && kit.tools.some((t) => t.state === "held")) h.tools = [];
  }

  // -------------------------------------------------------------- commandes

  async setMode(mode: Mode) {
    if (this.busy) return;
    this.busy = true;
    await this.stop();
    this.mode = mode;
    this.selected = undefined;
    this.result = undefined;
    this.errors = 0;
    this.startedAt = 0;
    this.machine.ghosts = mode !== "evaluation";
    this.machine.setView({ xray: false, cut: false });
    this.changed();
    if (mode !== "libre") {
      this.onFrame?.(mode === "demontage" ? "machine" : "workshop");
      await this.arrange(mode === "demontage");
      await this.orient();
    }
    if (mode === "evaluation") {
      this.startedAt = performance.now();
      this.say("info", "Remontez le moteur complet. Le chronomètre tourne.");
    }
    this.busy = false;
    this.sounds.step();
    this.changed();
  }

  async reset(assembled: boolean) {
    if (this.busy) return;
    this.busy = true;
    await this.stop();
    if (this.mode !== "libre") {
      this.mode = "libre";
      this.machine.ghosts = true;
      this.startedAt = 0;
      this.result = undefined;
    }
    this.changed();
    this.onFrame?.(assembled ? "machine" : "workshop");
    await this.arrange(assembled);
    if (assembled) await this.machine.flip(false);
    this.busy = false;
    this.changed();
  }

  /** Tout monter ou tout étaler, vis comprises. */
  private async arrange(assembled: boolean) {
    if (!assembled && this.kit.enabled) void this.kit.unscrewAll();
    await this.machine.resetAll(assembled);
    this.kit.settle();
    this.machine.refresh();
  }

  select(part?: Part) {
    if (this.selected === part) return;
    this.selected = part;
    this.changed();
  }

  /** Dit pourquoi une pièce montée ne vient pas, sans compter d'erreur. */
  explain(part: Part) {
    if (part.state !== "installed" || part.def.fixed) return;
    const v = this.machine.canRemove(part);
    if (v.ok) return;
    for (const r of v.reasons) this.flash.set(r, 1.4);
    this.say("info", v.message ?? `Retirez d'abord : ${list(v.reasons.map((r) => r.def.name))}.`);
  }

  toggleXray() {
    this.machine.setView({ xray: !this.machine.xray });
    this.changed();
  }
  toggleCut() {
    this.machine.setView({ cut: !this.machine.cut });
    if (this.machine.cut) this.onFrame?.("cut");
    this.changed();
  }
  async flip() {
    if (this.busy) return;
    const p = this.machine.flip();
    this.changed();
    await p;
    this.changed();
  }

  /** Demande de cadrage adressée à la caméra d'écran. */
  onFrame?: (view: "machine" | "exploded" | "cut" | "workshop") => void;
  /** Pièce à aller chercher sur l'établi pour l'étape qui commence. */
  onSeek?: (part: Part) => void;
  private exploding = 0;
  async explode(to: number, seconds = 0.9) {
    if (this.busy) return;
    await this.stop();
    const from = this.machine.explodeAmount, id = ++this.exploding;
    if (from < 0.3 && to >= 0.3) this.onFrame?.("exploded");
    else if (from >= 0.3 && to < 0.3) this.onFrame?.("machine");
    if (seconds === 0) this.machine.setExplode(to);
    else
      await this.machine.tween(seconds, (t) => {
        if (id === this.exploding) this.machine.setExplode(from + (to - from) * t * t * (3 - 2 * t));
      });
    this.changed();
  }

  async toggleRun() {
    if (this.busy) return;
    if (this.running) {
      await this.stop();
      return;
    }
    if (!this.complete) {
      this.say("error", this.kit.enabled && this.counts.installed === this.counts.total ? "Il reste des vis à serrer avant de lancer le moteur." : "Le moteur ne peut tourner que complet. Remontez toutes les pièces.");
      this.sounds.error();
      return;
    }
    if (this.machine.explodeAmount > 0) await this.explode(0);
    if (this.machine.flipped) await this.machine.flip(false);
    if (!this.machine.cut && !this.machine.xray) {
      this.machine.setView({ cut: true });
      this.onFrame?.("cut");
    }
    this.running = true;
    this.machine.gasVisible = true;
    this.changed();
  }

  setRpm(v: number) {
    this.rpm = v;
    this.changed();
  }

  /** Arrête le moteur et ramène le piston 1 au point mort haut, seule position de démontage. */
  private async stop() {
    if (!this.running) return;
    this.running = false;
    const m = this.machine, cycle = Math.PI * 4;
    const from = m.theta % cycle, to = from > 0.001 ? cycle : 0;
    await m.tween(Math.max(0.2, ((to - from) / cycle) * 0.9), (t) => m.pose(from + (to - from) * t * (2 - t)));
    m.pose(0);
    m.gasVisible = false;
    this.changed();
  }

  /** Exécute l'étape en cours à la place de l'utilisateur. */
  async demonstrate() {
    const s = this.step;
    if (!s || this.busy) return;
    this.busy = true;
    const removing = this.mode === "demontage";
    for (const p of this.partsOf(s)) {
      if (removing && p.state === "installed") await this.takeOff(p);
      else if (!removing) await this.putOn(p);
    }
    this.busy = false;
    this.changed();
  }

  /** Ce que ferait un double-clic. Une pièce qu'on est en train de remonter est à serrer ; sinon, elle est à déposer. */
  next(part: Part): "remove" | "tighten" | "install" {
    if (!part.installed) return "install";
    return this.kit.done(part) || !this.kit.tightening(part) ? "remove" : "tighten";
  }

  /** Dépose ou repose la pièce sélectionnée. Les vis d'une pièce reposée restent à serrer. */
  async act(part = this.selected) {
    if (!part || this.busy) return;
    await this.beforeTouch();
    this.sounds.grab();
    const what = this.next(part);
    if (what === "remove") await this.takeOff(part);
    else if (what === "install") await this.machine.autoInstall(part);
    else if (this.mode === "evaluation") this.say("error", "En évaluation, c'est à vous de serrer les vis.");
    else await this.kit.autoIn(part);
    this.changed();
  }

  private async takeOff(part: Part) {
    if (part.screws.length && this.kit.enabled) {
      const v = this.screwRule(part, 1);
      if (v.ok) await this.kit.autoOut(part);
      else if (!part.def.after.some((id) => this.machine.byId.get(id)!.installed)) {
        this.say("error", v.message!);
        return;
      }
    }
    await this.machine.autoRemove(part);
  }
  private async putOn(part: Part) {
    if (part.state === "free" && !(await this.machine.autoInstall(part))) return;
    if (!this.kit.done(part)) await this.kit.autoIn(part);
  }

  /** Avant toute saisie : le moteur ne se démonte pas en marche. */
  async beforeTouch() {
    if (this.running) await this.stop();
    if (this.machine.explodeAmount > 0 && (this.guided || this.kit.enabled)) await this.explode(0, 0.4);
  }

  private async orient() {
    const s = this.step;
    if (this.guided && s) await this.machine.flip(!!s.flipped);
    else if (this.mode === "evaluation") await this.machine.flip(false);
    const next = this.mode === "remontage" && s && this.step === s ? this.partsOf(s).find((p) => p.state === "free") : undefined;
    if (next) this.onSeek?.(next);
  }

  // -------------------------------------------------------------- événements

  private lastStep = -1;
  private onEvent(e: AssemblyEvent) {
    switch (e.type) {
      case "grabbed":
        this.sounds.grab();
        this.notice = undefined;
        this.select(e.part);
        break;
      case "removed":
        this.sounds.release();
        break;
      case "settled":
        this.sounds.drop();
        break;
      case "installed":
        this.sounds.snap();
        break;
      case "refused": {
        this.sounds.error();
        this.select(e.part);
        if (e.action === "install") this.errors++;
        this.flash.set(e.part, 0.5);
        for (const r of e.reasons) this.flash.set(r, 1.4);
        const names = list(e.reasons.map((r) => r.def.name));
        // En évaluation, on signale l'erreur sans donner la réponse.
        const text = this.mode === "evaluation" && e.action === "install" ? "Pas dans cet ordre. Réfléchissez à ce qui se trouve en dessous."
          : e.message ?? (e.action === "remove" ? `Retirez d'abord : ${names}.` : e.reasons.some((r) => r.installed) ? `Passage bloqué par : ${names}.` : `Remontez d'abord : ${names}.`);
        this.say("error", text);
        break;
      }
    }
    if (e.type === "installed" || e.type === "removed" || e.type === "settled") this.progress();
    this.changed();
  }

  private onKit(e: KitEvent) {
    switch (e.type) {
      case "picked":
        this.sounds.grab();
        this.notice = undefined;
        // La coupe cache la moitié des vis : outil en main, on revient à la vue normale.
        if (this.machine.cut && this.kit.tools.some((t) => t.state === "held")) this.toggleCut();
        break;
      case "dropped":
        this.sounds.clink();
        break;
      case "engaged":
      case "placed":
        this.sounds.seat();
        break;
      case "notch":
        this.sounds.notch();
        return; // trop fréquent pour redessiner les panneaux
      case "broke":
        this.sounds.crack();
        break;
      case "seated":
        this.sounds.seat();
        break;
      case "torqued":
        this.sounds.click();
        break;
      case "refused":
        this.sounds.error();
        if (e.mistake) this.errors++;
        this.say("error", e.text);
        return;
    }
    if (e.type === "out" && e.part && this.kit.loose(e.part)) this.say("success", `Dernière vis retirée. ${e.part.def.name} : la pièce est libre.`);
    if (e.type === "torqued" && e.part && this.kit.done(e.part)) {
      if (this.mode === "libre" && !this.busy) this.say("success", `${e.part.def.name} : toutes les vis sont au couple.`);
      this.progress();
    }
    this.changed();
  }

  private progress() {
    if (this.busy && this.mode === "libre") return;
    if (this.guided) {
      const i = this.stepIndex;
      if (i !== this.lastStep && this.lastStep !== -1) {
        if (i === -1) {
          this.sounds.done();
          this.say("success", this.mode === "demontage" ? "Démontage terminé. Toutes les pièces sont sur les établis." : "Remontage terminé. Le moteur est prêt à tourner.");
        } else this.sounds.step();
        void this.orient();
      }
      this.lastStep = i;
    } else if (this.mode === "evaluation" && this.complete && !this.result) {
      this.result = { seconds: (performance.now() - this.startedAt) / 1000, errors: this.errors };
      this.sounds.done();
      this.say("success", "Moteur remonté. Consultez votre résultat.");
    }
  }

  // -------------------------------------------------------------- surbrillance

  hover(pointer: string, part?: Part) {
    const old = this.hovers.get(pointer);
    if (old === part) return;
    if (part) this.hovers.set(pointer, part);
    else this.hovers.delete(pointer);
  }

  private frame(dt: number) {
    const m = this.machine;
    if (this.running) m.pose(m.theta + (this.rpm / 60) * Math.PI * 2 * dt);
    if (this.guided) this.lastStep = this.lastStep === -1 ? this.stepIndex : this.lastStep;
    else this.lastStep = -1;

    this.advise();
    const want = new Map<Part, [Color3, number]>();
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    const s = this.guided && !this.busy ? this.step : undefined;
    let next: Part | undefined;
    if (s) {
      for (const p of this.partsOf(s)) {
        const todo = this.mode === "demontage" ? p.state === "installed" && this.kit.loose(p) : p.state === "free";
        if (!todo) continue;
        next ??= p;
        want.set(p, [AMBER, 0.12 + 0.3 * pulse]);
      }
    }
    for (const p of this.hovers.values()) if (!p.def.fixed) want.set(p, [CYAN, 0.28]);
    for (const [p, t] of this.flash) {
      if (t <= 0) this.flash.delete(p);
      else {
        this.flash.set(p, t - dt);
        want.set(p, [RED, 0.25 + 0.35 * Math.abs(Math.sin(t * 9))]);
      }
    }
    for (const p of this.tinted) if (!want.has(p)) {
      m.tint(p, null);
      this.tinted.delete(p);
    }
    for (const [p, [c, a]] of want) {
      m.tint(p, c, a);
      this.tinted.add(p);
    }
    // En exploration, la flèche apparaît dès le survol : c'est dans ce sens qu'il faut tirer.
    const ready = (p?: Part) => (p && !p.def.fixed && p.state === "installed" && m.canRemove(p).ok ? p : undefined);
    m.pointOut(this.mode === "demontage" ? next : this.mode === "libre" ? (ready(this.hovers.get("souris")) ?? ready(this.selected)) : undefined);
  }
}
