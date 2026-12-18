#!/bin/bash
# Run before the demo: starts whatever is down and reconnects the public site. Safe to run again.
cd "$(dirname "$0")/.."
SITE=https://finchain-forge-beta.vercel.app
up() { (echo > /dev/tcp/127.0.0.1/$1) 2>/dev/null; }
wait_port() { for _ in $(seq 1 90); do up $1 && return 0; sleep 1; done; fail "port $1 did not start"; }
code() { curl -s -m 15 -o /dev/null -w "%{http_code}" "$1/api/auth/config"; }
fail() { echo; echo "PROBLEM: $1"; echo "Use the local site instead: http://localhost:5173/login"; exit 1; }
tunnel_url() { grep -oE "https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com" cf.log 2>/dev/null | head -1; }

echo "1. Services on this laptop"
new_chain=
up 8545 || { (cd contracts && nohup npx hardhat node > ../hardhat.log 2>&1 &); wait_port 8545; (cd contracts && npx hardhat run scripts/deploy.js --network localhost) || fail "contract deploy"; new_chain=1; }
up 8000 || { (cd ml-service && nohup python -m uvicorn predict_api:app --host 127.0.0.1 --port 8000 > ../ml.log 2>&1 &); wait_port 8000; }
if [ -n "$new_chain" ] && up 5000; then  # backend must reload the new contract address
  taskkill //PID "$(netstat -ano | grep ':5000 .*LISTENING' | head -1 | awk '{print $NF}')" //F >/dev/null; sleep 2; fi
up 5000 || { (cd backend && nohup node server.js > ../backend-run.log 2> ../backend-run.err &); wait_port 5000; }
up 5173 || { (cd frontend && nohup npm run dev > ../frontend-run.log 2>&1 &); wait_port 5173; }
echo "   all running. Local site: http://localhost:5173/login"

echo "2. Public site"
if [ "$(code $SITE)" = 200 ]; then echo; echo "READY: $SITE/login"; exit 0; fi
T=$(tunnel_url)
if [ -z "$T" ] || [ "$(code "$T")" != 200 ]; then
  echo "   making a new tunnel (can take 3 minutes)"
  taskkill //IM cloudflared.exe //F >/dev/null 2>&1; sleep 2
  (nohup tools/cloudflared.exe tunnel --url http://localhost:5000 --no-autoupdate > cf.log 2>&1 &)
  ok=
  for i in $(seq 1 36); do
    sleep 5; T=$(tunnel_url); [ -n "$T" ] || continue
    # ask a public DNS over HTTPS first, so this laptop does not cache "not found"
    curl -s -m 8 "https://dns.google/resolve?name=${T#https://}&type=A" | grep -q '"Status":0' && [ "$(code "$T")" = 200 ] && { ok=1; break; }
  done
  [ -n "$ok" ] || fail "the free tunnel did not come up"
fi
echo "   connecting the site to $T"
python -c "import json,sys;p='frontend/vercel.json';j=json.load(open(p));j['rewrites'][0]['destination']=sys.argv[1]+'/api/:path*';json.dump(j,open(p,'w'),indent=2)" "$T"
ENVS=$(grep -E '^VITE_' frontend/.env.local | tr -d '\r' | sed 's/^/--build-env /' | tr '\n' ' ')
(cd frontend && vercel deploy --prod --yes $ENVS >/dev/null 2>&1) || fail "Vercel deploy"
sleep 5
[ "$(code $SITE)" = 200 ] || fail "site still not reachable"
echo; echo "READY: $SITE/login"
