import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// relative asset paths: the site is served from a folder of a GitHub Pages domain
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 1200 },
  server: { host: "127.0.0.1", port: 5327, strictPort: true },
  preview: { host: "127.0.0.1", port: 5328, strictPort: true },
});
