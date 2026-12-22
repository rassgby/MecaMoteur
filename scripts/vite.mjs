/**
 * Lance Vite.
 *
 * macOS autorise « : » dans un nom de dossier (« AR:VR » s'affiche « AR/VR » dans le Finder),
 * mais Vite refuse par sécurité de servir un tel chemin. Plutôt que de désactiver ce contrôle,
 * on passe par un lien temporaire dont le nom ne contient pas « : ».
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

if (root.includes(":")) {
  const dir = join(homedir(), ".cache", "atelier-vr");
  mkdirSync(dir, { recursive: true });
  const link = join(dir, createHash("sha1").update(root).digest("hex").slice(0, 10));
  const stat = lstatSync(link, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink() && readlinkSync(link) !== root) rmSync(link);
  if (!existsSync(link)) symlinkSync(root, link);
  // Tout doit passer par le lien, y compris les fichiers de Vite : on relance Node depuis là.
  const child = spawn(process.execPath, ["--preserve-symlinks", "--preserve-symlinks-main", join(link, "scripts", "vite.mjs"), ...process.argv.slice(2)], { stdio: "inherit", cwd: link });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code) => process.exit(code ?? 0));
} else {
  const { build, createServer, preview } = await import("vite");
  const [command = "dev", mode] = process.argv.slice(2);
  const shared = { root, configFile: join(root, "vite.config.ts"), resolve: { preserveSymlinks: true } };

  if (command === "dev") {
    const server = await createServer({ ...shared, mode: "development" });
    await server.listen();
    server.printUrls();
  } else if (command === "build") {
    await build({ ...shared, mode: "production" });
  } else if (command === "preview") {
    const server = await preview({ ...shared, mode: mode ?? "production", preview: mode === "casque" ? { host: true, port: 5443 } : {} });
    server.printUrls();
    if (mode === "casque") console.log("\n  Ouvrez l'adresse « Network » dans le navigateur du casque, sur le même Wi-Fi.\n");
  }
}
