/** L'atelier : pièce, établis, éclairage, servante et panneau d'outils. Dimensions en mètres, géométries en mm. */
import {
  Color3, Color4, DirectionalLight, DynamicTexture, Mesh, MeshBuilder, PBRMaterial, type Scene, ShadowGenerator, StandardMaterial, Texture,
  TransformNode, Vector3,
} from "@babylonjs/core";
import { box, circle, cyl, extrude, GeoSet, hullOfCircles, pipe, rect, roundRect, type P2 } from "./geo.ts";
import type { Materials } from "./materials.ts";
import { meshesOf } from "./mesh.ts";

export interface Table {
  /** Centre du plateau, au niveau de sa surface. */
  center: Vector3;
  /** Rotation autour de Y : l'utilisateur regarde vers +Z local. */
  yaw: number;
  width: number;
  depth: number;
}

const ROOM = { w: 7.6, d: 6.4, h: 3.1, cz: 0 };
export const TABLE_H = 0.93;

export class Room {
  readonly floor: Mesh;
  readonly tables: Table[];
  readonly shadows: ShadowGenerator;
  private scene: Scene;
  private mats: Materials;

  constructor(scene: Scene, mats: Materials, title: string) {
    this.scene = scene;
    this.mats = mats;
    scene.clearColor = new Color4(0.05, 0.06, 0.075, 1);
    this.tables = [
      { center: new Vector3(-1.42, TABLE_H, -0.12), yaw: -Math.PI / 2, width: 2.5, depth: 0.82 },
      { center: new Vector3(1.42, TABLE_H, -0.12), yaw: Math.PI / 2, width: 2.5, depth: 0.82 },
    ];

    const sun = new DirectionalLight("plafonnier", new Vector3(-0.28, -1, 0.38), scene);
    sun.position = new Vector3(0.9, 3.4, -1.2);
    sun.intensity = 2.1;
    sun.diffuse = new Color3(1, 0.975, 0.94);
    sun.autoUpdateExtends = false;
    sun.orthoLeft = -2.6;
    sun.orthoRight = 2.6;
    sun.orthoTop = 2.6;
    sun.orthoBottom = -2.6;
    sun.shadowMinZ = 0.4;
    sun.shadowMaxZ = 5.5;
    this.shadows = new ShadowGenerator(2048, sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
    this.shadows.bias = 0.002;
    this.shadows.normalBias = 0.008;
    this.shadows.darkness = 0.25;
    const map = this.shadows.getShadowMap()!;
    map.refreshRate = 0; // une fois, puis sur demande
    let frame = 0;
    scene.onBeforeRenderObservable.add(() => {
      if (this.dirty > 0) {
        this.dirty--;
        if (frame++ % this.shadowStride === 0 || this.dirty === 0) map.resetRefreshCounter();
      }
    });

    this.floor = this.buildShell(title);
    this.buildFurniture();
  }

  /** Dans le casque, on espace les mises à jour pendant les mouvements. */
  shadowStride = 1;
  private dirty = 2;

  /** Les ombres ne sont recalculées que lorsqu'une pièce bouge. */
  refreshShadows() {
    this.dirty = this.shadowStride + 1;
  }

  private canvas(name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): DynamicTexture {
    const t = new DynamicTexture(name, { width: w, height: h }, this.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    draw(t.getContext() as unknown as CanvasRenderingContext2D);
    t.update();
    t.anisotropicFilteringLevel = 16;
    return t;
  }

  private surface(name: string, color: Color3, rough: number, map?: Texture): PBRMaterial {
    const m = new PBRMaterial(name, this.scene);
    m.albedoColor = color;
    m.metallic = 0;
    m.roughness = rough;
    if (map) m.albedoTexture = map;
    return m;
  }

  private buildShell(title: string): Mesh {
    const { w, d, h } = ROOM, s = this.scene;
    const speckle = (c: CanvasRenderingContext2D, W: number, H: number, n: number, a: number) => {
      for (let i = 0; i < n; i++) {
        c.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * a})`;
        const r = Math.random() * 2.2;
        c.fillRect(Math.random() * W, Math.random() * H, r, r);
      }
    };
    const PX = 256; // pixels par mètre au sol
    const floorTex = this.canvas("sol", Math.round(w * PX), Math.round(d * PX), (c) => {
      const W = w * PX, H = d * PX;
      c.fillStyle = "#6d7276";
      c.fillRect(0, 0, W, H);
      for (let i = 0; i < 70; i++) {
        const x = Math.random() * W, y = Math.random() * H, r = 80 + Math.random() * 260;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${i % 2 ? "40,46,52" : "150,155,158"},0.10)`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
      }
      speckle(c, W, H, 26000, 0.12);
      c.strokeStyle = "rgba(30,34,38,0.55)";
      c.lineWidth = 3;
      for (let x = PX * 1.9; x < W; x += PX * 1.9) c.strokeRect(x, -5, 0, H + 10);
      for (let y = PX * 1.6; y < H; y += PX * 1.6) c.strokeRect(-5, y, W + 10, 0);
      // Zone de travail balisée autour de la machine.
      const X = (m: number) => (m + w / 2) * PX, Y = (m: number) => H / 2 - m * PX;
      c.strokeStyle = "#d9a514";
      c.lineWidth = 0.05 * PX;
      c.strokeRect(X(-0.86), Y(1.12), 1.72 * PX, 2.5 * PX);
    });
    const floor = MeshBuilder.CreateGround("sol", { width: w, height: d }, s);
    const fm = this.surface("sol", Color3.White(), 0.42, floorTex);
    floor.material = fm;
    floor.receiveShadows = true;
    floor.isPickable = true;

