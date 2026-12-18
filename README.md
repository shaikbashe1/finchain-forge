# FinChain Forge 2K26 — Smart Lending Platform

> AI-powered, blockchain-anchored lending and financial-trust platform built for the **FinChain Forge 2K26** hackathon at LBRCE, Mylavaram.
>
> **HACKATHON DEMO — all data is synthetic.** No real identities, financial records or transactions. AI risk scores are for demonstration only, not real credit decisions. All "money" is test ETH on a local Hardhat chain.

**Repository:** https://github.com/shaikbashe1/finchain-forge

**One-line setup:**

```bash
git clone https://github.com/shaikbashe1/finchain-forge.git && cd finchain-forge && bash start.sh
```

(`start.sh` installs dependencies, trains the model on first run, starts every service and prints the URLs. On Windows without Git Bash use `start.bat`.)

**Team members:** _(fill in)_

| Name | Role |
|------|------|
|      |      |

---

## Test credentials

| Role | Login | Password / PAN |
|------|-------|----------------|
| Borrower (MBR-0001) | Aadhaar `XXXX-XXXX-2685` | PAN `QAHFT1769V` |
| Lender | `lender@demo.finchain.io` | `Lender@123` |
| Admin | `admin@demo.finchain.io` | `Admin@123` |
| Auditor | `auditor@demo.finchain.io` | `Auditor@123` |

The login page also has quick-login buttons. Any of the 500 dataset members can log in with their masked Aadhaar + PAN from `data/01_members.csv`, and **Register New Borrower** creates a fresh member (MBR-0501, …) and shows the generated demo credentials.

URLs: Frontend http://localhost:5173 · Backend http://localhost:5000 · ML API http://localhost:8000 (`/docs` for Swagger) · Hardhat RPC http://localhost:8545

---

## Sign-in, KYC, payments and video (added in the latest version)

| Feature | How it works | Needs keys? |
|---|---|---|
| **Sign in** | Aadhaar + PAN → one-time code **emailed to your Gmail** → optional face check. 8-hour session in an httpOnly cookie. | Optional: Gmail App password (otherwise the code is shown on screen) |
| **Sign up** | Profile + Gmail + mobile → code emailed to the Gmail → account (the mobile is only used for loan-credit SMS), RSA-signed credential, on-chain registration hash | Optional: Gmail App password |
| **Staff sign-in** | Lender, admin and auditor enter their password, then a 6-digit code is **emailed to their Gmail** (SMTP/App password in `backend/.env`; simulated and shown on screen if not set). | Optional: Gmail App password |
| **Google sign-in** | "Continue with Google" works for sign-in and sign-up (prefills the form). Real Google popup via Firebase when configured, otherwise a labelled demo chooser. Google still needs the OTP step. | Optional: Firebase |
| **Live capture** | Camera photo (stored on simulated IPFS) + GPS. Distance to the registered city decides *address verified*. Data is reusable later. | No |
| **Face recognition** | Runs in the browser (face-api); only a 128-number template is stored, never a second photo. Enrolled members get a face step after the OTP (can be skipped unless `FACE_LOGIN=required`). Delete from the dashboard. | No |
| **Scan & pay** | Lender shows a QR for a loan amount, borrower scans it (camera, image or pasted code) and pays through the smart contract. Codes are single-use and expire in 15 min. | No |
| **"Credited" SMS** | When a loan is disbursed the **borrower's** mobile gets "Rs.X credited to your wallet…". After a QR payment the lender's mobile gets "Rs.X credited…". Capped at 10 (`SMS_FREE_QUOTA`). Shown in the in-app **SMS inbox**; sent for real only if Twilio keys are set. | Optional: Twilio |
| **Video KYC** | Lender/admin starts a Jitsi Meet call per application, the borrower joins, the officer records a note and marks it complete. **A new application cannot be approved until then.** | No |

Why not Firebase for the "credited" message? Firebase's free SMS only delivers phone-verification codes, not custom text, so credit alerts use a separate provider (Twilio) or the simulated inbox. See `.env.example` for every optional setting.

Tests: `node scripts/smoke-test.js`, `node scripts/staged-test.js` and `node scripts/kyc-test.js` (sign-up OTP, Google, live capture, face login, video gate, QR pay, SMS quota).

