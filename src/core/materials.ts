import {
  Color3, Constants, HDRCubeTexture, ImageProcessingConfiguration, PBRMaterial, RawTexture, type Scene, StandardMaterial, Texture,
} from "@babylonjs/core";

interface Finish {
  color: [number, number, number];
  metal: number;
  rough: number;
  /** Relief de surface : intensité, et taille du grain en répétitions par décimètre. */
  bump?: [level: number, scale: number];
  map?: "teeth" | "ribs" | "mesh";
  alpha?: number;
  clearCoat?: number;
}

/** Matières utilisées par les machines. Couleurs en espace linéaire. */
const FINISHES: Record<string, Finish> = {
  fonte: { color: [0.07, 0.105, 0.145], metal: 0.3, rough: 0.5, bump: [0.35, 4] },
  fonteBrute: { color: [0.19, 0.19, 0.2], metal: 0.85, rough: 0.55, bump: [0.4, 3] },
  alu: { color: [0.62, 0.63, 0.65], metal: 0.9, rough: 0.4, bump: [0.2, 5] },
  aluPiston: { color: [0.72, 0.72, 0.74], metal: 1, rough: 0.32 },
  usine: { color: [0.74, 0.74, 0.75], metal: 1, rough: 0.2 },
  acier: { color: [0.46, 0.46, 0.48], metal: 1, rough: 0.34 },
  acierSombre: { color: [0.11, 0.11, 0.12], metal: 0.9, rough: 0.42 },
  acierChaud: { color: [0.4, 0.33, 0.28], metal: 1, rough: 0.36 },
  chemise: { color: [0.5, 0.5, 0.51], metal: 1, rough: 0.24 },
  ressort: { color: [0.12, 0.2, 0.36], metal: 0.9, rough: 0.3 },
  bronze: { color: [0.75, 0.42, 0.2], metal: 1, rough: 0.3 },
  cuivre: { color: [0.8, 0.38, 0.22], metal: 1, rough: 0.35 },
  joint: { color: [0.07, 0.075, 0.09], metal: 0.4, rough: 0.55 },
  peinture: { color: [0.42, 0.016, 0.02], metal: 0.1, rough: 0.42, bump: [0.7, 7], clearCoat: 0.35 },
  toleNoire: { color: [0.022, 0.024, 0.028], metal: 0.3, rough: 0.34, bump: [0.15, 2] },
  plastique: { color: [0.022, 0.023, 0.026], metal: 0, rough: 0.48, bump: [0.3, 9] },
  caoutchouc: { color: [0.013, 0.013, 0.014], metal: 0, rough: 0.8 },
  courroie: { color: [0.02, 0.02, 0.022], metal: 0, rough: 0.7 },
  courroieCrantee: { color: [0.05, 0.05, 0.055], metal: 0, rough: 0.75, map: "teeth" },
  courroie2: { color: [0.04, 0.04, 0.044], metal: 0, rough: 0.7, map: "ribs" },
  cable: { color: [0.02, 0.02, 0.022], metal: 0, rough: 0.6 },
  ceramique: { color: [0.86, 0.85, 0.82], metal: 0, rough: 0.16 },
  blanc: { color: [0.85, 0.85, 0.83], metal: 0, rough: 0.5 },
  orange: { color: [0.85, 0.22, 0.02], metal: 0, rough: 0.45 },
  vert: { color: [0.02, 0.26, 0.14], metal: 0, rough: 0.4 },
  filtre: { color: [0.02, 0.08, 0.3], metal: 0.1, rough: 0.35, clearCoat: 0.4 },
  grille: { color: [0.3, 0.3, 0.3], metal: 0.9, rough: 0.5, map: "mesh" },
  echappement: { color: [0.27, 0.2, 0.16], metal: 0.95, rough: 0.5, bump: [0.35, 4] },
  support: { color: [0.72, 0.3, 0.015], metal: 0.05, rough: 0.42, clearCoat: 0.3 },
  // Mobilier de l'atelier.
  metalPeint: { color: [0.05, 0.065, 0.085], metal: 0.2, rough: 0.5 },
  servante: { color: [0.32, 0.018, 0.02], metal: 0.1, rough: 0.35, clearCoat: 0.5 },
  chrome: { color: [0.72, 0.73, 0.75], metal: 1, rough: 0.16 },
};

/** Bruit lisse et raccordable, entre 0 et 1. */
function noise(size: number, octaves: number[], seed = 7): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = new Float32Array(size * size);
  let sum = 0;
  octaves.forEach((cells, o) => {
    const amp = 1 / (o + 1);
    sum += amp;
    const grid = Float32Array.from({ length: cells * cells }, rnd);
    const f = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells, gy = (y / size) * cells;
        const x0 = Math.floor(gx), y0 = Math.floor(gy), tx = f(gx - x0), ty = f(gy - y0);
        const g = (i: number, j: number) => grid[((y0 + j) % cells) * cells + ((x0 + i) % cells)];
        out[y * size + x] += amp * ((g(0, 0) * (1 - tx) + g(1, 0) * tx) * (1 - ty) + (g(0, 1) * (1 - tx) + g(1, 1) * tx) * ty);
      }
  });
  return out.map((v) => v / sum);
}

