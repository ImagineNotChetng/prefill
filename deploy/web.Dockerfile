# Build the static release with pnpm build before assembling this image.
FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY dist /srv
