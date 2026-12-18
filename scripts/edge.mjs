// Render the existing edge rules with upstreams for the combined containers.
// Review the output before importing it into the shared proxy.
import { readFileSync } from "node:fs";
const upstreams = {
  "accounts-api:8090": "prefill-api:8090",
  "notes-api:8080": "prefill-api:8080",
  "drive-api:8080": "prefill-api:8084",
  "journal-api:8080": "prefill-api:8082",
  "tasks-api:8080": "prefill-api:8083",
  "notes-app:80": "prefill-web:8101",
  "journal-app:80": "prefill-web:8102",
  "tasks-app:80": "prefill-web:8103",
};
for (const app of ["notes", "journal", "tasks"]) {
  const file = new URL(`../prefill-${app}/deploy/shared-caddy.Caddyfile`, import.meta.url);
  const rules = readFileSync(file, "utf8");
  console.log(rules.replace(/reverse_proxy ([\w-]+:\d+)/g, (line, address) => {
    if (address === "bugsink:8000") return line;
    if (!upstreams[address]) throw Error("Unmapped upstream " + address);
    return "reverse_proxy " + upstreams[address];
  }));
}
