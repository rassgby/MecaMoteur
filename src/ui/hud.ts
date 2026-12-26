/** Interface à l'écran (hors casque) : accueil, modes, fiche de la pièce, commandes. */
import type { Part } from "../core/assembly.ts";
import type { Tool } from "../core/toolkit.ts";
import type { MachineModule } from "../core/types.ts";
import { MODES, type Workshop } from "../core/workshop.ts";
import { formatTime } from "./format.ts";

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

const put = (el: HTMLElement, ...children: Child[]) => el.replaceChildren(...children.filter((c): c is Node | string => !!c));

export function buildWelcome(root: HTMLElement, modules: MachineModule[], open: (m: MachineModule) => Promise<void>) {
  const cards = modules.map((m) => {
    const b = h("button", { class: "module", type: "button" }, h("span", { class: "module-dept" }, m.department), h("strong", {}, m.name), h("span", { class: "module-text" }, m.summary), h("span", { class: "module-go" }, "Ouvrir l'atelier"));
    b.addEventListener("click", async () => {
      for (const c of cards) c.disabled = true;
      b.querySelector(".module-go")!.textContent = "Préparation de l'atelier…";
      try {
        await open(m);
        screen.classList.add("leaving");
        setTimeout(() => screen.remove(), 500);
      } catch (e) {
        console.error(e);
        for (const c of cards) c.disabled = false;
        b.querySelector(".module-go")!.textContent = "Échec du chargement. Réessayer";
      }
    });
    return b;
  });
  const screen = h("main", { class: "welcome" },
    h("div", { class: "welcome-inner" },
      h("h1", {}, "Atelier virtuel"),
      h("p", { class: "lead" }, "Prenez une machine en main, démontez-la pièce par pièce, puis remontez-la. À l'écran ou dans un casque."),
      h("div", { class: "modules" }, ...cards)));
  root.append(screen);
}

/** Commandes de vue offertes par l'entrée souris et clavier. */
export interface View {
  zoom(steps: number): void;
  hold(code: string, on: boolean): void;
}

export class Hud {
  private shop: Workshop;
  readonly root: HTMLElement;
  private vr: HTMLButtonElement;

