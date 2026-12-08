import random
from datetime import date, timedelta
from typing import Any, Dict, List
import polars as pl
from app.services.ingestion import save_dataset_parquet, profile_dataframe


def generate_synthetic_banking_datasets() -> Dict[str, Any]:
    """
    Generate clearly labeled SYNTHETIC banking & financial datasets:
    1. banking_branches_synthetic
    2. banking_loans_synthetic
    3. banking_deposits_synthetic
    4. banking_transactions_synthetic
    """
    random.seed(42)

    branches = [
        {"branch_id": "BR01", "branch_name": "Downtown Flagship", "region": "North", "manager": "Elena Vance"},
        {"branch_id": "BR02", "branch_name": "Midtown Corporate", "region": "North", "manager": "Marcus Chen"},
        {"branch_id": "BR03", "branch_name": "Harbor Commercial", "region": "East", "manager": "Sofia Alvarez"},
        {"branch_id": "BR04", "branch_name": "Westside Retail", "region": "West", "manager": "David Kim"},
        {"branch_id": "BR05", "branch_name": "Tech Park Hub", "region": "West", "manager": "Priya Patel"},
        {"branch_id": "BR06", "branch_name": "Southgate Financial", "region": "South", "manager": "Lucas Meyer"},
    ]

    segments = ["Retail", "SME", "Corporate", "Wealth"]
    loan_types = ["Mortgage", "Commercial", "Auto", "Personal", "Working Capital"]
    months = [f"2026-{m:02d}" for m in range(1, 13)]

    loans = []
    for idx in range(1, 301):
        br = random.choice(branches)
        seg = random.choice(segments)
        l_type = random.choice(loan_types)
        principal = round(random.uniform(15000, 850000), 2)
        rate = round(random.uniform(4.2, 11.5), 2)
        dpd = random.choices([0, 15, 45, 95, 130], weights=[78, 10, 5, 4, 3])[0]
        is_npl = 1 if dpd >= 90 else 0
        interest_rev = round(principal * (rate / 100.0) / 12.0, 2)
        month = random.choice(months)
        loans.append({
            "loan_id": f"LN-{idx:04d}",
            "branch_id": br["branch_id"],
            "branch_name": br["branch_name"],
            "region": br["region"],
            "customer_segment": seg,
            "loan_type": l_type,
            "origination_month": month,
            "loan_balance": principal,
            "interest_rate_pct": rate,
            "monthly_interest_revenue": interest_rev,
            "days_past_due": dpd,
            "is_npl": is_npl,
            "npl_exposure": principal if is_npl else 0.0,
            "credit_score": random.randint(540, 830),
            "data_label": "SYNTHETIC_DEMO",
        })

    deposits = []
    deposit_products = ["Checking", "Savings", "Term Deposit", "Money Market"]
    for idx in range(1, 241):
        br = random.choice(branches)
        prod = random.choice(deposit_products)
        seg = random.choice(segments)
        month = random.choice(months)
        bal = round(random.uniform(5000, 650000), 2)
        cost_rate = round(random.uniform(0.5, 4.8), 2)
        deposits.append({
            "account_id": f"DEP-{idx:04d}",
            "branch_id": br["branch_id"],
            "branch_name": br["branch_name"],
            "region": br["region"],
            "customer_segment": seg,
            "product_type": prod,
            "reporting_month": month,
            "deposit_balance": bal,
            "cost_of_funds_pct": cost_rate,
            "monthly_interest_expense": round(bal * (cost_rate / 100.0) / 12.0, 2),
            "data_label": "SYNTHETIC_DEMO",
        })

    txns = []
    channels = ["Mobile App", "Branch Teller", "ATM", "Wire Transfer", "Card POS"]
    start_d = date(2026, 1, 1)
    for idx in range(1, 401):
        br = random.choice(branches)
        d = (start_d + timedelta(days=random.randint(0, 330))).isoformat()
        amt = round(random.uniform(50, 45000), 2)
        # Inject a few synthetic anomalies for anomaly detection demo
        if idx in (42, 188, 315):
            amt = round(random.uniform(180000, 320000), 2)
        txns.append({
            "txn_id": f"TXN-{idx:05d}",
            "txn_date": d,
            "txn_month": d[:7],
            "branch_id": br["branch_id"],
            "branch_name": br["branch_name"],
            "channel": random.choice(channels),
            "amount": amt,
            "fee_revenue": round(amt * 0.004, 2),
            "is_flagged": 1 if amt > 100000 else 0,
            "data_label": "SYNTHETIC_DEMO",
        })

    datasets_out = {}
    for name, rows in [
        ("banking_loans_synthetic", loans),
        ("banking_deposits_synthetic", deposits),
        ("banking_transactions_synthetic", txns),
        ("banking_branches_synthetic", branches),
    ]:
        df = pl.DataFrame(rows)
        ds_id, _, _ = save_dataset_parquet(df, dataset_id=name)
        datasets_out[name] = {
            "dataset_id": ds_id,
            "name": name,
            "is_synthetic": True,
            "disclaimer": "SYNTHETIC SAMPLE DATA FOR DEMONSTRATION ONLY — NOT REAL BANK DATA.",
            "profile": profile_dataframe(df),
        }

    return datasets_out