## Tech stack (everything is free, no API keys)

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Vite, Tailwind CSS, React Router, Recharts, Ethers.js |
| Backend | Node.js, Express, better-sqlite3, JWT, bcrypt (bcryptjs), multer, Node `crypto` (RSA) |
| AI / ML | Python, FastAPI, scikit-learn `RandomForestClassifier`, SHAP `TreeExplainer`, joblib, pandas |
| Blockchain | Solidity 0.8.20, Hardhat (local network), Ethers.js v6 |
| Document storage | Simulated IPFS: content-addressed store, CID = SHA-256 of file bytes |
| Database | SQLite (zero setup) seeded from the 5 CSV datasets |
| Identity | JWT + bcrypt + RSA-2048/SHA-256 signed verifiable credentials |

## Architecture

```
                         ┌──────────────────────────────────────────┐
                         │        React + Tailwind frontend         │
                         │ Borrower · Lender · Admin · Auditor UIs  │
                         └───────┬───────────────────────┬──────────┘
                      REST /api  │ (Vite proxy)          │ ethers.js (independent
                                 ▼                       │  read of the chain)
 ┌──────────────────────────────────────────────┐        │
 │            Express backend  :5000            │        │
 │  routes: auth · loans · blockchain · ipfs    │        │
 │  services: identity(RSA) · integrity(SHA-256 │        │
 │            hash chain) · ledger · documents  │        │
 └───┬───────────────┬──────────────┬───────────┘        │
     │ SQL           │ HTTP         │ ethers.js          │
     ▼               ▼              ▼                    ▼
┌──────────┐  ┌──────────────┐  ┌───────────────────────────────┐
│ SQLite   │  │ FastAPI :8000│  │ Hardhat node :8545            │
│ 500      │  │ RandomForest │  │  LoanPlatform.sol             │
│ members, │  │ + SHAP       │  │  createLoan/approve/reject/   │
│ CIBIL,   │  │ /predict     │  │  disburse/repay + hash ledger │
│ txns,    │  │ /model-info  │  └───────────────────────────────┘
│ loans    │  └──────────────┘
└──────────┘        ┌────────────────────────────────┐
                    │ ipfs_storage/  (CID = SHA-256) │
                    └────────────────────────────────┘
```

### How the pieces fit

1. **Identity** — Borrowers log in with masked Aadhaar + PAN. The backend checks formats, existence, that both belong to the same member, **duplicate Aadhaar (14 pairs in the dataset are flagged as fraud and blocked)**, and age ≥ 18. A verified login yields a JWT (with a `role` claim) and an RSA-signed credential that anyone can re-verify at `POST /api/auth/verify-credential`.
2. **Loan application** — Features are derived from the member's profile, CIBIL record and 6-month transactions, sent to the ML service, and the result (risk level, probabilities, SHAP values) is stored. The application hash, the risk-score hash and the stored loan-agreement PDF (CID) are written on-chain.
3. **Lender decision** — Approve (optionally with a reduced amount) or reject (mandatory reason). The contract state changes (`createLoan` → `approveLoan`/`rejectLoan` → `disburseLoan` → `makeRepayment`) and every step records a hash event.
4. **Tamper detection** — For each event the backend rebuilds the canonical record from the **current database row**, re-hashes it and compares it with the hash stored **on-chain**. A mismatch shows a red `TAMPERED`; a match is a green `Verified`.

## AI model

* **Algorithm:** `RandomForestClassifier` (300 trees, balanced class weights) trained on `05_loan_applications.csv` (339 rows). Target: `risk_level` (Low / Medium / High).
* **Features (15):** `annual_income`, `employment_years`, `existing_emi`, `emi_to_income_ratio`, `loan_to_income_ratio`, `disposable_after_emi`, `cibil_score`, `past_defaults`, `debt_to_income_ratio`, `credit_utilization`, `avg_6m_balance`, `savings_rate_6m`, `bounced_cheques_6m`, `requested_amount`, `requested_tenure_months`.
* **Excluded on purpose:** `gender` and `age` (protected attributes). Verification flags and employment type are also not model inputs.
* **Accuracy:** ≈ 87 % on a stratified 20 % hold-out (5-fold CV ≈ 86 %). Run `python ml-service/train_model.py` for the exact confusion matrix and classification report — expect weaker recall on the small **Low** class.
* **What SHAP shows:** For each prediction the `TreeExplainer` returns per-feature contributions toward the **High-risk** probability. Red bars raise risk, green bars lower it. The lender and borrower both see them, and they pre-fill suggested rejection reasons.
* **Endpoints:** `POST /predict`, `GET /model-info`, `GET /health` on port 8000.

