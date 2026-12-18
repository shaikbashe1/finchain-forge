# Whole backend in one free container: Hardhat chain + ML service + API
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund
RUN python3 -m venv /venv && /venv/bin/pip install --no-cache-dir -r ml-service/requirements.txt
RUN cd ml-service && /venv/bin/python train_model.py
RUN cd contracts && npx hardhat compile
CMD ["bash", "scripts/cloud-start.sh"]
