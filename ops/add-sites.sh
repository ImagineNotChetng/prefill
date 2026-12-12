#!/bin/sh
# Registers the public sites in Umami under the fixed ids their pages already send, so there is
# nothing to copy back. Run after changing the default password. Asks for that password.
set -eu
url="${UMAMI_URL:-http://127.0.0.1:3001}"
user="${UMAMI_USER:-admin}"
printf 'Umami password for %s: ' "$user" >&2
stty -echo 2>/dev/null || true
read -r password
stty echo 2>/dev/null || true
printf '\n' >&2
UMAMI_URL="$url" UMAMI_USER="$user" UMAMI_PASSWORD="$password" python3 - <<'PY'
import json, os, urllib.error, urllib.request

url = os.environ["UMAMI_URL"]
SITES = [
    ("2c1f4d10-7a51-4c1e-9a43-70a1f0d5a001", "prefill.here", "prefill.here"),
    ("2c1f4d10-7a51-4c1e-9a43-70a1f0d5a002", "Notes landing", "notes.prefill.here"),
    ("2c1f4d10-7a51-4c1e-9a43-70a1f0d5a003", "Journal landing", "journal.prefill.here"),
    ("2c1f4d10-7a51-4c1e-9a43-70a1f0d5a004", "Tasks landing", "tasks.prefill.here"),
    ("2c1f4d10-7a51-4c1e-9a43-70a1f0d5a005", "Learn", "learn.prefill.here"),
]

def post(path, body, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url + path, json.dumps(body).encode(), headers)
    with urllib.request.urlopen(req, timeout=15) as res:
        return json.load(res)

token = post("/api/auth/login", {"username": os.environ["UMAMI_USER"], "password": os.environ["UMAMI_PASSWORD"]})["token"]
for site_id, name, domain in SITES:
    try:
        post("/api/websites", {"id": site_id, "name": name, "domain": domain}, token)
        print("added", name)
    except urllib.error.HTTPError as e:
        if b"already in use" not in e.read():
            raise
        print("exists", name)
PY
