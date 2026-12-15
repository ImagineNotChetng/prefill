import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Notes lives at /notes/ on the prefill origin (production and local dev share the same paths).
const base = "/notes/";
// Sign-in, the account and billing belong to the shared prefill account service (prefill-accounts).
// The dev server strips /notes before forwarding to the services, as Caddy does in production.
const to = (target: string) => ({ target, rewrite: (p: string) => p.slice(base.length - 1) });

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  server: {
    port: 5181,
    proxy: {
      [`${base}api/auth`]: to("http://127.0.0.1:8090"),
      [`${base}api/account`]: to("http://127.0.0.1:8090"),
      [`${base}api/billing`]: to("http://127.0.0.1:8090"),
      [`${base}api`]: to("http://127.0.0.1:8080"),
    },
  },
});