    const wallTex = this.canvas("mur", 1024, 512, (c) => {
      c.fillStyle = "#d9dcdc";
      c.fillRect(0, 0, 1024, 512);
      c.fillStyle = "#33424f";
      c.fillRect(0, 512 - 512 * (1.05 / h), 1024, 512);
      c.fillStyle = "#d9a514";
      c.fillRect(0, 512 - 512 * (1.05 / h) - 5, 1024, 5);
      c.fillStyle = "#23303a";
      c.fillRect(0, 512 - 16, 1024, 16);
      speckle(c, 1024, 512, 5000, 0.018);
    });
    const wm = this.surface("mur", Color3.White(), 0.85, wallTex);
    const wall = (width: number, x: number, z: number, yaw: number) => {
      const p = MeshBuilder.CreatePlane("mur", { width, height: h }, s);
      p.position.set(x, h / 2, z);
      p.rotation.y = yaw;
      p.material = wm;
      p.isPickable = false;
      p.freezeWorldMatrix();
    };
    wall(w, 0, d / 2, 0);
    wall(w, 0, -d / 2, Math.PI);
    wall(d, -w / 2, 0, -Math.PI / 2);
    wall(d, w / 2, 0, Math.PI / 2);
    const ceiling = MeshBuilder.CreatePlane("plafond", { width: w, height: d }, s);
    ceiling.position.y = h;
    ceiling.rotation.x = -Math.PI / 2;
    // Éclairé par rebond : aucune lumière directe ne l'atteint, on lui donne une teinte propre.
    const tiles = this.canvas("plafond", 512, 512, (c) => {
      c.fillStyle = "#c3c8cc";
      c.fillRect(0, 0, 512, 512);
      speckle(c, 512, 512, 3500, 0.12);
      c.strokeStyle = "#6f777d";
      c.lineWidth = 9;
      c.strokeRect(0, 0, 512, 512);
    });
    tiles.wrapU = tiles.wrapV = Texture.WRAP_ADDRESSMODE;
    tiles.uScale = w / 0.6;
    tiles.vScale = d / 0.6;
    const cm = this.surface("plafond", new Color3(0.3, 0.32, 0.34), 1);
    cm.emissiveColor = new Color3(0.8, 0.83, 0.87);
    cm.emissiveTexture = tiles;
    ceiling.material = cm;
    ceiling.isPickable = false;

    const led = new StandardMaterial("led", s);
    led.disableLighting = true;
    led.emissiveColor = new Color3(1, 1, 1);
    const lamps = [-1.25, 0.95].map((z) => {
      const l = MeshBuilder.CreateBox("rampe", { width: 2.6, height: 0.05, depth: 0.14 }, s);
      l.position.set(0, h - 0.06, z);
      l.isPickable = false;
      return l;
    });
    const lamp = Mesh.MergeMeshes(lamps, true)!;
    lamp.material = led;
    lamp.isPickable = false;

