#!/bin/bash
# FinChain Forge 2K26 - start every service with one command.
# Usage: bash start.sh        (first run installs dependencies + trains the model)
set -u
cd "$(dirname "$0")"
PIDS=()
cleanup() { echo; echo "Stopping all services..."; for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; exit 0; }
trap cleanup INT TERM

PY=""
for c in python3 python py; do if command -v "$c" >/dev/null 2>&1 && "$c" -c "import sys" >/dev/null 2>&1; then PY=$c; break; fi; done
[ -n "$PY" ] || { echo "Python 3 not found - install it from python.org"; exit 1; }
wait_port() { for _ in $(seq 1 60); do (echo > /dev/tcp/127.0.0.1/$1) 2>/dev/null && return 0; sleep 1; done; echo "Port $1 did not come up"; return 1; }

echo "=== FinChain Forge 2K26 — Starting All Services ==="

# Step 0: one-time setup
[ -d node_modules ] || { echo "[0/5] Installing Node dependencies..."; npm install --no-audit --no-fund || exit 1; }
$PY -c "import sklearn, shap, fastapi, uvicorn, joblib, pandas" 2>/dev/null || { echo "[0/5] Installing Python dependencies..."; $PY -m pip install -r ml-service/requirements.txt || exit 1; }
[ -f ml-service/model.joblib ] || { echo "[0/5] Training the Random Forest model..."; (cd ml-service && $PY train_model.py) || exit 1; }
mkdir -p ipfs_storage

# Step 1: local blockchain
echo "[1/5] Starting Hardhat blockchain node..."
(cd contracts && npx hardhat node > ../hardhat.log 2>&1) &
PIDS+=($!)
wait_port 8545 || exit 1

# Step 2: deploy contract -> backend/contract-config.json
echo "[2/5] Deploying smart contract..."
(cd contracts && npx hardhat run scripts/deploy.js --network localhost) || exit 1

# Step 3: ML service
echo "[3/5] Starting AI/ML prediction service..."
(cd ml-service && $PY -m uvicorn predict_api:app --host 0.0.0.0 --port 8000 > ../ml.log 2>&1) &
PIDS+=($!)
wait_port 8000 || exit 1

# Step 4: backend
echo "[4/5] Starting backend server..."
(cd backend && node server.js) &
PIDS+=($!)
wait_port 5000 || exit 1

# Step 5: frontend
echo "[5/5] Starting frontend..."
(cd frontend && npm run dev) &
PIDS+=($!)

echo ""
echo "=== ALL SERVICES RUNNING ==="
echo "Frontend:   http://localhost:5173"
echo "Backend:    http://localhost:5000"
echo "ML API:     http://localhost:8000"
echo "Hardhat:    http://localhost:8545"
echo ""
echo "Test Credentials:"
echo "  Borrower: Aadhaar XXXX-XXXX-2685 + PAN QAHFT1769V"
echo "  Lender:   lender@demo.finchain.io / Lender@123"
echo "  Admin:    admin@demo.finchain.io / Admin@123"
echo "  Auditor:  auditor@demo.finchain.io / Auditor@123"
echo ""
echo "Press Ctrl+C to stop all services"
wait
