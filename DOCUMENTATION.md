# FinChain Forge 2K26 — ప్రాజెక్ట్ డాక్యుమెంటేషన్

AI + Blockchain స్మార్ట్ లెండింగ్ ప్రోటోటైప్. **డేటా అంతా synthetic, డబ్బు అంతా demo/test.**

- Live: https://finchain-forge-beta.vercel.app/login
- Code: https://github.com/shaikbashe1/finchain-forge

## 1. మొత్తం నిర్మాణం

| భాగం | టెక్నాలజీ | Port | కోడ్ |
|---|---|---|---|
| Frontend | React, Vite, Tailwind | 5173 | [App.jsx](https://github.com/shaikbashe1/finchain-forge/blob/main/frontend/src/App.jsx) |
| Backend API | Node.js, Express | 5000 | [server.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/server.js) |
| Database | SQLite (better-sqlite3) | ఫైల్ | [database.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js) |
| ML service | Python, FastAPI, scikit-learn, SHAP | 8000 | [predict_api.py](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/predict_api.py) |
| Blockchain | Solidity, Hardhat, ethers.js | 8545 | [LoanPlatform.sol](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/contracts/LoanPlatform.sol) |

Browser → Vercel → tunnel → Backend → (SQLite, ML service, Blockchain, File store)

## 2. ML మోడల్

**ఏం వాడాం:** Random Forest Classifier (300 trees). లోన్ రిస్క్‌ను **Low / Medium / High** గా చెబుతుంది. **SHAP** ఏ అంశం ఎంత ప్రభావం చూపిందో చెబుతుంది.

| పని | కోడ్ |
|---|---|
| ట్రైనింగ్ | [train_model.py (line 29)](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/train_model.py#L29-L65) |
| 15 inputs (features) | [train_model.py (line 14)](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/train_model.py#L14-L19) |
| Prediction + SHAP | [predict_api.py (line 79)](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/predict_api.py#L79-L98) |
| Backend నుంచి ML ని పిలవడం | [loans.js (line 44)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/loans.js#L44-L71) |
| స్క్రీన్‌పై వివరణ | [ShapExplanation.jsx](https://github.com/shaikbashe1/finchain-forge/blob/main/frontend/src/components/ShapExplanation.jsx) |
| ట్రైనింగ్ డేటా | [05_loan_applications.csv](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/data/05_loan_applications.csv) |
| ఫలితాల ఫైల్ | [model_info.json](https://github.com/shaikbashe1/finchain-forge/blob/main/ml-service/model_info.json) |

**ట్రైనింగ్ ఎలా చేశాం:** CSV (339 applications) → `annual_income = monthly_income × 12` → 80% train, 20% test → Random Forest (`max_depth=12`, `class_weight="balanced"`) → కొలిచాక మొత్తం డేటాపై మళ్ళీ ట్రైన్ → `model.joblib` గా సేవ్. `gender`, `age` **కావాలనే వాడలేదు** (పక్షపాతం రాకుండా).

**Accuracy:** test **86.76%**, 5-fold cross-validation **86.43%**.
**నిజాయితీగా:** డేటా synthetic, చిన్నది. test లో 8 Low-risk కేసుల్లో 4 మాత్రమే సరిగ్గా గుర్తించింది. ఇది నిజమైన క్రెడిట్ నిర్ణయానికి సరిపోదు.

**ఎక్కువ ప్రభావం చూపేవి:** EMI తర్వాత మిగిలే ఆదాయం (19.7%), EMI-to-income (14.1%), loan-to-income (10.5%), CIBIL (10.1%), debt-to-income (7.8%).

## 3. రిస్క్ & అర్హత లెక్క (ఉదాహరణతో)

రెండు **వేర్వేరు** లెక్కలు ఉన్నాయి:
- **A. అర్హత (ఎంత లోన్ ఇవ్వొచ్చు):** నియమాల ఆధారంగా, ML కాదు. [eligibility.js (line 42)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/eligibility.js#L42-L94)
- **B. రిస్క్ (Low/Medium/High):** ML మోడల్.

చివరి **నిర్ణయం లెండర్/అడ్మిన్‌దే**. ML సూచన మాత్రమే ఇస్తుంది (Low→Approve, Medium→Manual review, High→Reject). [loans.js (line 57)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/loans.js#L57-L63)

### A. అర్హత ఉదాహరణ: MBR-0001, Personal loan ₹2,00,000, 36 నెలలు
ఆదాయం నెలకు ₹81,232 (ఏటా ₹9,74,790), ఖర్చులు ₹28,024, పాత EMI ₹16,570, CIBIL 613, past default 1.

1. **వడ్డీ** = Personal base 15% + CIBIL 600–649 కు 3% = **18%** ([rate & EMI formula](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/eligibility.js#L29-L32))
2. **కట్టగలిగే సామర్థ్యం:** EMI లు ఆదాయంలో 50% మించకూడదు. 40,616 − 16,570 = **₹24,046** ఖాళీ → 18%, 36 నెలల్లో ₹6,65,128 వరకు
3. **క్రెడిట్ ప్రొఫైల్:** CIBIL 613 → 1× ఆదాయం; default ఉన్నందుకు సగం (0.5×); Personal factor 0.5 → 9,74,790 × 0.5 × 0.5 = **₹2,43,697**
4. **Policy గరిష్టం:** ₹3,00,000
5. **అర్హత** = మూడింటిలో చిన్నది, వేలకు కిందికి = **₹2,43,000**. అడిగిన ₹2,00,000 సరిపోతుంది ✅
6. **EMI** = P ÷ ((1 − (1+r)^−n) ÷ r), r = 18/1200, n = 36 → **₹7,230/నెల**; మొత్తం ₹2,60,280; వడ్డీ ₹60,280

అవసరమైన డాక్యుమెంట్లు లేకపోతే పరిమితి `no_doc_limit` కు తగ్గుతుంది. Purpose వారీ నియమాలు: [POLICY table](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/eligibility.js#L16-L29)

### B. ML రిస్క్ ఉదాహరణ: APP-0341 (నిజంగా రన్ చేసిన ఫలితం)
Inputs: CIBIL 613, EMI-to-income 0.31, loan-to-income 0.21, EMI తర్వాత మిగిలేది ₹28,305, past defaults 1, ₹2,00,000 / 24 నెలలు.

**ఫలితం: Medium risk, confidence 83.09%** (Low 8.61%, Medium 83.09%, High 8.30%)

| అంశం | విలువ | SHAP (High risk వైపు) | అర్థం |
|---|---|---|---|
| మిగిలే ఆదాయం | ₹28,305 | −0.122 | రిస్క్ తగ్గించింది |
| EMI-to-income | 0.31 | −0.074 | తగ్గించింది |
| Loan-to-income | 0.21 | −0.059 | తగ్గించింది |
| CIBIL | 613 | +0.046 | పెంచింది |

## 4. Blockchain

**ఏం వాడాం:** **Ethereum-compatible local blockchain (Hardhat)**, **Solidity 0.8.20** smart contract, backend లో **ethers.js**. పబ్లిక్ నెట్‌వర్క్ కాదు, నిజమైన డబ్బు లేదు.

**Blockchain ను "ట్రైన్" చేయరు.** ట్రైనింగ్ ML కు మాత్రమే. Contract ను రాసి, compile చేసి, deploy చేస్తాం.

**రోల్:**
1. లోన్ దశలను కఠిన నియమాలతో నడపడం: Created → Approved/Rejected → Disbursed → Repaid
2. తప్పు పనులను తిరస్కరించడం (అప్రూవ్ కాని లోన్‌కు చెల్లింపు, ఎక్కువ కట్టడం, అనుమతి లేని వ్యక్తి)
3. ప్రతి ఘటన **hash** ను దాచడం. Database లో ఎవరైనా మార్చితే hash సరిపోదు, దొరికిపోతుంది

| పని | కోడ్ |
|---|---|
| Smart contract | [LoanPlatform.sol](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/contracts/LoanPlatform.sol) |
| Disburse / Repay నియమాలు | [LoanPlatform.sol (line 105)](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/contracts/LoanPlatform.sol#L105-L126) |
| Hash రికార్డ్ | [LoanPlatform.sol (line 128)](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/contracts/LoanPlatform.sol#L128-L139) |
| Deploy (import ఇలా) | [deploy.js](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/scripts/deploy.js) |
| Backend కనెక్షన్ (ethers) | [blockchain.js (line 15)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/blockchain.js#L15-L36) |
| Hash రాయడం, verify, tamper demo | [ledger.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/ledger.js) |
| Hashing & canonical records | [integrity.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/integrity.js) |
| Tests (9) | [LoanPlatform.test.js](https://github.com/shaikbashe1/finchain-forge/blob/main/contracts/test/LoanPlatform.test.js) |

**ఎలా import అవుతుంది:** `npx hardhat node` → `npx hardhat run scripts/deploy.js --network localhost` → contract **address + ABI** `backend/contract-config.json` లోకి → backend `new ethers.Contract(address, abi, signer)` తో కనెక్ట్ అవుతుంది.

Demo మార్పిడి: ₹1 = 1 gwei test ETH. Local chain మెమరీలో ఉంటుంది: రీస్టార్ట్ అయితే పోతుంది, రికార్డులు database నుంచి అవసరమైనప్పుడు మళ్ళీ anchor అవుతాయి.

## 5. Database

SQLite ఫైల్ `backend/finchain.db` (GitHub లో ఉండదు). ORM "model" ఫైళ్ళు లేవు; టేబుళ్ళు SQL తో తయారవుతాయి.

| టేబుళ్ళు | ఏం దాస్తాయి | కోడ్ |
|---|---|---|
| members, cibil_scores, transactions, loan_history, loan_applications | CSV నుంచి seed | [database.js (line 34)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L34-L48), [database.js (line 94)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L94-L129) |
| users, documents, repayments, chain_events, activity_log, meta | ప్రధాన టేబుళ్ళు | [database.js (line 70)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L70-L87) |
| loan_tranches | సంవత్సరం వారీ విద్యా లోన్ | [database.js (line 149)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L149-L157) |
| live_captures, face_templates, sms_outbox, pay_requests, wallet_transfers, video_calls | KYC, మెసేజ్‌లు, QR | [database.js (line 159)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L159-L177) |
| lender_partners, payments, profit_shares | లెండర్ భాగస్వామ్యం | [partner.js (line 10)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/partner.js#L10-L18) |
| member_signatures | సంతకాలు | [auth.js (line 425)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/auth.js#L425-L430) |
| revoked_tokens | logout అయిన sessions | [auth.js (line 19)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/middleware/auth.js#L19) |

CSV డేటా: [data/](https://github.com/shaikbashe1/finchain-forge/tree/main/data)

## 6. Decentralized File System (IPFS-style)

**నిజాయితీగా:** ఇది **simulated IPFS**. నిజమైన IPFS network కాదు; ఫైళ్ళు ఒకే సర్వర్‌లోని `ipfs_storage/` ఫోల్డర్‌లో ఉంటాయి. IPFS లోని ముఖ్య ఆలోచన **content addressing** ను అమలు చేశాం.

- ఫైల్ **CID = దాని SHA-256 hash**
- ఒకే ఫైల్ రెండుసార్లు వస్తే ఒకేసారి నిల్వ
- ఫైల్ మారితే hash మారుతుంది, దొరికిపోతుంది
- CID blockchain లో కూడా రికార్డ్ అవుతుంది

**ఎక్కడ వాడాం:** Aadhaar/salary PDFs, loan agreement, fee receipts, KYC photo, company ID, voice sample.

| పని | కోడ్ |
|---|---|
| store / retrieve / verify | [ipfs.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/ipfs.js) |
| Document సేవ్ + blockchain anchor | [documents.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/documents.js) |
| Upload / download API (యాక్సెస్ తనిఖీ) | [ipfs.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/ipfs.js) |
| Upload స్క్రీన్ | [DocumentUpload.jsx](https://github.com/shaikbashe1/finchain-forge/blob/main/frontend/src/components/DocumentUpload.jsx) |

నిజమైన IPFS కావాలంటే `ipfs.js` లోని `store/retrieve` ను Pinata లేదా IPFS node తో మార్చాలి.

## 7. సెక్యూరిటీ

**బయటి providers:** Google **Firebase** (Google sign-in), **Gmail SMTP** (OTP/మెయిల్), బ్రౌజర్ **WebAuthn** (device thumb/PIN). మిగతావి మన కోడ్.

| రక్షణ | కోడ్ |
|---|---|
| Password hashing (bcrypt) | [database.js (line 131)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/database.js#L131-L139) |
| JWT session, httpOnly SameSite=Strict cookie, logout revoke | [auth.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/middleware/auth.js) |
| Role-based access | [auth.js (line 50)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/middleware/auth.js#L50) |
| Staff 2-step (password → email code) | [auth.js (line 358)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/auth.js#L358-L390) |
| 5 తప్పులకు lock, rate limit | [lockout.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/middleware/lockout.js) |
| Security headers, CORS | [server.js (line 28)](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/server.js#L28-L37) |
| RSA-signed credential | [identity.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/identity.js) |
| Google token verification | [firebaseAuth.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/firebaseAuth.js) |
| Face match | [kyc.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/kyc.js) |
| Fraud alerts | [fraud.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/fraud.js) |

**Demo పరిమితులు:** OTP, lockout మెమరీలో ఉంటాయి; payments, SMS sandbox/simulated; thumbprint తనిఖీని cryptographic గా verify చేయం; laptop + free tunnel మీద హోస్టింగ్. Production కు ఇవి మార్చాలి.

## 8. మిగతా ఫీచర్లు

| ఫీచర్ | కోడ్ |
|---|---|
| లెండర్ onboarding, payments, exit/refund | [partner.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/partner.js) |
| Deposit, 10% share, balances | [partner.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/partner.js) |
| Lender/Borrower స్క్రీన్లు | [Partner.jsx](https://github.com/shaikbashe1/finchain-forge/blob/main/frontend/src/components/Partner.jsx) |
| పేమెంట్ ఈమెయిల్స్ | [notify.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/notify.js), [mail.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/services/mail.js) |
| Video KYC, QR | [kyc.js](https://github.com/shaikbashe1/finchain-forge/blob/main/backend/routes/kyc.js) |
| Voice navigation | [VoiceNav.jsx](https://github.com/shaikbashe1/finchain-forge/blob/main/frontend/src/components/VoiceNav.jsx) |

## 9. జడ్జెస్ అడిగే ప్రశ్నలు (చిన్న జవాబులు)

- **ML ఎందుకు, నియమాలు ఎందుకు?** నియమాలు "ఎంత ఇవ్వొచ్చు" చెబుతాయి; ML "ఎంత రిస్క్" చెబుతుంది; మనిషి నిర్ణయిస్తాడు.
- **Blockchain ఎందుకు?** Database రికార్డు తర్వాత మార్చారో లేదో ఎవరైనా తనిఖీ చేయగలరు.
- **డేటా blockchain లో పెడతారా?** లేదు, hash మాత్రమే. వ్యక్తిగత వివరాలు database లోనే.
- **ఇది నిజమైన IPFS / mainnet?** కాదు. Simulated IPFS, local Hardhat chain.
