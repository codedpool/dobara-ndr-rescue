import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // ws: calls run over a websocket, which the dev server does not forward unless told to
    proxy: { "/api": { target: "http://localhost:8080", changeOrigin: false, ws: true } },
  },
  build: { outDir: "dist", sourcemap: false },
});