## Smart contract (`contracts/contracts/LoanPlatform.sol`)

Functions: `createLoan`, `approveLoan`, `rejectLoan(reason)`, `disburseLoan` (payable — forwards test ETH to the borrower wallet), `makeRepayment`, `recordEvent`, `verifyEvent`, `getLoanDetails`, `getLoanTimeline`. Events: `LoanCreated`, `LoanApproved`, `LoanRejected`, `LoanDisbursed`, `RepaymentMade`, `EventRecorded`.

Tests (`cd contracts && npx hardhat test`, 9 passing) cover both sides:

| Success | Failure (reverts) |
|---------|-------------------|
| create → approve → disburse → repay in full | `revert("Loan not disbursed")` repaying an unapproved/undisbursed loan |
| reject with reason | `revert("Amount exceeds remaining balance")` overpaying |
| record + verify event hash | `revert("Not authorized")` for a non-lender / non-borrower |

The lender dashboard has **Simulate Repayment** and **Simulate Failed Repayment** buttons that call the real contract (failures use `staticCall`, so the revert reason is shown with no state change).

`contracts/scripts/deploy.js` is the **only** thing that deploys; it writes `{contractAddress, abi}` to `backend/contract-config.json`, which the backend reads at startup.

## Manual setup (alternative to `start.sh`)

```bash
npm install                                   # root workspace: frontend + backend + contracts
pip install -r ml-service/requirements.txt
cd contracts && npx hardhat compile && cd ..
cd ml-service && python train_model.py && cd ..
```

Then in separate terminals:

```bash
cd contracts   && npx hardhat node
cd contracts   && npx hardhat run scripts/deploy.js --network localhost
cd ml-service  && python -m uvicorn predict_api:app --host 0.0.0.0 --port 8000
cd backend     && node server.js
cd frontend    && npm run dev
```

> If you restart the Hardhat node, re-run `deploy.js` and restart the backend: a fresh chain has no contract or events. The backend detects the new contract address and re-anchors records lazily.

`node scripts/smoke-test.js` runs an end-to-end API check against the running stack.

## Datasets

`data/` holds the five CSVs (`01_members` … `05_loan_applications`); copies live in `backend/data` (seeded into SQLite on first start) and `ml-service/data` (training). `demo_documents/` has sample Aadhaar / salary / agreement PDFs. The backend also generates documents on the fly and stores them on the simulated IPFS (identical content ⇒ identical CID, demonstrating content addressing). To reseed, delete `backend/finchain.db`.

Dataset applications flagged `MANUAL_REVIEW` start as **PENDING** so the lender has a queue to work; the rest keep their historic decision.

## Screenshots

_Placeholders — add screenshots before submission._

| Login | Borrower dashboard | AI + SHAP |
|-------|--------------------|-----------|
| _(img)_ | _(img)_ | _(img)_ |

| Lender review | Blockchain timeline | Tamper detection |
|---------------|---------------------|------------------|
| _(img)_ | _(img)_ | _(img)_ |

## Known limitations

* Prototype, not production: demo JWT secret, no rate limiting, no HTTPS, open CORS.
* The backend signs all contract calls with Hardhat account[0] (the "lender"); borrower wallets are generated addresses with no private keys held, so borrower repayments are relayed by the backend after the API authorises them.
* The Hardhat chain is in-memory — restarting it wipes on-chain state (the backend re-anchors from SQLite).
* "IPFS" is a local content-addressed directory, not a real IPFS network (no pinning/replication). Files are unencrypted.
* The dataset is small (339 applications) and class-imbalanced (few Low-risk rows); the model is demonstrative. New borrowers have no transaction history, which the model treats as thin-file risk.
* Tamper detection proves that a record differs from what was anchored; it can't restore the original data.
* Aadhaar/PAN are masked synthetic values; "verification" is a rule check against the synthetic registry.

## Disclaimer

All names, IDs, documents and financial figures are synthetically generated for a hackathon. No real Aadhaar, PAN, bank account or credit record is used, and no real money moves. The AI model is a demonstration and must not be used for real credit decisions.

> **SMS policy:** SMS is used only for "amount credited" alerts (max 10). Every sign-in / sign-up code goes by email.
