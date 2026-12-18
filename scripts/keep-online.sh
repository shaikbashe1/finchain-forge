#!/bin/bash
# Keeps the public Vercel site connected to this laptop's backend.
# If the Cloudflare quick tunnel dies or stops answering, it starts a new one, points vercel.json at it and redeploys.
# Usage: bash scripts/keep-online.sh <path-to-cloudflared.exe>   (leave it running)
CF="${1:-cloudflared}"; SITE="https://finchain-forge-beta.vercel.app"; cd "$(dirname "$0")/.."
ENVS=$(grep -E "^VITE_" frontend/.env.local | sed 's/^/--build-env /' | tr '\n' ' ')
fails=0
while true; do
  code=$(curl -s -o /dev/null -m 10 -w "%{http_code}" "$SITE/api/auth/config?r=$RANDOM")
  if [ "$code" = "200" ]; then fails=0; else fails=$((fails+1)); fi
  if [ "$fails" -ge 2 ]; then
    echo "$(date) site API unhealthy ($code) - restarting tunnel"
    taskkill //IM cloudflared.exe //F >/dev/null 2>&1; sleep 2
    "$CF" tunnel --url http://localhost:5000 --no-autoupdate > cf.log 2>&1 &
    for _ in $(seq 1 30); do T=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" cf.log | head -1); [ -n "$T" ] && break; sleep 1; done
    sleep 8
    python - "$T" <<'PY'
import json,sys
p='frontend/vercel.json'; j=json.load(open(p)); j['rewrites'][0]['destination']=sys.argv[1]+"/api/:path*"; json.dump(j,open(p,'w'),indent=2)
PY
    (cd frontend && vercel deploy --prod --yes $ENVS >/dev/null 2>&1)
    echo "$(date) redeployed with $T"; fails=0; sleep 60
  fi
  sleep 30
done
