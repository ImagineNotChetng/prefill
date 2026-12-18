// Workers Static Assets resolves a request path (/learn/...) literally inside the configured
// assets directory. Astro's `base: '/learn'` nests the built files under dist/client/learn, and
// @astrojs/cloudflare moves _headers/_redirects to dist/client (the original client root).
// In static builds @cloudflare/vite-plugin writes the redirected Wrangler config inside the
// nested client outDir with `assets.directory: "."`; the adapter only patches a server config
// that an assets-only Worker does not have. Point that generated config at dist/client so
// /learn/... maps to dist/client/learn/... and the route prefix is not looked up twice.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const deployConfigPath = resolve(root, '.wrangler/deploy/config.json');
if (!existsSync(deployConfigPath)) process.exit(0);

const deploy = JSON.parse(readFileSync(deployConfigPath, 'utf8'));
if (!deploy.configPath) process.exit(0);

const configPath = resolve(dirname(deployConfigPath), deploy.configPath);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const configDir = dirname(configPath);
const clientRoot = resolve(root, 'dist/client');

if (
  config.assets?.directory === '.' &&
  configDir !== clientRoot &&
  configDir.startsWith(clientRoot + sep)
) {
  config.assets.directory = relative(configDir, clientRoot).split(sep).join('/');
  writeFileSync(configPath, JSON.stringify(config));
  console.log(
    `Pointed ${relative(root, configPath)} assets.directory at ${relative(root, clientRoot)} (${config.assets.directory}).`,
  );
}
