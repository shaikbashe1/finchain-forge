// Minimal dependency-free PDF writer + demo document builders (Aadhaar card, salary slip, loan agreement)
const inr = (n) => "Rs. " + Number(n ?? 0).toLocaleString("en-IN");

function makePdf(title, lines) {
  const esc = (s) => String(s).replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  let stream = `BT /F2 18 Tf 50 800 Td (${esc(title)}) Tj ET\n`;
  stream += `BT /F1 9 Tf 50 782 Td (HACKATHON DEMO - synthetic data only. Not a real document.) Tj ET\n0.7 w 50 776 m 545 776 l S\n`;
  let y = 752;
  for (const l of lines.slice(0, 44)) { stream += `BT /F1 11 Tf 50 ${y} Td (${esc(l)}) Tj ET\n`; y -= 16; }
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

function aadhaarPdf(m) {
  return makePdf("Demo Aadhaar Card (Synthetic)", [
    `Name           : ${m.full_name}`, `Member ID      : ${m.member_id}`, `Gender         : ${m.gender}`,
    `Date of Birth  : ${m.date_of_birth}`, `Aadhaar (mask) : ${m.masked_aadhaar}`, `PAN (mask)     : ${m.masked_pan}`,
    `City / State   : ${m.city}, ${m.state}`, `Phone          : ${m.phone}`, "",
    "This is a synthetic demo identity document generated for FinChain Forge 2K26.",
  ]);
}
function salaryPdf(m) {
  const monthly = m.monthly_income;
  const basic = Math.round(monthly * 0.5), hra = Math.round(monthly * 0.2), other = monthly - basic - hra;
  return makePdf("Demo Salary / Income Slip (Synthetic)", [
    `Employee       : ${m.full_name} (${m.member_id})`, `Employer       : ${m.employer_name}`,
    `Employment     : ${m.employment_type}, ${m.employment_years} yrs`, "",
    `Basic          : ${inr(basic)}`, `HRA            : ${inr(hra)}`, `Other          : ${inr(other)}`,
    `Gross monthly  : ${inr(monthly)}`, `Annual income  : ${inr(m.annual_income)}`, "",
    "Synthetic income proof for demo purposes only.",
  ]);
}
function agreementPdf(a, m) {
  return makePdf("Demo Loan Agreement (Synthetic)", [
    `Application ID : ${a.application_id}`, `Borrower       : ${m.full_name} (${m.member_id})`, `Purpose        : ${a.loan_purpose}`,
    `Requested      : ${inr(a.requested_amount)}`, `Tenure         : ${a.requested_tenure_months} months`, `Interest rate  : ${a.interest_rate ?? "-"}% p.a. (reducing balance)`, `Monthly EMI    : ${inr(a.emi_with_interest || 0)}   Total repayable: ${inr(a.total_repayable || 0)}`,
    `Proposed EMI   : ${inr(a.proposed_emi)} per month`, `Application on : ${a.application_date}`, "",
    "Terms: This agreement is a non-binding demonstration artefact.",
    "Final terms depend on lender approval and on-chain loan state.",
    "Borrower signature : ______________    Lender signature : ______________",
  ]);
}

module.exports = { makePdf, aadhaarPdf, salaryPdf, agreementPdf };