  constructor(parent: HTMLElement, shop: Workshop, enterVr: () => void, take: (tool?: Tool) => void, view: View) {
    this.shop = shop;
    const m = shop.machine, { kit } = shop;
    const modes = MODES.map((mode) => h("button", { type: "button", class: "mode", onclick: () => void shop.setMode(mode.id) }, h("strong", {}, mode.name), h("span", {}, mode.hint)));
    const count = h("span", { class: "count" });
    const items = m.parts.filter((p) => !p.def.fixed).map((p) => ({ p, el: h("button", { type: "button", class: "item", onclick: () => shop.select(p) }, h("i"), this.label(p)) }));
    const partsList = h("details", { class: "parts" }, h("summary", {}, "Pièces", count), h("div", { class: "items" }, ...items.map((i) => i.el)));

    const sheet = h("aside", { class: "panel sheet", "aria-live": "polite" });
    const step = h("section", { class: "panel step", "aria-live": "polite" });
    const toast = h("div", { class: "toast", role: "status" });

    const tool = (label: string, run: () => void) => h("button", { type: "button", class: "tool", onclick: run }, label);
    const xray = tool("Transparence", () => shop.toggleXray()), cut = tool("Coupe", () => shop.toggleCut());
    const run = tool("Faire tourner", () => void shop.toggleRun()), flip = tool("Retourner", () => void shop.flip());
    const slider = h("input", { type: "range", min: 0, max: 100, value: 0, "aria-label": "Vue éclatée" });
    slider.addEventListener("input", () => void shop.explode(Number(slider.value) / 100, 0));
    const speed = h("input", { type: "range", min: 10, max: 160, value: shop.rpm, "aria-label": "Vitesse de rotation" });
    speed.addEventListener("input", () => shop.setRpm(Number(speed.value)));
    const speedBox = h("label", { class: "range" }, "Vitesse", speed);
    const screws = tool("Vis et outils", () => void shop.setTools(!kit.enabled));
    const chips = kit.tools.map((t) => ({ t, el: h("button", { type: "button", class: "tool", title: t.def.name, onclick: () => take(t) }, t.def.short) }));
    const rack = h("div", { class: "panel rack" }, h("span", {}, "Outils"), ...chips.map((c) => c.el));
    const icon = (label: string, sign: string, run?: () => void) => h("button", { type: "button", class: "tool icon", title: label, "aria-label": label, onclick: run }, sign);
    const walk = (label: string, sign: string, code: string) => {
      const b = icon(label, sign);
      b.classList.add("walk");
      b.addEventListener("pointerdown", (e) => {
        b.setPointerCapture(e.pointerId);
        view.hold(code, true);
      });
      for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(end, () => view.hold(code, false));
      // Activé au clavier : un petit pas.
      b.addEventListener("click", (e) => {
        if (e.detail !== 0) return;
        view.hold(code, true);
        setTimeout(() => view.hold(code, false), 250);
      });
      return b;
    };
    const nav = h("div", { class: "panel rack nav", role: "group", "aria-label": "Déplacement et zoom" },
      walk("Aller à gauche (Q ou ←)", "←", "ArrowLeft"), walk("Avancer (Z ou ↑)", "↑", "ArrowUp"), walk("Reculer (S ou ↓)", "↓", "ArrowDown"), walk("Aller à droite (D ou →)", "→", "ArrowRight"),
      walk("Se tourner à gauche (touche A)", "⟲", "KeyQ"), walk("Se tourner à droite (touche E)", "⟳", "KeyE"),
      icon("Dézoomer (touche −)", "−", () => view.zoom(-1)), icon("Zoomer (touche +)", "+", () => view.zoom(1)),
      tool("Recentrer", () => shop.onFrame?.("machine")));
    const readout = h("div", { class: "readout" });
    const down = tool("Tout démonter", () => void shop.reset(false)), up = tool("Tout remonter", () => void shop.reset(true));
    const legend = h("div", { class: "legend" }, ...m.module.strokeNames.map((n, i) => h("span", { class: `s${i}` }, n)));
    this.vr = h("button", { type: "button", class: "vr", onclick: enterVr, disabled: true }, "Entrer en VR");

    this.root = h("div", { class: "hud" },
      h("nav", { class: "panel side" }, h("header", {}, h("span", {}, m.module.department), h("h1", {}, m.module.name)), h("div", { class: "modes" }, ...modes), partsList),
      h("div", { class: "top" }, step, toast),
      h("div", { class: "right" }, this.vr, sheet),
      h("div", { class: "bottom" }, legend, readout, h("div", { class: "row" }, rack, nav),
        h("div", { class: "panel bar" }, xray, cut, h("label", { class: "range" }, "Vue éclatée", slider), h("hr"), run, speedBox, h("hr"), screws, flip, down, up)),
    );
    parent.append(this.root);

    let shown = 0, timer = 0;
    const refresh = () => {
      modes.forEach((b, i) => b.setAttribute("aria-pressed", String(MODES[i].id === shop.mode)));
      const on = (b: HTMLElement, v: boolean) => b.setAttribute("aria-pressed", String(v));
      on(xray, m.xray);
      on(cut, m.cut);
      on(run, shop.running);
      on(flip, m.flipped);
      on(screws, kit.enabled);
      rack.hidden = !kit.enabled || shop.running;
      this.root.classList.toggle("with-tool", !!kit.toolOf("souris"));
      for (const { t, el } of chips) on(el, kit.toolOf("souris") === t);
      run.textContent = shop.running ? "Arrêter" : "Faire tourner";
      speedBox.hidden = !shop.running;
      legend.hidden = !shop.running;
      if (document.activeElement !== slider || m.explodeAmount === 0) slider.value = String(Math.round(m.explodeAmount * 100));
      const c = shop.counts;
      count.textContent = `${c.installed} / ${c.total}`;
      for (const { p, el } of items) {
        el.classList.toggle("off", !p.installed);
        el.setAttribute("aria-pressed", String(shop.selected === p));
      }
      this.drawStep(step);
      this.drawSheet(sheet);
      const n = shop.notice;
      if (n && n.id !== shown) {
        shown = n.id;
        toast.textContent = n.text;
        toast.className = `toast show ${n.kind}`;
        clearTimeout(timer);
        timer = window.setTimeout(() => toast.classList.remove("show"), 4200);
      }
    };
    shop.subscribe(refresh);
    // Tours et couple changent pendant le geste, sans redessiner le reste.
    setInterval(() => {
      const s = kit.status("souris");
      readout.hidden = !s;
      if (s && readout.textContent !== s) readout.textContent = s;
    }, 60);
    setInterval(() => shop.mode === "evaluation" && !shop.result && this.drawStep(step), 500);
  }

