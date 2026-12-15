import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Tasks lives at /tasks/ on the prefill origin (production and local dev share the same paths).
// In development the same split as production's Caddy: Tasks' own API for records and
// files, the shared account service for everything about the account. The dev server strips
// /tasks before forwarding to the services, as Caddy does in production.
const base = "/tasks/";
const TASKS_API = "http://127.0.0.1:8083";
const to = (target: string) => ({ target, rewrite: (p: string) => p.slice(base.length - 1) });

export default defineConfig(({ mode }) => {
  const ACCOUNTS = loadEnv(mode, ".", "ACCOUNTS_").ACCOUNTS_DEV_URL || "http://127.0.0.1:8090";
  return {
    base,
    plugins: [react(), tailwindcss()],
    worker: { format: "es" },
    server: {
      port: 5183,
      proxy: {
        [`${base}api/records`]: to(TASKS_API),
        [`${base}api/blobs`]: to(TASKS_API),
        [`${base}api/reminders`]: to(TASKS_API),
        [`${base}api/push`]: to(TASKS_API),
        [`${base}api/health`]: to(TASKS_API),
        [`${base}api`]: to(ACCOUNTS),
      },
    },
  };
});
