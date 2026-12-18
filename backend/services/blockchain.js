// Ethers.js connection to the already-deployed LoanPlatform contract (deployed by contracts/scripts/deploy.js)
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8545";
const CONFIG = path.join(__dirname, "..", "contract-config.json");
const WEI_PER_INR = 10n ** 9n;
const STATUS = ["None", "Created", "Approved", "Rejected", "Disbursed", "Repaid"];

const state = { ready: false, error: "Not initialised", provider: null, signer: null, contract: null, address: null, abi: null, chainId: null };
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

async function init() {
  try {
    if (!fs.existsSync(CONFIG)) throw new Error("backend/contract-config.json not found - run `npx hardhat run scripts/deploy.js --network localhost` in /contracts");
    const { contractAddress, abi } = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: false });
    const code = await provider.getCode(contractAddress);
    if (code === "0x") throw new Error(`No contract at ${contractAddress} - Hardhat node restarted? re-run deploy.js`);
    const signer = await provider.getSigner(0); // Hardhat pre-funded account[0] = lender signer
    Object.assign(state, {
      ready: true, error: null, provider, signer, address: contractAddress, abi,
      contract: new ethers.Contract(contractAddress, abi, signer),
      chainId: Number((await provider.getNetwork()).chainId),
    });
    console.log(`[chain] Connected to LoanPlatform ${contractAddress} (chain ${state.chainId}); lender ${await signer.getAddress()}`);
  } catch (e) {
    state.ready = false; state.error = e.message;
    console.warn("[chain] NOT CONNECTED:", e.message);
  }
  return state.ready;
}

const need = () => { if (!state.ready) throw Object.assign(new Error("Blockchain not connected: " + state.error), { status: 503 }); };

function revertReason(e) {
  return e?.reason || e?.revert?.args?.[0]
    || /reverted with reason string '([^']+)'/.exec(e?.message || "")?.[1]
    || /execution reverted: ([^"\\]+)/.exec(e?.message || "")?.[1]
    || e?.shortMessage || String(e?.message || e).slice(0, 160);
}

async function tx(fn) {
  const t = await fn();
  const r = await t.wait();
  const block = await state.provider.getBlock(r.blockNumber);
  return { txHash: r.hash, blockNumber: r.blockNumber, timestamp: block.timestamp, gasUsed: r.gasUsed.toString() };
}

const getLoan = async (key) => {
  need();
  try {
    const l = await state.contract.getLoanDetails(key);
    return { loanId: l.loanId, borrower: l.borrower, amount: Number(l.amount), tenure: Number(l.tenure), repaid: Number(l.repaid),
      remaining: Number(l.amount - l.repaid), status: STATUS[Number(l.status)], approvedBy: l.approvedBy, rejectReason: l.rejectReason, createdAt: Number(l.createdAt) };
  } catch (e) { if (/does not exist/.test(revertReason(e))) return null; throw e; }
};

/** Make the on-chain loan exist and match the DB lifecycle state. */
const syncLoan = (app, borrowerWallet) => serial(async () => {
  need();
  let l = await getLoan(app.application_id);
  const amount = BigInt(app.approved_amount || app.requested_amount);
  if (!l) {
    await tx(() => state.contract.createLoan(app.application_id, borrowerWallet, amount, BigInt(app.requested_tenure_months)));
    l = await getLoan(app.application_id);
  }
  const approvedish = ["APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED", "REPAID"].includes(app.status);
  if (l.status === "Created" && approvedish) await tx(() => state.contract.approveLoan(app.application_id));
  if (l.status === "Created" && app.status === "REJECTED") await tx(() => state.contract.rejectLoan(app.application_id, app.decision_reason || "Rejected"));
  return getLoan(app.application_id);
});

const approve = (id) => serial(async () => { need(); return tx(() => state.contract.approveLoan(id)); });
const reject = (id, reason) => serial(async () => { need(); return tx(() => state.contract.rejectLoan(id, reason)); });
const disburse = (id, amountInr) => serial(async () => { need(); return tx(() => state.contract.disburseLoan(id, { value: BigInt(amountInr) * WEI_PER_INR })); });
const repay = (id, amountInr) => serial(async () => { need(); return tx(() => state.contract.makeRepayment(id, BigInt(amountInr))); });

/** Append a hash event; returns its on-chain index + tx info. */
const recordEvent = (key, type, hash32) => serial(async () => {
  need();
  const idx = Number(await state.contract.getEventCount(key));
  const r = await tx(() => state.contract.recordEvent(key, type, hash32));
  return { idx, ...r };
});

const getTimeline = async (key) => {
  need();
  const t = await state.contract.getLoanTimeline(key);
  return t.map((e, i) => ({ idx: i, eventType: e.eventType, dataHash: e.dataHash, timestamp: Number(e.timestamp), recorder: e.recorder }));
};

/** Demonstrate contract reverts WITHOUT sending state-changing transactions (staticCall). */
async function demonstrateRevert(kind, appId) {
  need();
  const expected = { not_disbursed: "Loan not disbursed", overpay: "Amount exceeds remaining balance", unauthorized: "Not authorized" }[kind];
  if (!expected) throw Object.assign(new Error("Unknown failure kind"), { status: 400 });
  let loanKey = appId, attempt, signerNote = "lender (account[0])";
  if (kind === "not_disbursed" || kind === "unauthorized") {
    // Throwaway on-chain loan so real loans are never touched.
    loanKey = `DEMO-REVERT-${Date.now()}`;
    await serial(async () => {
      await tx(() => state.contract.createLoan(loanKey, ethers.Wallet.createRandom().address, 50000n, 12n));
      await tx(() => state.contract.approveLoan(loanKey));
    });
  }
  let contract = state.contract;
  if (kind === "unauthorized") { contract = state.contract.connect(await state.provider.getSigner(7)); signerNote = "stranger (account[7], not a lender/borrower)"; }
  if (kind === "overpay") {
    const l = await getLoan(appId);
    if (!l || l.status !== "Disbursed") throw Object.assign(new Error("Pick a DISBURSED loan to demonstrate the overpayment revert"), { status: 400 });
    attempt = BigInt(l.remaining) + 1n;
  } else attempt = 1000n;
  try {
    await contract.makeRepayment.staticCall(loanKey, attempt);
    return { kind, loanKey, expected, reverted: false, reason: null, signer: signerNote, attemptedAmount: Number(attempt) };
  } catch (e) {
    return { kind, loanKey, expected, reverted: true, reason: revertReason(e), signer: signerNote, attemptedAmount: Number(attempt), stateChanged: false };
  }
}

async function status() {
  if (!state.ready) return { connected: false, error: state.error };
  return { connected: true, contractAddress: state.address, chainId: state.chainId, blockNumber: await state.provider.getBlockNumber(),
    lender: await state.signer.getAddress(), totalLoans: Number(await state.contract.totalLoans()), rpc: RPC_URL };
}

module.exports = { init, state, status, syncLoan, approve, reject, disburse, repay, recordEvent, getTimeline, getLoan, demonstrateRevert, revertReason, isReady: () => state.ready };
