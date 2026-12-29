import { defineConfig } from "vite";

// Served at skynetops.ai/agiwar in production (via a rewrite in the existing
// skynetops Vercel project), so the app is built under the /agiwar/ base path.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  server: { port: 5173 },
  // Pixi's Application.init() is awaited at top level — needs a modern target.
  build: {
    target: "esnext",
    // The WebGL renderer imports Pixi too. Keep it from depending on the entry
    // module while that module is awaiting Application.init().
    rollupOptions: { output: { manualChunks: { pixi: ["pixi.js"] } } },
  },
  esbuild: { target: "esnext" },
});
