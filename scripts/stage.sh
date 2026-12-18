#!/bin/sh
# Isolated rehearsal. No production env files, remote addresses or payment tokens.
set -eu
cd "$(dirname "$0")/.."
export PREFILL_CONFIG_DIR="$PWD/.preview/stage/config" SHARED_NETWORK=prefill-stage-only
compose() { docker compose --env-file /dev/null -p prefill-stage -f deploy/compose.yml -f deploy/stage.yml "$@"; }
ready() {
  for n in $(seq 1 45); do
    if curl -fs http://127.0.0.1:19505/notes/api/health >/dev/null; then return; fi
    sleep 1
  done
  echo 'Local stage did not become healthy' >&2
  exit 1
}
case "${1:-}" in
  build)
    node scripts/stage-setup.mjs
    pnpm build
    compose build prefill-api prefill-web
    ;;
  up)
    node scripts/stage-setup.mjs
    docker network inspect "$SHARED_NETWORK" >/dev/null 2>&1 || docker network create "$SHARED_NETWORK"
    compose up --no-build -d
    # The staging edge shares the API network namespace so signed URLs
    # resolve to the same loopback address in the browser and the backend.
    compose restart prefill-api
    compose restart edge
    ready
    . ./.preview/stage/objects.env
    export AWS_ACCESS_KEY_ID="$RUSTFS_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$RUSTFS_SECRET_KEY"
    export AWS_EC2_METADATA_DISABLED=true AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_DEFAULT_REGION=auto AWS_PAGER=''
    s3() { aws --endpoint-url http://127.0.0.1:19506 s3api "$@"; }
    s3 head-bucket --bucket prefill-stage 2>/dev/null || s3 create-bucket --bucket prefill-stage
    s3 put-bucket-cors --bucket prefill-stage --cors-configuration '{"CORSRules":[{"AllowedOrigins":["http://127.0.0.1:19505"],"AllowedMethods":["GET","PUT","HEAD"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"]}]}'
    ;;
  test)
    ready
    node scripts/check-suite.mjs 19505
    node scripts/stage-api.mjs
    STAGE_STORAGE=1 node prefill-ops/ops/suite/smoke.cjs
    ;;
  mail)
    node scripts/stage-setup.mjs --smtp
    compose restart prefill-api
    compose restart edge
    ready
    node scripts/stage-mail.mjs
    ;;
  stop) compose stop ;;
  *) echo 'Use build, up, test, mail or stop' >&2; exit 1 ;;
esac
