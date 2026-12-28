import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** GitHub Pages project sites use a subpath; set VITE_BASE=/repo-name/ in CI (trailing slash required). */
const base = process.env.VITE_BASE ?? "/";

const page = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { main: page("index.html"), setup: page("setup/index.html") },
    },
  },
  server: {
    port: 5175,
  },
});
