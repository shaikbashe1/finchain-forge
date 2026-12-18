// Deploys LoanPlatform to the running Hardhat node and writes ../backend/contract-config.json
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  await hre.run("compile");
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with lender account:", deployer.address);
  const Factory = await hre.ethers.getContractFactory("LoanPlatform");
  const contract = await Factory.deploy();
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();
  const artifact = await hre.artifacts.readArtifact("LoanPlatform");
  const out = path.join(__dirname, "..", "..", "backend", "contract-config.json");
  fs.writeFileSync(out, JSON.stringify({ contractAddress, abi: artifact.abi }, null, 2));
  console.log("LoanPlatform deployed to:", contractAddress);
  console.log("Saved address + ABI to", out);
}

main().catch((e) => { console.error(e); process.exit(1); });
