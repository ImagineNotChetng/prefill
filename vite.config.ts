import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const to = (port: number) => ({
  target: "http://127.0.0.1:" + port,
  rewrite: (path: string) => path.replace(/^\/[^/]+/, ""),
});
export default defineConfig({
  base: "/drive/",
  // Share the XLSX-capable runtime with IronCalc's React editor.
  resolve: { alias: [{ find: /^@ironcalc\/wasm$/, replacement: "@ironcalc/wasm-xlsx" }] },
  optimizeDeps: { exclude: ["@ironcalc/wasm-xlsx"], include: ["@ironcalc/workbook"] },
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  server: {
    port: 5184,
    proxy: {
      "^/(notes|docs|sheets|drive)/api/(auth|account|billing)": to(8090),
      "/notes/api": to(8080),
      "^/(drive|docs|sheets)/api/": to(8084),
      "/notes/": "http://localhost:5181",
      "/docs/": "http://localhost:5185",
      "/sheets/": "http://localhost:5186",
      "/journal/": "http://localhost:5182",
      "/tasks/": "http://localhost:5183",

    },
  },
});