def get_banking_templates() -> List[Dict[str, Any]]:
    """Return 10 complete Banking & Financial BI dashboard templates wired to synthetic datasets."""
    return [
        {
            "id": "bank_executive_performance",
            "name": "Bank Executive Performance",
            "category": "Executive",
            "dataset_id": "banking_loans_synthetic",
            "description": "Executive overview of loan balance, interest revenue, NPL exposure, and regional performance (Synthetic Data).",
            "visuals": [
                {"id": "k1", "type": "kpi", "title": "Total Loan Portfolio", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 3, "h": 2}},
                {"id": "k2", "type": "kpi", "title": "Monthly Interest Revenue", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "monthly_interest_revenue", "aggregation": "SUM", "layout": {"x": 3, "y": 0, "w": 3, "h": 2}},
                {"id": "k3", "type": "kpi", "title": "NPL Exposure", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "npl_exposure", "aggregation": "SUM", "layout": {"x": 6, "y": 0, "w": 3, "h": 2}},
                {"id": "k4", "type": "scorecard", "title": "Avg Credit Score", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "credit_score", "aggregation": "AVG", "referenceLine": 720, "layout": {"x": 9, "y": 0, "w": 3, "h": 2}},
                {"id": "c1", "type": "line", "title": "Monthly Interest Revenue Trend", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "origination_month", "metric": "monthly_interest_revenue", "aggregation": "SUM", "layout": {"x": 0, "y": 2, "w": 6, "h": 4}},
                {"id": "c2", "type": "bar", "title": "Loan Balance by Branch", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "branch_name", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 6, "y": 2, "w": 6, "h": 4}},
                {"id": "c3", "type": "donut", "title": "Portfolio by Customer Segment", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "customer_segment", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 6, "w": 5, "h": 4}},
                {"id": "t1", "type": "table", "title": "Loan Portfolio Detail (Synthetic)", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "columns": ["loan_id", "branch_name", "customer_segment", "loan_type", "loan_balance", "days_past_due", "credit_score"], "layout": {"x": 5, "y": 6, "w": 7, "h": 4}},
            ],
        },
        {
            "id": "branch_performance",
            "name": "Branch Performance",
            "category": "Operations",
            "dataset_id": "banking_loans_synthetic",
            "description": "Branch-level loan volume, revenue, and credit quality comparison (Synthetic Data).",
            "visuals": [
                {"id": "bp_k1", "type": "kpi", "title": "Active Loans", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "loan_id", "aggregation": "COUNT", "layout": {"x": 0, "y": 0, "w": 4, "h": 2}},
                {"id": "bp_k2", "type": "kpi", "title": "Total Branch Volume", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 4, "y": 0, "w": 4, "h": 2}},
                {"id": "bp_k3", "type": "kpi", "title": "Avg Interest Rate %", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "interest_rate_pct", "aggregation": "AVG", "layout": {"x": 8, "y": 0, "w": 4, "h": 2}},
                {"id": "bp_c1", "type": "horizontal_bar", "title": "Loan Balance by Branch", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "branch_name", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 2, "w": 6, "h": 4}},
                {"id": "bp_c2", "type": "bar", "title": "Interest Revenue by Region", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "region", "metric": "monthly_interest_revenue", "aggregation": "SUM", "layout": {"x": 6, "y": 2, "w": 6, "h": 4}},
            ],
        },
        {
            "id": "loan_portfolio",
            "name": "Loan Portfolio Analysis",
            "category": "Lending",
            "dataset_id": "banking_loans_synthetic",
            "description": "Breakdown by loan product, interest yield, and customer segment (Synthetic Data).",
            "visuals": [
                {"id": "lp_c1", "type": "treemap", "title": "Portfolio Share by Loan Type", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 6, "h": 4}},
                {"id": "lp_c2", "type": "bar", "title": "Avg Interest Rate by Loan Type", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "interest_rate_pct", "aggregation": "AVG", "layout": {"x": 6, "y": 0, "w": 6, "h": 4}},
                {"id": "lp_c3", "type": "heatmap", "title": "Balance Heatmap by Segment", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "customer_segment", "metric": "loan_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 4, "w": 12, "h": 4}},
            ],
        },
        {
            "id": "deposit_analysis",
            "name": "Deposit Analysis",
            "category": "Treasury",
            "dataset_id": "banking_deposits_synthetic",
            "description": "Deposit balances, product mix, and cost of funds (Synthetic Data).",
            "visuals": [
                {"id": "da_k1", "type": "kpi", "title": "Total Deposits", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "metric": "deposit_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 4, "h": 2}},
                {"id": "da_k2", "type": "kpi", "title": "Monthly Interest Expense", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "metric": "monthly_interest_expense", "aggregation": "SUM", "layout": {"x": 4, "y": 0, "w": 4, "h": 2}},
                {"id": "da_k3", "type": "kpi", "title": "Avg Cost of Funds %", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "metric": "cost_of_funds_pct", "aggregation": "AVG", "layout": {"x": 8, "y": 0, "w": 4, "h": 2}},
                {"id": "da_c1", "type": "pie", "title": "Deposits by Product Type", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "product_type", "metric": "deposit_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 2, "w": 6, "h": 4}},
                {"id": "da_c2", "type": "area", "title": "Monthly Deposit Trend", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "reporting_month", "metric": "deposit_balance", "aggregation": "SUM", "layout": {"x": 6, "y": 2, "w": 6, "h": 4}},
            ],
        },
        {
            "id": "credit_risk",
            "name": "Credit Risk & Scoring",
            "category": "Risk",
            "dataset_id": "banking_loans_synthetic",
            "description": "Credit score distribution and risk concentration (Synthetic Data).",
            "visuals": [
                {"id": "cr_c1", "type": "bar", "title": "Avg Credit Score by Segment", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "customer_segment", "metric": "credit_score", "aggregation": "AVG", "layout": {"x": 0, "y": 0, "w": 6, "h": 4}},
                {"id": "cr_c2", "type": "boxplot", "title": "Credit Score Distribution", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "credit_score", "aggregation": "AVG", "layout": {"x": 6, "y": 0, "w": 6, "h": 4}},
                {"id": "cr_c3", "type": "scatter", "title": "Loan Balance by Loan Type", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "days_past_due", "aggregation": "AVG", "layout": {"x": 0, "y": 4, "w": 12, "h": 4}},
            ],
        },
        {
            "id": "npl_analysis",
            "name": "Non-Performing Loans (NPL)",
            "category": "Risk",
            "dataset_id": "banking_loans_synthetic",
            "description": "90+ DPD exposure by branch and loan type (Synthetic Data).",
            "visuals": [
                {"id": "npl_k1", "type": "kpi", "title": "Total NPL Exposure", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "npl_exposure", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 6, "h": 2}},
                {"id": "npl_k2", "type": "kpi", "title": "NPL Loan Count", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "metric": "is_npl", "aggregation": "SUM", "layout": {"x": 6, "y": 0, "w": 6, "h": 2}},
                {"id": "npl_c1", "type": "bar", "title": "NPL Exposure by Branch", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "branch_name", "metric": "npl_exposure", "aggregation": "SUM", "layout": {"x": 0, "y": 2, "w": 6, "h": 4}},
                {"id": "npl_c2", "type": "funnel", "title": "NPL by Loan Product", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "npl_exposure", "aggregation": "SUM", "layout": {"x": 6, "y": 2, "w": 6, "h": 4}},
            ],
        },
        {
            "id": "customer_segmentation",
            "name": "Customer Segmentation",
            "category": "Growth",
            "dataset_id": "banking_deposits_synthetic",
            "description": "Retail, SME, Corporate, and Wealth segment balances (Synthetic Data).",
            "visuals": [
                {"id": "cs_c1", "type": "donut", "title": "Deposits by Customer Segment", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "customer_segment", "metric": "deposit_balance", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 6, "h": 4}},
                {"id": "cs_c2", "type": "bar", "title": "Avg Deposit by Segment", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "customer_segment", "metric": "deposit_balance", "aggregation": "AVG", "layout": {"x": 6, "y": 0, "w": 6, "h": 4}},
            ],
        },
        {
            "id": "transaction_monitoring",
            "name": "Transaction Monitoring",
            "category": "Compliance",
            "dataset_id": "banking_transactions_synthetic",
            "description": "Channel volumes, fee revenue, and high-value anomaly flags (Synthetic Data).",
            "visuals": [
                {"id": "tm_k1", "type": "kpi", "title": "Total Transaction Volume", "dataset_id": "banking_transactions_synthetic", "table_name": "banking_transactions_synthetic", "metric": "amount", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 4, "h": 2}},
                {"id": "tm_k2", "type": "kpi", "title": "Total Fee Revenue", "dataset_id": "banking_transactions_synthetic", "table_name": "banking_transactions_synthetic", "metric": "fee_revenue", "aggregation": "SUM", "layout": {"x": 4, "y": 0, "w": 4, "h": 2}},
                {"id": "tm_k3", "type": "kpi", "title": "Flagged Transactions", "dataset_id": "banking_transactions_synthetic", "table_name": "banking_transactions_synthetic", "metric": "is_flagged", "aggregation": "SUM", "layout": {"x": 8, "y": 0, "w": 4, "h": 2}},
                {"id": "tm_c1", "type": "bar", "title": "Volume by Channel", "dataset_id": "banking_transactions_synthetic", "table_name": "banking_transactions_synthetic", "dimension": "channel", "metric": "amount", "aggregation": "SUM", "layout": {"x": 0, "y": 2, "w": 6, "h": 4}},
                {"id": "tm_c2", "type": "line", "title": "Monthly Transaction Volume", "dataset_id": "banking_transactions_synthetic", "table_name": "banking_transactions_synthetic", "dimension": "txn_month", "metric": "amount", "aggregation": "SUM", "layout": {"x": 6, "y": 2, "w": 6, "h": 4}},
            ],
        },
        {
            "id": "revenue_profitability",
            "name": "Revenue & Profitability",
            "category": "Finance",
            "dataset_id": "banking_loans_synthetic",
            "description": "Monthly interest income waterfall and branch profitability (Synthetic Data).",
            "visuals": [
                {"id": "rp_c1", "type": "waterfall", "title": "Interest Revenue Waterfall by Branch", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "branch_name", "metric": "monthly_interest_revenue", "aggregation": "SUM", "layout": {"x": 0, "y": 0, "w": 7, "h": 4}},
                {"id": "rp_c2", "type": "bubble", "title": "Revenue Bubble by Loan Type", "dataset_id": "banking_loans_synthetic", "table_name": "banking_loans_synthetic", "dimension": "loan_type", "metric": "monthly_interest_revenue", "aggregation": "SUM", "layout": {"x": 7, "y": 0, "w": 5, "h": 4}},
            ],
        },
        {
            "id": "liquidity_ratios",
            "name": "Liquidity & Financial Ratios",
            "category": "Treasury",
            "dataset_id": "banking_deposits_synthetic",
            "description": "Deposit funding mix and cost ratios across branches (Synthetic Data).",
            "visuals": [
                {"id": "lr_c1", "type": "gauge", "title": "Avg Cost of Funds %", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "product_type", "metric": "cost_of_funds_pct", "aggregation": "AVG", "layout": {"x": 0, "y": 0, "w": 4, "h": 4}},
                {"id": "lr_c2", "type": "bar", "title": "Deposit Liquidity by Branch", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "dimension": "branch_name", "metric": "deposit_balance", "aggregation": "SUM", "layout": {"x": 4, "y": 0, "w": 8, "h": 4}},
                {"id": "lr_t1", "type": "matrix", "title": "Deposit Product Matrix", "dataset_id": "banking_deposits_synthetic", "table_name": "banking_deposits_synthetic", "columns": ["branch_name", "product_type", "deposit_balance", "cost_of_funds_pct"], "layout": {"x": 0, "y": 4, "w": 12, "h": 4}},
            ],
        },
    ]