  private label(p: Part) {
    const n = /(\d)$/.exec(p.def.id)?.[1];
    return p.def.swapGroup && n ? `${p.def.name} ${n}` : p.def.name;
  }

  setVr(supported: boolean) {
    this.vr.disabled = !supported;
    this.vr.title = supported ? "" : "Ouvrez cette page dans le navigateur du casque pour passer en réalité virtuelle.";
    if (!supported) this.vr.textContent = "VR : à ouvrir dans le casque";
  }

  private drawStep(el: HTMLElement) {
    const w = this.shop, s = w.step;
    el.hidden = w.mode === "libre" || (w.guided && !s);
    if (el.hidden) return;
    if (w.mode === "evaluation") {
      const c = w.counts;
      put(el, 
        h("div", { class: "step-head" }, h("span", {}, w.result ? "Résultat" : "Évaluation"), h("span", {}, `${c.installed} / ${c.total} pièces`)),
        h("h2", {}, formatTime(w.elapsed)),
        h("p", {}, w.errors === 0 ? "Aucune erreur de montage." : `${w.errors} erreur${w.errors > 1 ? "s" : ""} de montage.`),
        w.screwText && !w.result ? h("p", { class: "screws" }, w.screwText) : null,
      );
      return;
    }
    const total = w.steps.length;
    put(el, 
      h("div", { class: "step-head" }, h("span", {}, `Étape ${w.stepRank} sur ${total}`), h("button", { type: "button", class: "link", disabled: w.busy, onclick: () => void w.demonstrate() }, "Faire à ma place")),
      h("progress", { max: total, value: w.stepRank - 1 }),
      h("h2", {}, s!.title),
      h("p", {}, w.screwHelp(true) ?? (w.mode === "demontage" ? s!.remove : s!.install)),
      w.screwText ? h("p", { class: "screws" }, w.screwText) : null,
      h("p", { class: "tooling" }, `Outil : ${s!.tool}`, s!.torque ? h("span", {}, `Couple indicatif : ${s!.torque}`) : null),
    );
  }

  private drawSheet(el: HTMLElement) {
    const p = this.shop.selected;
    if (!p) {
      put(el, h("h2", {}, "Prenez une pièce"), h("ul", { class: "help" },
        h("li", {}, "Cliquez sur une pièce : sa fiche s'affiche."),
        h("li", {}, "Tirez-la dans le sens de la flèche pour la sortir."),
        h("li", {}, "Double-cliquez pour la démonter ou la remonter."),
        this.shop.kit.enabled ? h("li", {}, "Prenez un outil, puis maintenez le clic sur une vis pour la tourner. Échap repose l'outil.") : null,
        h("li", {}, "Regarder autour de vous : glissez la souris, ou A et E."),
        h("li", {}, "Marcher : flèches ou Z Q S D. Se lever, se baisser : R, F."),
        h("li", {}, "Zoomer : molette, ou touches + et −."),
        h("li", {}, "Faire le tour du moteur : glissez au clic droit.")));
      return;
    }
    const s = p.def.sheet, act = { remove: "Démonter", tighten: "Serrer les vis", install: "Remonter" }[this.shop.next(p)];
    put(el, 
      h("span", { class: `state ${p.installed ? "on" : ""}` }, p.def.fixed ? "Fixée au support" : p.installed ? "Montée" : "Déposée"),
      h("h2", {}, p.def.name),
      h("p", {}, s.role),
      this.shop.mode === "libre" && this.shop.screwText ? h("p", { class: "screws" }, this.shop.screwText) : null,
      h("dl", {}, ...[["Matière", s.material] as [string, string], ...s.data].flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b)])),
      s.tip ? h("p", { class: "tip" }, s.tip) : null,
      p.def.fixed ? null : h("button", { type: "button", class: "action", onclick: () => void this.shop.act(p) }, act),
    );
  }
}
