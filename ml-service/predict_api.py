"""FastAPI prediction service with SHAP explanations. Port 8000."""
import json, os
from typing import Dict, List

import joblib
import numpy as np
import pandas as pd
import shap
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(HERE, "model.joblib")
INFO_PATH = os.path.join(HERE, "model_info.json")
FEATURES = [
    "annual_income", "employment_years", "existing_emi", "emi_to_income_ratio",
    "loan_to_income_ratio", "disposable_after_emi", "cibil_score", "past_defaults",
    "debt_to_income_ratio", "credit_utilization", "avg_6m_balance", "savings_rate_6m",
    "bounced_cheques_6m", "requested_amount", "requested_tenure_months",
]
DISCLAIMER = "Demo model — not a real credit decision"

if not os.path.exists(MODEL_PATH):
    import train_model
    train_model.main()

model = joblib.load(MODEL_PATH)
explainer = shap.TreeExplainer(model)
classes: List[str] = list(model.classes_)
HIGH_IDX = classes.index("High")

app = FastAPI(title="FinChain Forge ML Service", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class Applicant(BaseModel):
    annual_income: float
    employment_years: float
    existing_emi: float
    emi_to_income_ratio: float
    loan_to_income_ratio: float
    disposable_after_emi: float
    cibil_score: float
    past_defaults: float
    debt_to_income_ratio: float
    credit_utilization: float
    avg_6m_balance: float
    savings_rate_6m: float
    bounced_cheques_6m: float
    requested_amount: float
    requested_tenure_months: float


def impact_label(c: float) -> str:
    a = abs(c)
    if c > 0:   # raises risk
        return "Very Negative" if a >= 0.10 else "Negative" if a >= 0.03 else "Slightly Negative"
    if c < 0:   # lowers risk
        return "Very Positive" if a >= 0.10 else "Positive" if a >= 0.03 else "Slightly Positive"
    return "Neutral"


def high_class_shap(sv) -> np.ndarray:
    """Return SHAP vector (n_features,) for the High-risk class for one row; handles shap version differences."""
    if isinstance(sv, list):
        return np.asarray(sv[HIGH_IDX])[0]
    arr = np.asarray(sv)
    if arr.ndim == 3:            # (rows, features, classes)
        return arr[0, :, HIGH_IDX]
    return arr[0]


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": True}


@app.post("/predict")
def predict(a: Applicant):
    row = pd.DataFrame([[getattr(a, f) for f in FEATURES]], columns=FEATURES).astype(float)
    proba = model.predict_proba(row)[0]
    idx = int(np.argmax(proba))
    sv = high_class_shap(explainer.shap_values(row))
    # Positive contribution = pushes toward HIGH risk; negative = pushes toward lower risk.
    shap_values: Dict[str, float] = {f: round(float(v), 4) for f, v in zip(FEATURES, sv)}
    ranked = sorted(shap_values.items(), key=lambda kv: -abs(kv[1]))
    top = [{"feature": f, "value": float(row.iloc[0][f]), "impact": impact_label(c), "contribution": c}
           for f, c in ranked[:6]]
    return {
        "risk_level": classes[idx],
        "confidence": round(float(proba[idx]), 4),
        "probabilities": {c: round(float(p), 4) for c, p in zip(classes, proba)},
        "shap_values": shap_values,
        "top_factors": top,
        "shap_note": "Contributions are toward the HIGH-risk class probability: positive raises risk, negative lowers it.",
        "disclaimer": DISCLAIMER,
    }


@app.get("/model-info")
def model_info():
    if not os.path.exists(INFO_PATH):
        raise HTTPException(404, "model_info.json missing - run train_model.py")
    with open(INFO_PATH) as f:
        return json.load(f)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
