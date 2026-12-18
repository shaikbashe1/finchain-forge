"""Train a RandomForest risk classifier on 05_loan_applications.csv.
Gender and age are deliberately excluded (protected attributes)."""
import json, os
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import train_test_split, cross_val_score

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data", "05_loan_applications.csv")

FEATURES = [
    "annual_income", "employment_years", "existing_emi", "emi_to_income_ratio",
    "loan_to_income_ratio", "disposable_after_emi", "cibil_score", "past_defaults",
    "debt_to_income_ratio", "credit_utilization", "avg_6m_balance", "savings_rate_6m",
    "bounced_cheques_6m", "requested_amount", "requested_tenure_months",
]
CLASSES = ["Low", "Medium", "High"]


def load():
    df = pd.read_csv(DATA)
    df["annual_income"] = df["monthly_income"] * 12
    return df


def main():
    df = load()
    X = df[FEATURES].astype(float)
    y = df["risk_level"]
    print(f"Loaded {len(df)} applications. Class balance:\n{y.value_counts()}\n")

    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
    model = RandomForestClassifier(n_estimators=300, max_depth=12, min_samples_leaf=2,
                                   class_weight="balanced", random_state=42, n_jobs=-1)
    model.fit(X_tr, y_tr)
    pred = model.predict(X_te)
    acc = accuracy_score(y_te, pred)
    cv = cross_val_score(model, X, y, cv=5)
    print(f"Test accuracy: {acc:.4f}")
    print(f"5-fold CV accuracy: {cv.mean():.4f} (+/- {cv.std():.4f})\n")
    print("Confusion matrix (rows=true, cols=pred, order Low/Medium/High):")
    cm = confusion_matrix(y_te, pred, labels=CLASSES)
    print(cm, "\n")
    print(classification_report(y_te, pred, labels=CLASSES, zero_division=0))

    # Refit on all data for serving
    model.fit(X, y)
    imp = dict(sorted(zip(FEATURES, map(float, model.feature_importances_)), key=lambda kv: -kv[1]))
    joblib.dump(model, os.path.join(HERE, "model.joblib"))
    info = {
        "model": "RandomForestClassifier", "n_estimators": 300, "features": FEATURES,
        "excluded_protected_attributes": ["gender", "age"],
        "training_rows": int(len(df)), "test_accuracy": round(float(acc), 4),
        "cv_accuracy_mean": round(float(cv.mean()), 4), "cv_accuracy_std": round(float(cv.std()), 4),
        "confusion_matrix": {"labels": CLASSES, "matrix": cm.tolist()},
        "feature_importance": imp,
        "disclaimer": "Demo model - trained on synthetic data, not a real credit decision",
    }
    with open(os.path.join(HERE, "model_info.json"), "w") as f:
        json.dump(info, f, indent=2)
    print("Top features:", list(imp.items())[:5])
    print("Saved model.joblib and model_info.json")


if __name__ == "__main__":
    main()
