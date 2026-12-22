import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vite";

// Hors de localhost, WebXR ne démarre qu'en HTTPS : le mode « casque » ajoute un certificat local.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "casque" ? [basicSsl()] : [],
  server: { port: 5173, strictPort: true },
  preview: { strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 8000 },
}));