BANKING_SAMPLE_CATALOG: Dict[str, Dict[str, str]] = {
    "credit_risk": {
        "name": "Banking Credit Risk & Loan Portfolio (5,000 rows)",
        "description": "Synthetic retail & commercial credit risk dataset with loan amounts, DTI, credit scores, DPD, and default flags.",
    },
    "bank_churn": {
        "name": "Bank Customer Churn & Retention (5,000 rows)",
        "description": "Synthetic retail banking customer churn dataset with balances, tenure, products, geography, and churn status.",
    },
}


def build_banking_sample_dataframe(sample_key: str = "credit_risk", rows: int = 5000) -> pl.DataFrame:
    """
    Build a standardized synthetic banking DataFrame (Credit Risk or Bank Churn)
    for 1-Click Zero-Config Auto-Dashboard demo.
    """
    rng = random.Random(42)
    start_d = date(2025, 1, 1)

    if sample_key == "bank_churn":
        geos = ["North America", "Europe", "Asia Pacific", "Latin America"]
        segments = ["Mass Retail", "Affluent", "SME", "Private Wealth"]
        genders = ["Female", "Male"]
        records = []
        for idx in range(1, rows + 1):
            age = rng.randint(21, 74)
            tenure = rng.randint(0, 12)
            products = rng.choices([1, 2, 3, 4], weights=[45, 38, 12, 5])[0]
            balance = round(rng.uniform(0, 220000), 2) if rng.random() > 0.18 else 0.0
            salary = round(rng.uniform(28000, 195000), 2)
            credit_score = rng.randint(460, 850)
            is_active = rng.choices([1, 0], weights=[62, 38])[0]
            churn_prob = 0.08 + (0.18 if not is_active else 0.0) + (0.12 if products == 1 else 0.0) + (0.1 if age > 50 else 0.0)
            exited = 1 if rng.random() < churn_prob else 0
            records.append({
                "customer_id": f"CUST-{idx:05d}",
                "signup_date": (start_d + timedelta(days=rng.randint(0, 360))).isoformat(),
                "geography": rng.choice(geos),
                "customer_segment": rng.choice(segments),
                "gender": rng.choice(genders),
                "age": age,
                "tenure_years": tenure,
                "credit_score": credit_score,
                "account_balance": balance,
                "estimated_salary": salary,
                "num_products": products,
                "is_active_member": is_active,
                "churned": exited,
                "at_risk_balance": balance if exited else 0.0,
            })
        return pl.DataFrame(records)

    # Default: credit_risk
    branches = ["Downtown Flagship", "Midtown Corporate", "Harbor Commercial", "Westside Retail", "Tech Park Hub", "Southgate Financial"]
    regions = {"Downtown Flagship": "North", "Midtown Corporate": "North", "Harbor Commercial": "East", "Westside Retail": "West", "Tech Park Hub": "West", "Southgate Financial": "South"}
    segments = ["Retail", "SME", "Corporate", "Wealth"]
    loan_types = ["Mortgage", "Commercial", "Auto", "Personal", "Working Capital"]
    grades = ["A", "B", "C", "D", "E"]
    records = []
    for idx in range(1, rows + 1):
        br = rng.choice(branches)
        seg = rng.choice(segments)
        l_type = rng.choice(loan_types)
        grade = rng.choices(grades, weights=[28, 32, 22, 12, 6])[0]
        principal = round(rng.uniform(12000, 750000), 2)
        rate = round(rng.uniform(4.1, 13.8), 2)
        dpd = rng.choices([0, 15, 45, 95, 140], weights=[76, 10, 6, 5, 3])[0]
        is_default = 1 if dpd >= 90 else 0
        dti = round(rng.uniform(10.0, 52.0), 2)
        orig_date = (start_d + timedelta(days=rng.randint(0, 360))).isoformat()
        records.append({
            "loan_id": f"LN-{idx:05d}",
            "origination_date": orig_date,
            "branch_name": br,
            "region": regions[br],
            "customer_segment": seg,
            "loan_type": l_type,
            "risk_grade": grade,
            "loan_amount": principal,
            "interest_rate_pct": rate,
            "monthly_interest_revenue": round(principal * (rate / 100.0) / 12.0, 2),
            "debt_to_income_pct": dti,
            "credit_score": rng.randint(520, 840),
            "days_past_due": dpd,
            "is_npl": is_default,
            "npl_exposure": principal if is_default else 0.0,
        })
    return pl.DataFrame(records)
