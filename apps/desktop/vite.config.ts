import { defineConfig } from "vite";

/** Vite serves the shell. Connect mode then leaves this origin for the server. */
export default defineConfig({
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    target: "es2024",
    emptyOutDir: true,
  },
});
