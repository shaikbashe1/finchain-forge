// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * FinChain Forge 2K26 - LoanPlatform
 * HACKATHON DEMO. Test ETH on a local Hardhat chain only. No real money.
 * Complete loan lifecycle + tamper-evident event ledger.
 */
contract LoanPlatform {
    enum Status { None, Created, Approved, Rejected, Disbursed, Repaid }

    struct Loan {
        string loanId;
        address borrower;
        uint256 amount;       // principal in demo INR
        uint256 tenure;       // months
        uint256 repaid;       // INR repaid so far
        Status status;
        address approvedBy;
        string rejectReason;
        uint256 createdAt;
    }

    struct LedgerEvent {
        string eventType;
        bytes32 dataHash;
        uint256 timestamp;
        address recorder;
    }

    /// Demo conversion: 1 INR of loan principal == 1 gwei of test ETH when disbursing.
    uint256 public constant WEI_PER_INR = 1 gwei;

    address public owner;
    mapping(address => bool) public lenders;
    mapping(bytes32 => Loan) private loans;
    mapping(bytes32 => LedgerEvent[]) private timelines;
    uint256 public totalLoans;

    event LoanCreated(string loanId, address borrower, uint256 amount);
    event LoanApproved(string loanId, address approvedBy);
    event LoanRejected(string loanId, string reason);
    event LoanDisbursed(string loanId, uint256 amount);
    event RepaymentMade(string loanId, uint256 amount, uint256 remaining);
    event EventRecorded(string loanId, string eventType, bytes32 dataHash);

    modifier onlyLender() {
        require(lenders[msg.sender], "Not authorized");
        _;
    }

    constructor() {
        owner = msg.sender;
        lenders[msg.sender] = true;
    }

    function addLender(address who) external {
        require(msg.sender == owner, "Not authorized");
        lenders[who] = true;
    }

    function _key(string memory loanId) private pure returns (bytes32) {
        return keccak256(bytes(loanId));
    }

    function _loan(string memory loanId) private view returns (Loan storage l) {
        l = loans[_key(loanId)];
        require(l.status != Status.None, "Loan does not exist");
    }

    function createLoan(string calldata loanId, address borrower, uint256 amount, uint256 tenure) external onlyLender {
        require(bytes(loanId).length > 0, "Empty loan id");
        require(borrower != address(0), "Invalid borrower");
        require(amount > 0, "Amount must be > 0");
        require(tenure > 0, "Tenure must be > 0");
        Loan storage l = loans[_key(loanId)];
        require(l.status == Status.None, "Loan already exists");
        l.loanId = loanId;
        l.borrower = borrower;
        l.amount = amount;
        l.tenure = tenure;
        l.status = Status.Created;
        l.createdAt = block.timestamp;
        totalLoans++;
        emit LoanCreated(loanId, borrower, amount);
    }

    function approveLoan(string calldata loanId) external onlyLender {
        Loan storage l = _loan(loanId);
        require(l.status == Status.Created, "Loan not in created state");
        l.status = Status.Approved;
        l.approvedBy = msg.sender;
        emit LoanApproved(loanId, msg.sender);
    }

    function rejectLoan(string calldata loanId, string calldata reason) external onlyLender {
        Loan storage l = _loan(loanId);
        require(l.status == Status.Created, "Loan not in created state");
        require(bytes(reason).length > 0, "Reason required");
        l.status = Status.Rejected;
        l.rejectReason = reason;
        emit LoanRejected(loanId, reason);
    }

    /// Lender sends test ETH (amount * 1 gwei) which is forwarded to the borrower wallet.
    function disburseLoan(string calldata loanId) external payable onlyLender {
        Loan storage l = _loan(loanId);
        require(l.status == Status.Approved, "Loan not approved");
        require(msg.value == l.amount * WEI_PER_INR, "Incorrect test ETH sent");
        l.status = Status.Disbursed;
        (bool ok, ) = payable(l.borrower).call{value: msg.value}("");
        require(ok, "Transfer failed");
        emit LoanDisbursed(loanId, l.amount);
    }

    function makeRepayment(string calldata loanId, uint256 amount) external {
        Loan storage l = _loan(loanId);
        require(msg.sender == l.borrower || lenders[msg.sender], "Not authorized");
        require(l.status == Status.Disbursed, "Loan not disbursed");
        require(amount > 0, "Amount must be > 0");
        require(amount <= l.amount - l.repaid, "Amount exceeds remaining balance");
        l.repaid += amount;
        uint256 remaining = l.amount - l.repaid;
        if (remaining == 0) l.status = Status.Repaid;
        emit RepaymentMade(loanId, amount, remaining);
    }

    /// Append a hash to the tamper-evident ledger of a loan (or any id such as REG-MBR-0501).
    function recordEvent(string calldata loanId, string calldata eventType, bytes32 dataHash) external onlyLender {
        require(bytes(loanId).length > 0, "Empty id");
        timelines[_key(loanId)].push(LedgerEvent(eventType, dataHash, block.timestamp, msg.sender));
        emit EventRecorded(loanId, eventType, dataHash);
    }

    function verifyEvent(string calldata loanId, uint256 eventIndex, bytes32 providedHash) external view returns (bool) {
        LedgerEvent[] storage t = timelines[_key(loanId)];
        require(eventIndex < t.length, "Event index out of range");
        return t[eventIndex].dataHash == providedHash;
    }

    function getLoanDetails(string calldata loanId) external view returns (Loan memory) {
        return _loan(loanId);
    }

    function getLoanTimeline(string calldata loanId) external view returns (LedgerEvent[] memory) {
        return timelines[_key(loanId)];
    }

    function getEventCount(string calldata loanId) external view returns (uint256) {
        return timelines[_key(loanId)].length;
    }
}
