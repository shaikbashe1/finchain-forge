@echo off
REM FinChain Forge 2K26 - Windows launcher. Opens one window per service.
setlocal
cd /d "%~dp0"
echo === FinChain Forge 2K26 ===

if not exist node_modules (
  echo Installing Node dependencies...
  call npm install --no-audit --no-fund || exit /b 1
)
python -c "import sklearn, shap, fastapi, uvicorn, joblib, pandas" 2>nul || (
  echo Installing Python dependencies...
  python -m pip install -r ml-service\requirements.txt || exit /b 1
)
if not exist ml-service\model.joblib (
  echo Training model...
  pushd ml-service & python train_model.py & popd
)
if not exist ipfs_storage mkdir ipfs_storage

echo [1/5] Hardhat blockchain node
start "Hardhat node" cmd /k "cd contracts && npx hardhat node"
timeout /t 7 /nobreak >nul

echo [2/5] Deploying smart contract
pushd contracts & call npx hardhat run scripts/deploy.js --network localhost & popd

echo [3/5] ML service (port 8000)
start "ML service" cmd /k "cd ml-service && python -m uvicorn predict_api:app --host 0.0.0.0 --port 8000"
timeout /t 6 /nobreak >nul

echo [4/5] Backend (port 5000)
start "Backend" cmd /k "cd backend && node server.js"
timeout /t 5 /nobreak >nul

echo [5/5] Frontend (port 5173)
start "Frontend" cmd /k "cd frontend && npm run dev"

echo.
echo Open http://localhost:5173
echo   Borrower: Aadhaar XXXX-XXXX-2685 + PAN QAHFT1769V
echo   Lender:   lender@demo.finchain.io / Lender@123
echo   Admin:    admin@demo.finchain.io  / Admin@123
echo   Auditor:  auditor@demo.finchain.io / Auditor@123
echo Close the service windows to stop everything.
endlocal