function normalMap(h: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = 4 * (y * size + x);
      out[i] = ((dx / l) * 0.5 + 0.5) * 255;
      out[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      out[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  return out;
}

/** Panorama HDR d'un atelier éclairé par des rampes, encodé au format Radiance (.hdr). */
function studioHdr(): Blob {
  const w = 256, h = 128;
  const px = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const lat = Math.PI / 2 - ((j + 0.5) / h) * Math.PI;
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w) * Math.PI * 2;
      const y = Math.sin(lat), x = Math.cos(lat) * Math.cos(lon), z = Math.cos(lat) * Math.sin(lon);
      let c: [number, number, number];
      if (y > 0.12) {
        const u = x / y, v = z / y;
        const strip = Math.abs(Math.abs(v) - 1.05) < 0.2 && Math.abs(u) < 2.4;
        c = strip ? [15, 15.4, 16] : [0.42, 0.44, 0.48];
      } else if (y > -0.25) {
        // Murs clairs, avec deux grandes baies qui dessinent les arêtes métalliques.
        const bay = Math.abs(Math.sin(lon)) < 0.32 && y > -0.12;
        c = bay ? [2.6, 2.75, 3] : [0.4, 0.4, 0.42];
      } else c = [0.13, 0.125, 0.12];
      const m = Math.max(...c), e = Math.ceil(Math.log2(m)), k = 256 / 2 ** e, o = 4 * (j * w + i);
      for (let n = 0; n < 3; n++) px[o + n] = Math.min(255, c[n] * k);
      px[o + 3] = e + 128;
    }
  }
  return new Blob([`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, px]);
}

export type Layer = "solid" | "shell";

/** Matières partagées. La couche « shell » (enveloppes) peut devenir transparente ou être coupée. */
export class Materials {
  private cache = new Map<string, PBRMaterial>();
  private scene: Scene;
  private grain: RawTexture;
  private maps: Record<"teeth" | "ribs" | "mesh", RawTexture>;
  readonly section: StandardMaterial;
  readonly ghost: StandardMaterial;
  readonly ready: Promise<void>;

  constructor(scene: Scene) {
    this.scene = scene;
    const url = URL.createObjectURL(studioHdr());
    this.ready = new Promise((resolve, reject) => {
      const env = new HDRCubeTexture(url, scene, 128, false, true, false, true, () => resolve(), (m) => reject(new Error(m)));
      scene.environmentTexture = env;
    });
    void this.ready.finally(() => URL.revokeObjectURL(url));
    scene.environmentIntensity = 0.8;
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = 0.82;
    ip.contrast = 1.18;

    const size = 256;
    this.grain = this.raw(normalMap(noise(size, [32, 64, 128]), size, 5), size, size);
    const pattern = (w: number, h: number, f: (u: number, v: number) => number) => {
      const d = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const g = Math.max(0, Math.min(1, f(x / w, y / h))) * 255;
          d.set([g, g, g, 255], 4 * (y * w + x));
        }
      return this.raw(d, w, h);
    };
    this.maps = {
      teeth: pattern(128, 8, (u) => 0.25 + 0.75 * Math.min(1, Math.max(0, 2.2 * Math.sin(u * Math.PI * 7) ** 2 - 0.4))),
      ribs: pattern(16, 80, (u, v) => (0.3 + 0.7 * Math.sin(v * Math.PI * 5) ** 2) * (u < 0.12 ? 1.35 : 1)),
      mesh: pattern(64, 64, (u, v) => (Math.sin(u * 40) * Math.sin(v * 40) > 0.1 ? 0.1 : 1)),
    };

    // Intérieur de matière visible dans la vue en coupe : aplat uni sur les faces arrière.
    this.section = new StandardMaterial("section", scene);
    this.section.disableLighting = true;
    this.section.emissiveColor = new Color3(0.86, 0.36, 0.1);
    this.section.sideOrientation = Constants.MATERIAL_ClockWiseSideOrientation;
    this.section.backFaceCulling = true;

    this.ghost = new StandardMaterial("fantome", scene);
    this.ghost.disableLighting = true;
    this.ghost.emissiveColor = new Color3(0.15, 0.75, 1);
    this.ghost.alpha = 0.32;
    this.ghost.needDepthPrePass = true;
  }

  private raw(data: Uint8Array, w: number, h: number): RawTexture {
    const t = RawTexture.CreateRGBATexture(data, w, h, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    return t;
  }

  get(name: string, layer: Layer = "solid"): PBRMaterial {
    const key = `${name}/${layer}`;
    let m = this.cache.get(key);
    if (m) return m;
    const f = FINISHES[name];
    if (!f) throw new Error(`Matière inconnue : ${name}`);
    m = new PBRMaterial(key, this.scene);
    m.albedoColor = new Color3(...f.color);
    m.metallic = f.metal;
    m.roughness = f.rough;
    if (f.bump) {
      const t = this.grain.clone();
      t.uScale = t.vScale = f.bump[1];
      t.level = f.bump[0];
      m.bumpTexture = t;
    }
    if (f.map) m.albedoTexture = this.maps[f.map].clone();
    if (f.clearCoat) {
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = f.clearCoat;
      m.clearCoat.roughness = 0.18;
    }
    this.cache.set(key, m);
    return m;
  }

  /** Matières d'enveloppe déjà créées. */
  shells(): PBRMaterial[] {
    return [...this.cache].filter(([k]) => k.endsWith("/shell")).map(([, m]) => m);
  }
}
