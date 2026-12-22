/** Les deux panneaux flottants du casque : la fiche (à gauche) et les commandes (à droite). */
import { type Mesh, MeshBuilder, type Scene, Vector3 } from "@babylonjs/core";
import { AdvancedDynamicTexture, Button, Control, Grid, Rectangle, StackPanel, TextBlock } from "@babylonjs/gui";
import { MODES, type Workshop } from "../core/workshop.ts";
import { formatTime } from "./format.ts";

const W = 1180, H = 860, WIDTH = 1.3;
const INK = "#EEF3F5", SOFT = "#A9B8C1", AMBER = "#F0B429", PANEL = "#1B252B", LINE = "#4A5C68", FONT = "Avenir Next, Segoe UI, Roboto, sans-serif";

const text = (value: string, size: number, color = INK, weight = "400"): TextBlock => {
  const t = new TextBlock();
  t.text = value;
  t.fontSize = size;
  t.color = color;
  t.fontWeight = weight;
  t.fontFamily = FONT;
  t.textWrapping = true;
  t.resizeToFit = true;
  t.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  t.lineSpacing = "5px";
  return t;
};

const button = (label: string, action: () => void, height = 82): Button => {
  const b = Button.CreateSimpleButton(label, label);
  b.height = `${height}px`;
  b.cornerRadius = 14;
  b.thickness = 2;
  b.color = INK;
  b.fontSize = 30;
  b.fontFamily = FONT;
  b.fontWeight = "500";
  b.textBlock!.textWrapping = true;
  b.onPointerUpObservable.add(action);
  return b;
};
const paint = (b: Button, on: boolean) => {
  b.background = on ? AMBER : "#31414C";
  b.textBlock!.color = on ? "#14191D" : INK;
  b.color = on ? AMBER : LINE;
};

export class XrPanels {
  readonly meshes: Mesh[];
  private shop: Workshop;

  constructor(scene: Scene, shop: Workshop) {
    this.shop = shop;
    const make = (name: string, x: number) => {
      const m = MeshBuilder.CreatePlane(name, { width: WIDTH, height: (WIDTH * H) / W }, scene);
      m.position.set(x, 1.55, 1.3);
      // Un plan Babylon se regarde le long de +Z : on l'oriente depuis le poste de travail vers lui.
      const d = m.position.subtract(new Vector3(0, 1.6, -0.6));
      m.rotation.y = Math.atan2(d.x, d.z);
      const tex = AdvancedDynamicTexture.CreateForMesh(m, W, H, true);
      tex.useInvalidateRectOptimization = false;
      const root = new Rectangle(name);
      root.background = PANEL;
      root.color = LINE;
      root.thickness = 3;
      root.cornerRadius = 28;
      tex.addControl(root);
      m.setEnabled(false);
      return { m, root };
    };
    const left = make("panneau-fiche", -1.14), right = make("panneau-commandes", 1.14);
    this.meshes = [left.m, right.m];
    this.buildSheet(left.root);
    this.buildControls(right.root);
  }

  setVisible(on: boolean) {
    for (const m of this.meshes) m.setEnabled(on);
  }

  private stack(root: Rectangle): StackPanel {
    const s = new StackPanel();
    s.width = `${W - 96}px`;
    s.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    s.top = "40px";
    s.spacing = 16;
    root.addControl(s);
    return s;
  }

