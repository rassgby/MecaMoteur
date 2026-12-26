import "./style.css";
import { Engine, Scene, Vector3 } from "@babylonjs/core";
import { Assembly } from "./core/assembly.ts";
import { Sounds } from "./core/audio.ts";
import { Materials } from "./core/materials.ts";
import { Room } from "./core/room.ts";
import type { MachineModule } from "./core/types.ts";
import { Toolkit } from "./core/toolkit.ts";
import { Workshop } from "./core/workshop.ts";
import { DesktopInput } from "./input/desktop.ts";
import { XrInput } from "./input/xr.ts";
import { modules } from "./modules/index.ts";
import { buildWelcome, Hud } from "./ui/hud.ts";
import { XrPanels } from "./ui/panels.ts";

const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const ui = document.querySelector<HTMLElement>("#interface")!;
const params = new URLSearchParams(location.search);

// Développement seulement : `?emulateur` simule un Quest 3 dans le navigateur (IWER, Meta).
const emulator = import.meta.env.DEV && params.has("emulateur")
  ? import("iwer").then(({ XRDevice, metaQuest3 }) => {
      const device = new XRDevice(metaQuest3);
      device.installRuntime({ forceInstall: true });
      Object.assign(window, { xrDevice: device });
    })
  : Promise.resolve();

async function open(module: MachineModule) {
  await emulator;
  // Laisse le navigateur afficher « Préparation… » avant le calcul des pièces.
  await new Promise((r) => setTimeout(r, 30));
  const engine = new Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
  engine.setHardwareScalingLevel(1 / Math.min(2, window.devicePixelRatio));
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;
  const mats = new Materials(scene);
  const room = new Room(scene, mats, `${module.department}`);
  const machine = new Assembly(module, scene, mats, room, new Vector3(0, 1.12, 0.35));
  const sounds = new Sounds();
  sounds.unlock();
  const kit = new Toolkit(machine, scene, mats, room);
  const shop = new Workshop(machine, kit, sounds, scene);
  const desktop = new DesktopInput(scene, canvas, shop);
  const panels = new XrPanels(scene, shop);
  const xr = new XrInput(scene, shop, mats, panels, room);

  shop.onFrame = (view) => {
    if (view === "exploded") desktop.frame(2.4, 1.3);
    else if (view === "cut") desktop.frame(1.05, 1.15, -Math.PI / 2 - 0.12);
    else if (view === "workshop") desktop.frame(3.3, 0.9, -Math.PI / 2, 0.98, -0.1);
    else desktop.frame(1.2, 1.17, -Math.PI / 2 - 0.55, 1.24);
  };

  shop.onSeek = (part) => desktop.enabled && desktop.seek(part);

  await mats.ready;
  await scene.whenReadyAsync();
  const hud = new Hud(ui, shop, () => {
    sounds.unlock();
    void xr.enter();
  }, (tool) => desktop.take(tool), desktop);
  xr.onChange = (active) => {
    hud.root.classList.toggle("in-vr", active);
    if (active) desktop.take(); // repose l'outil tenu à la souris
    desktop.enabled = !active;
  };
  await shop.setTools(true);
  shop.onFrame("machine");
  engine.runRenderLoop(() => scene.render());
  addEventListener("resize", () => engine.resize());
  const supported = await XrInput.supported();
  if (supported) await xr.prepare();
  hud.setVr(supported);
  if (import.meta.env.DEV) Object.assign(window, { atelier: { scene, engine, machine, kit, shop, xr, desktop, mats, room } });
}

buildWelcome(ui, modules, open);
