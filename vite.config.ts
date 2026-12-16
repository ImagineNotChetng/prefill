import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const to = (port: number) => ({
  target: "http://127.0.0.1:" + port,
  rewrite: (path: string) => path.replace(/^\/[^/]+/, ""),
});
export default defineConfig({
  base: "/sheets/",
  // Share the XLSX-capable runtime with IronCalc's React editor.
  resolve: { alias: [{ find: /^@ironcalc\/wasm$/, replacement: "@ironcalc/wasm-xlsx" }] },
  optimizeDeps: { exclude: ["@ironcalc/wasm-xlsx", "@ironcalc/workbook"] },
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  server: {
    port: 5186,
    proxy: {
      "^/(notes|docs|sheets|drive)/api/(auth|account|billing)": to(8090),
      "/notes/api": to(8080),
      "^/(drive|docs|sheets)/api/": to(8084),
      "/journal/": "http://127.0.0.1:5182",
      "/tasks/": "http://127.0.0.1:5183",
    },
  },
});