  private buildSheet(root: Rectangle) {
    const s = this.stack(root);
    const kicker = text("", 28, AMBER, "600"), title = text("", 52, INK, "600"), body = text("", 34);
    const data = text("", 30, SOFT), tip = text("", 30, INK), notice = text("", 32, "#FF8A75", "600");
    for (const t of [kicker, title, body, data, tip]) s.addControl(t);
    notice.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    notice.width = `${W - 96}px`;
    notice.top = "-30px";
    root.addControl(notice);
    const demo = button("Faire cette étape à ma place", () => void this.shop.demonstrate());
    demo.width = "560px";
    demo.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    paint(demo, false);
    s.addControl(demo);

    this.shop.subscribe(() => {
      const w = this.shop, step = w.step, p = w.selected;
      notice.text = w.notice && w.notice.kind !== "info" ? w.notice.text : "";
      notice.color = w.notice?.kind === "success" ? "#7FE0A3" : "#FF8A75";
      demo.isVisible = !!step && !w.busy;
      if (w.result) {
        kicker.text = "Évaluation terminée";
        title.text = formatTime(w.result.seconds);
        body.text = w.result.errors ? `${w.result.errors} erreur${w.result.errors > 1 ? "s" : ""} de montage.` : "Aucune erreur de montage.";
        data.text = tip.text = "";
      } else if (step) {
        const removing = w.mode === "demontage";
        kicker.text = `Étape ${w.stepRank} sur ${w.steps.length}`;
        title.text = step.title;
        body.text = w.screwHelp() ?? (removing ? step.remove : step.install);
        data.text = `${w.screwText ? `${w.screwText}\n` : ""}Outil : ${step.tool}${step.torque ? `\nCouple indicatif : ${step.torque}` : ""}`;
        tip.text = p?.def.sheet.tip ? `${p.def.name} : ${p.def.sheet.tip}` : "";
      } else if (p) {
        kicker.text = p.installed ? "Pièce montée" : "Pièce déposée";
        title.text = p.def.name;
        body.text = p.def.sheet.role;
        data.text = [...(w.screwText ? [w.screwText] : []), `Matière : ${p.def.sheet.material}`, ...p.def.sheet.data.map(([a, b]) => `${a} : ${b}`)].join("\n");
        tip.text = p.def.sheet.tip ?? "";
      } else {
        const m = w.machine.module;
        kicker.text = m.department;
        title.text = m.name;
        body.text = "Visez une pièce et serrez la gâchette, ou attrapez-la directement. Tirez dans le sens de la flèche pour la sortir.";
        data.text = "Joystick : se déplacer et tourner\nPièce en main : joystick pour l'approcher ou la tourner\nBouton A ou X : retourner la machine\nBouton B ou Y : transparence";
        tip.text = `Mains nues : pincez pour saisir.${w.kit.enabled ? "\nOutils : prenez-les sur la desserte, à droite. Posez la douille sur une vis, puis tournez. A ou X inverse le cliquet." : ""}`;
      }
    });
  }

  private buildControls(root: Rectangle) {
    const s = this.stack(root);
    const status = text("", 32, SOFT);
    const shop = this.shop, m = shop.machine;
    const grid = (cells: Button[], cols: number, height = 82) => {
      const g = new Grid();
      const rows = Math.ceil(cells.length / cols);
      for (let i = 0; i < cols; i++) g.addColumnDefinition(1 / cols);
      for (let i = 0; i < rows; i++) g.addRowDefinition(1 / rows);
      g.height = `${rows * (height + 14)}px`;
      cells.forEach((c, i) => {
        c.width = "97%";
        g.addControl(c, Math.floor(i / cols), i % cols);
      });
      s.addControl(g);
    };
    s.addControl(text("Mode", 30, AMBER, "600"));
    const modes = MODES.map((mode) => button(mode.name, () => void shop.setMode(mode.id)));
    grid(modes, 2);
    s.addControl(status);
    s.addControl(text("Voir l'intérieur", 30, AMBER, "600"));
    const xray = button("Transparence", () => shop.toggleXray()), cut = button("Coupe", () => shop.toggleCut());
    const explode = button("Vue éclatée", () => void shop.explode(m.explodeAmount > 0.5 ? 0 : 1)), run = button("Faire tourner", () => void shop.toggleRun());
    grid([xray, cut, explode, run], 2);
    s.addControl(text("Machine", 30, AMBER, "600"));
    const flip = button("Retourner", () => void shop.flip()), down = button("Tout démonter", () => void shop.reset(false)), up = button("Tout remonter", () => void shop.reset(true));
    const screws = button("Vis et outils", () => void shop.setTools(!shop.kit.enabled));
    grid([screws, flip, down, up], 4);

    const refresh = () => {
      modes.forEach((b, i) => paint(b, shop.mode === MODES[i].id));
      paint(xray, m.xray);
      paint(cut, m.cut);
      paint(explode, m.explodeAmount > 0.5);
      paint(run, shop.running);
      run.textBlock!.text = shop.running ? "Arrêter" : "Faire tourner";
      paint(flip, m.flipped);
      paint(screws, shop.kit.enabled);
      paint(down, false);
      paint(up, false);
      const c = shop.counts;
      status.text = `${c.installed} pièces montées sur ${c.total}` + (shop.mode === "evaluation" ? `     Temps ${formatTime(shop.elapsed)}     Erreurs ${shop.errors}` : "");
    };
    shop.subscribe(refresh);
    setInterval(() => this.meshes[1].isEnabled() && shop.mode === "evaluation" && refresh(), 1000);
  }
}