    // Enseigne sur le mur du fond.
    const sign = this.canvas("enseigne", 1536, 256, (c) => {
      c.fillStyle = "#33424f";
      c.fillRect(0, 0, 1536, 256);
      c.fillStyle = "#d9a514";
      c.fillRect(0, 0, 18, 256);
      c.fillStyle = "#ffffff";
      c.textBaseline = "middle";
      c.font = "600 104px 'Avenir Next', 'Segoe UI', Roboto, sans-serif";
      c.fillText(title, 70, 134);
    });
    const plate = MeshBuilder.CreatePlane("enseigne", { width: 2.7, height: 0.45 }, s);
    plate.position.set(0, 2.8, d / 2 - 0.02);
    plate.material = this.surface("enseigne", Color3.White(), 0.6, sign);
    plate.isPickable = false;
    return floor;
  }

  private buildFurniture() {
    const node = new TransformNode("mobilier", this.scene);
    const g = new GeoSet();
    const wood = new GeoSet();
    for (const t of this.tables) {
      const [cx, cz] = [t.center.x * 1000, t.center.z * 1000];
      const L = t.width * 1000, D = t.depth * 1000, H = TABLE_H * 1000;
      wood.add("plateau", box(D, 42, L, [cx, H - 21, cz], 4));
      g.add("metalPeint", box(D - 60, 60, L - 60, [cx, H - 72, cz], 4), box(D - 80, 24, L - 80, [cx, 260, cz], 4));
      for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) g.add("metalPeint", box(60, H - 60, 60, [cx + sx * (D / 2 - 60), (H - 60) / 2, cz + sz * (L / 2 - 70)], 6));
      const out = Math.sign(cx);
      g.add("metalPeint", box(20, 130, L, [cx + out * (D / 2 - 10), H + 44, cz], 4));
      // Caisses de rangement sur l'étagère basse.
      for (const [i, z] of [-820, -280, 300, 860].entries()) g.add(i % 2 ? "servante" : "metalPeint", box(420, 210, 380, [cx, 380, cz + z], 14));
    }

    // Servante d'atelier.
    const [sx, sz] = [2550, 2560];
    g.add("servante", box(760, 780, 480, [sx, 520, sz], 14));
    for (let i = 0; i < 5; i++) {
      const y = 215 + i * 148;
      g.add("metalPeint", box(700, 4, 6, [sx, y - 66, sz - 241], 1));
      g.add("chrome", box(520, 14, 16, [sx, y + 40, sz - 248], 4));
    }
    g.add("caoutchouc", box(740, 12, 460, [sx, 916, sz], 4));
    for (const dx of [-310, 310]) for (const dz of [-180, 180]) g.add("caoutchouc", cyl(62, [sx + dx - 18, 62, sz + dz], [sx + dx + 18, 62, sz + dz], { seg: 24, bevel: 6 }));

    // Panneau d'outils, sur le mur du fond.
    const bz = (ROOM.d / 2) * 1000 - 30, bx = -2450, by = 1700;
    g.add("metalPeint", box(1500, 900, 24, [bx, by, bz], 8));
    const wrench = (size: number, len: number) => {
      const r = size * 1.15;
      const jaw: P2[] = hullOfCircles([[0, 0, r]], 28);
      const open = extrude([...jaw], 7, { bevel: 1, holes: [circle(0, 0, size * 0.55, 6)] });
      const shank = extrude(rect(size * 0.8, len, 0, -len / 2 - r * 0.6), 6, { bevel: 1.5 });
      const end = extrude(circle(0, -len - r * 0.6, r * 0.8, 24), 7, { bevel: 1, holes: [circle(0, -len - r * 0.6, size * 0.42, 6)] });
      return open.add(shank, end);
    };
    [30, 27, 24, 21, 19, 17, 14, 13, 11, 10, 8].forEach((s, i) => g.add("chrome", wrench(s, 150 + s * 6).move(bx - 650 + i * 62, by + 340, bz - 24)));
    // Douilles sur leur barrette, et maillet.
    g.add("servante", box(560, 26, 40, [bx - 380, by - 160, bz - 30], 4));
    for (let i = 0; i < 9; i++) g.add("chrome", pipe(11 + i * 1.6, 6 + i * 1.3, [bx - 620 + i * 60, by - 147, bz - 34], [bx - 620 + i * 60, by - 100, bz - 34], 20));
    g.add("orange", cyl(17, [bx + 330, by - 340, bz - 40], [bx + 330, by - 60, bz - 40], { seg: 20, bevel: 4 }));
    g.add("caoutchouc", cyl(40, [bx + 250, by - 20, bz - 40], [bx + 410, by - 20, bz - 40], { seg: 28, bevel: 6 }));
    g.add("metalPeint", extrude(roundRect(300, 150, 10, bx + 330, by + 200), 60, { bevel: 5 }).move(0, 0, bz - 74));

    const meshes = meshesOf("mobilier", g, node, this.mats, this.scene);
    const plank = this.canvas("bois", 512, 512, (c) => {
      c.fillStyle = "#a9855b";
      c.fillRect(0, 0, 512, 512);
      for (let b = 0; b < 4; b++) {
        const tone = 120 + Math.random() * 30;
        c.fillStyle = `rgba(${tone},${tone * 0.72},${tone * 0.45},0.35)`;
        c.fillRect(b * 128, 0, 126, 512);
        for (let i = 0; i < 60; i++) {
          c.strokeStyle = `rgba(70,45,22,${0.05 + Math.random() * 0.13})`;
          c.lineWidth = 0.6 + Math.random() * 1.6;
          const x = b * 128 + Math.random() * 124;
          c.beginPath();
          c.moveTo(x, 0);
          c.bezierCurveTo(x + 5, 170, x - 5, 340, x, 512);
          c.stroke();
        }
      }
    });
    plank.uScale = plank.vScale = 0.25;
    this.mats.get("blanc"); // garantit une matière neutre pour la création ci-dessous
    for (const geo of wood.map.values()) {
      const set = new GeoSet().add("blanc", geo);
      const [m] = meshesOf("plateau", set, node, this.mats, this.scene);
      m.material = this.surface("plateau", Color3.White(), 0.55, plank);
      meshes.push(m);
    }
    for (const m of meshes) {
      this.shadows.addShadowCaster(m, false);
      m.freezeWorldMatrix();
      m.doNotSyncBoundingInfo = true;
    }
  }

  /** Tapis d'établi : la silhouette et le nom de chaque pièce, à sa place. */
  drawMat(table: Table, spots: { label: string; x: number; z: number; w: number; d: number }[]): Mesh {
    const PX = 820;
    const W = Math.round(table.width * PX), H = Math.round(table.depth * PX);
    const tex = this.canvas("tapis", W, H, (c) => {
      c.fillStyle = "#20292f";
      c.fillRect(0, 0, W, H);
      for (const s of spots) {
        const x = (s.x + table.width / 2) * PX, y = H - (s.z + table.depth / 2) * PX;
        const w = s.w * PX, d = s.d * PX;
        c.strokeStyle = "rgba(150,175,190,0.55)";
        c.lineWidth = 2;
        c.setLineDash([9, 6]);
        c.beginPath();
        c.roundRect(x - w / 2, y - d / 2, w, d, 8);
        c.stroke();
        c.fillStyle = "rgba(225,235,240,0.92)";
        c.textAlign = "center";
        const font = (n: number) => (c.font = `500 ${n}px 'Avenir Next', 'Segoe UI', Roboto, sans-serif`);
        const fits = (t: string) => c.measureText(t).width <= w - 10;
        let size = 19, lines = [s.label];
        font(size);
        if (!fits(s.label)) {
          // Sur deux lignes, coupées au plus près du milieu.
          const words = s.label.split(" ");
          const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
          if (cuts.length) lines = cuts.sort((a, b) => Math.max(...a.map((t) => t.length)) - Math.max(...b.map((t) => t.length)))[0];
          while (size > 11 && !lines.every(fits)) font(--size);
        }
        lines.forEach((t, i) => c.fillText(t, x, y + d / 2 - 7 - (lines.length - 1 - i) * (size + 1)));
      }
    });
    const mat = MeshBuilder.CreateGround("tapis", { width: table.width - 0.02, height: table.depth - 0.04 }, this.scene);
    mat.position = table.center.add(new Vector3(0, 0.0015, 0));
    mat.rotation.y = table.yaw;
    mat.material = this.surface("tapis", Color3.White(), 0.75, tex);
    mat.receiveShadows = true;
    mat.isPickable = false;
    mat.freezeWorldMatrix();
    return mat;
  }
}
