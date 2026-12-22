import { type AbstractMesh, Mesh, type Scene, type TransformNode, VertexData } from "@babylonjs/core";
import { Bvh } from "./bvh.ts";
import type { Geo, GeoSet, P3 } from "./geo.ts";
import type { Layer, Materials } from "./materials.ts";

export const MM = 0.001;

const trees = new WeakMap<object, Bvh>();
/** Arbre de pointage d'un maillage (partagé entre ses copies). */
export const bvhOf = (m: AbstractMesh): Bvh | undefined => (m.geometry ? trees.get(m.geometry) : undefined);

/** Crée un maillage Babylon, en mètres, à partir d'une géométrie en millimètres. */
export function toMesh(name: string, geo: Geo, scene: Scene, origin: P3 = [0, 0, 0], pickable = false): Mesh {
  const g = geo.clone().boxUV().fixWinding().move(-origin[0], -origin[1], -origin[2]).scale(MM, MM, MM);
  const data = new VertexData();
  data.positions = new Float32Array(g.pos);
  data.normals = new Float32Array(g.nor);
  data.uvs = new Float32Array(g.uv);
  data.indices = g.vertexCount > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false; // le pointage passe par Bvh
  if (pickable) trees.set(mesh.geometry!, new Bvh(data.positions as Float32Array, g.idx));
  return mesh;
}

export function meshesOf(
  name: string, set: GeoSet, parent: TransformNode, mats: Materials, scene: Scene, opt: { origin?: P3; layer?: Layer; pickable?: boolean } = {},
): Mesh[] {
  return [...set.map].map(([mat, geo]) => {
    const m = toMesh(`${name}.${mat}`, geo, scene, opt.origin, opt.pickable);
    m.material = mats.get(mat, opt.layer);
    m.parent = parent;
    m.receiveShadows = true;
    return m;
  });
}
