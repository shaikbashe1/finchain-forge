#!/bin/bash
# Start order for the hosted backend. The local chain is in memory, so it is redeployed on every start.
set -e
cd /app
wait_port() { for _ in $(seq 1 90); do (echo > /dev/tcp/127.0.0.1/$1) 2>/dev/null && return 0; sleep 1; done; echo "port $1 did not come up"; exit 1; }
mkdir -p ipfs_storage
(cd contracts && NODE_OPTIONS=--max-old-space-size=160 npx hardhat node > /tmp/chain.log 2>&1) &
wait_port 8545
(cd contracts && npx hardhat run scripts/deploy.js --network localhost)
(cd ml-service && /venv/bin/python -m uvicorn predict_api:app --host 127.0.0.1 --port 8000) &
wait_port 8000
cd backend && exec node --max-old-space-size=160 server.js
