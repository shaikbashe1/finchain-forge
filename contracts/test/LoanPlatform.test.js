const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LoanPlatform", () => {
  let c, lender, borrower, stranger;
  const ID = "APP-0001";
  const AMOUNT = 100000n;
  const hash = (s) => ethers.keccak256(ethers.toUtf8Bytes(s));

  beforeEach(async () => {
    [lender, borrower, stranger] = await ethers.getSigners();
    c = await (await ethers.getContractFactory("LoanPlatform")).deploy();
    await c.waitForDeployment();
  });

  const fund = (id = ID) => c.disburseLoan(id, { value: AMOUNT * (10n ** 9n) });
  async function toDisbursed() {
    await c.createLoan(ID, borrower.address, AMOUNT, 12);
    await c.approveLoan(ID);
    await fund();
  }

  describe("SUCCESS paths", () => {
    it("runs the full lifecycle: create -> approve -> disburse -> repay in full", async () => {
      await expect(c.createLoan(ID, borrower.address, AMOUNT, 12)).to.emit(c, "LoanCreated").withArgs(ID, borrower.address, AMOUNT);
      await expect(c.approveLoan(ID)).to.emit(c, "LoanApproved").withArgs(ID, lender.address);
      const before = await ethers.provider.getBalance(borrower.address);
      await expect(fund()).to.emit(c, "LoanDisbursed").withArgs(ID, AMOUNT);
      expect((await ethers.provider.getBalance(borrower.address)) - before).to.equal(AMOUNT * 10n ** 9n);
      await expect(c.makeRepayment(ID, 40000n)).to.emit(c, "RepaymentMade").withArgs(ID, 40000n, 60000n);
      await c.connect(borrower).makeRepayment(ID, 60000n);
      const d = await c.getLoanDetails(ID);
      expect(d.repaid).to.equal(AMOUNT);
      expect(d.status).to.equal(5); // Repaid
    });

    it("rejects a loan with a reason", async () => {
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      await expect(c.rejectLoan(ID, "CIBIL too low")).to.emit(c, "LoanRejected").withArgs(ID, "CIBIL too low");
      const d = await c.getLoanDetails(ID);
      expect(d.status).to.equal(3);
      expect(d.rejectReason).to.equal("CIBIL too low");
    });

    it("records events and verifies matching hashes", async () => {
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      const h = hash("application-data");
      await expect(c.recordEvent(ID, "APPLICATION_SUBMITTED", h)).to.emit(c, "EventRecorded").withArgs(ID, "APPLICATION_SUBMITTED", h);
      expect(await c.verifyEvent(ID, 0, h)).to.equal(true);
      const tl = await c.getLoanTimeline(ID);
      expect(tl.length).to.equal(1);
      expect(tl[0].eventType).to.equal("APPLICATION_SUBMITTED");
    });
  });

  describe("FAILURE paths (reverts)", () => {
    it("repaying a loan that is not disbursed reverts 'Loan not disbursed'", async () => {
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      await expect(c.makeRepayment(ID, 1000n)).to.be.revertedWith("Loan not disbursed");
      await c.approveLoan(ID);
      await expect(c.makeRepayment(ID, 1000n)).to.be.revertedWith("Loan not disbursed");
    });

    it("overpaying reverts 'Amount exceeds remaining balance'", async () => {
      await toDisbursed();
      await expect(c.makeRepayment(ID, AMOUNT + 1n)).to.be.revertedWith("Amount exceeds remaining balance");
    });

    it("unauthorized users revert 'Not authorized'", async () => {
      await expect(c.connect(stranger).createLoan(ID, borrower.address, AMOUNT, 12)).to.be.revertedWith("Not authorized");
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      await expect(c.connect(stranger).approveLoan(ID)).to.be.revertedWith("Not authorized");
      await expect(c.connect(stranger).recordEvent(ID, "X", hash("x"))).to.be.revertedWith("Not authorized");
      await c.approveLoan(ID);
      await fund();
      await expect(c.connect(stranger).makeRepayment(ID, 10n)).to.be.revertedWith("Not authorized");
    });

    it("cannot disburse an unapproved loan", async () => {
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      await expect(fund()).to.be.revertedWith("Loan not approved");
    });

    it("unknown loans revert", async () => {
      await expect(c.approveLoan("NOPE")).to.be.revertedWith("Loan does not exist");
    });

    it("a tampered hash fails verification", async () => {
      await c.createLoan(ID, borrower.address, AMOUNT, 12);
      await c.recordEvent(ID, "APPLICATION_SUBMITTED", hash("original"));
      expect(await c.verifyEvent(ID, 0, hash("tampered"))).to.equal(false);
    });
  });
});
