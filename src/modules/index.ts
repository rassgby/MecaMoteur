import type { MachineModule } from "../core/types.ts";
import { moteur4 } from "./mecanique/moteur4/index.ts";

/** Machines proposées à l'accueil. Pour un nouveau département, ajoutez son module ici. */
export const modules: MachineModule[] = [moteur4];
