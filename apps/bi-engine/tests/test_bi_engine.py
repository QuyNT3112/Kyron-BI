import io
import sqlite3
import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Service-Token": settings.INTERNAL_SERVICE_TOKEN}


def test_health_and_internal_auth():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    # Reject missing token
    r_unauth = client.get("/internal/banking/templates")
    assert r_unauth.status_code == 401


def test_csv_upload_etl_query_and_export():
    csv_data = (
        "customer_id,branch,revenue,txn_date\n"
        "C1,North,1200.50,2026-01-15\n"
        "C2,South,850.00,2026-01-20\n"
        "C2,South,850.00,2026-01-20\n"
        "C3,North,,2026-02-10\n"
    )
    r = client.post(
        "/internal/datasets/upload",
        headers=AUTH_HEADERS,
        files={"file": ("sales.csv", io.BytesIO(csv_data.encode("utf-8")), "text/csv")},
    )
    assert r.status_code == 200, r.text
    ds_id = r.json()["dataset_id"]
    assert r.json()["profile"]["row_count"] == 4

    # ETL pipeline: deduplicate + fill null revenue with 0 + extract month
    etl_req = {
        "dataset_id": ds_id,
        "commit": True,
        "steps": [
            {"op": "remove_duplicates", "params": {"subset": [], "keep": "first"}},
            {"op": "handle_nulls", "params": {"column": "revenue", "strategy": "fill_zero"}},
            {"op": "extract_date", "params": {"column": "txn_date", "part": "year_month", "target_column": "txn_month"}},
        ],
    }
    r_etl = client.post("/internal/etl/execute", headers=AUTH_HEADERS, json=etl_req)
    assert r_etl.status_code == 200, r_etl.text
    assert r_etl.json()["profile"]["row_count"] == 3

    # DuckDB SQL Query
    r_sql = client.post(
        "/internal/query/sql",
        headers=AUTH_HEADERS,
        json={
            "sql": 'SELECT branch, SUM(revenue) AS total_rev FROM sales GROUP BY branch ORDER BY total_rev DESC',
            "datasets": {"sales": ds_id},
        },
    )
    assert r_sql.status_code == 200, r_sql.text
    rows = r_sql.json()["rows"]
    assert rows[0]["branch"] == "North"
    assert rows[0]["total_rev"] == pytest.approx(1200.5)

    # SQL Security: block DROP/DELETE
    r_bad = client.post(
        "/internal/query/sql",
        headers=AUTH_HEADERS,
        json={"sql": "DROP TABLE sales", "datasets": {"sales": ds_id}},
    )
    assert r_bad.status_code == 400

    # Export CSV, Excel, PDF
    for fmt in ("csv", "xlsx", "pdf"):
        r_exp = client.post(f"/internal/datasets/{ds_id}/export", headers=AUTH_HEADERS, json={"format": fmt})
        assert r_exp.status_code == 200
        assert len(r_exp.content) > 50


def test_banking_samples_analytics_and_nl_query():
    r_seed = client.post("/internal/banking/seed-samples", headers=AUTH_HEADERS)
    assert r_seed.status_code == 200
    assert "banking_loans_synthetic" in r_seed.json()["datasets"]

    # Anomaly detection on transactions
    r_anom = client.post(
        "/internal/analytics/anomalies",
        headers=AUTH_HEADERS,
        json={"dataset_id": "banking_transactions_synthetic", "value_column": "amount", "z_threshold": 2.5},
    )
    assert r_anom.status_code == 200
    assert r_anom.json()["anomaly_count"] >= 1

    # Forecast on loans
    r_fc = client.post(
        "/internal/analytics/forecast",
        headers=AUTH_HEADERS,
        json={
            "dataset_id": "banking_loans_synthetic",
            "date_column": "origination_month",
            "value_column": "monthly_interest_revenue",
            "periods": 3,
        },
    )
    assert r_fc.status_code == 200
    assert len(r_fc.json()["forecast"]) == 3

    # NL-to-SQL (works even if Ollama is offline via schema heuristic fallback)
    cols = r_seed.json()["datasets"]["banking_loans_synthetic"]["profile"]["columns"]
    r_nl = client.post(
        "/internal/ai/nl-query",
        headers=AUTH_HEADERS,
        json={
            "question": "Compare loan_balance by branch_name",
            "dataset_id": "banking_loans_synthetic",
            "table_name": "banking_loans_synthetic",
            "columns": cols,
        },
    )
    assert r_nl.status_code == 200, r_nl.text
    assert r_nl.json()["result"]["row_count"] > 0


def test_sqlite_connector_and_tmdl_import():
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
        db_path = tmp.name
    con = sqlite3.connect(db_path)
    con.execute("CREATE TABLE accounts (id INTEGER, balance REAL)")
    con.execute("INSERT INTO accounts VALUES (1, 5000.0), (2, 12000.0)")
    con.commit()
    con.close()

    r_test = client.post(
        "/internal/connectors/test",
        headers=AUTH_HEADERS,
        json={"connector_type": "sqlite", "config": {"path": db_path}},
    )
    assert r_test.status_code == 200
    assert r_test.json()["ok"] is True

    r_imp = client.post(
        "/internal/connectors/import",
        headers=AUTH_HEADERS,
        json={"connector_type": "sqlite", "config": {"path": db_path}, "table_name": "accounts"},
    )
    assert r_imp.status_code == 200
    assert r_imp.json()["profile"]["row_count"] == 2

    # TMDL Power BI inspection
    tmdl_content = "table Sales\n  column OrderID\n  column Revenue\n  measure Total Revenue = SUM(Sales[Revenue])\n"
    r_pbi = client.post(
        "/internal/powerbi/inspect",
        headers=AUTH_HEADERS,
        files={"file": ("model.tmdl", io.BytesIO(tmdl_content.encode("utf-8")), "text/plain")},
    )
    assert r_pbi.status_code == 200
    assert len(r_pbi.json()["extracted"]["tables"]) == 1
    assert len(r_pbi.json()["extracted"]["measures"]) == 1

    # Verify all 10 Banking BI templates have full visuals
    r_tpl = client.get("/internal/banking/templates", headers=AUTH_HEADERS)
    assert r_tpl.status_code == 200
    templates = r_tpl.json()["templates"]
    assert len(templates) == 10
    for tpl in templates:
        assert len(tpl.get("visuals", [])) >= 2, f"Template {tpl['id']} missing visuals"


def test_zero_config_auto_dashboard_sample_medallion_and_copilot():
    # 1. Trigger 1-Click Banking Sample Auto-Dashboard (sync mode for deterministic test)
    r_trig = client.post(
        "/api/v1/auto-dashboard/sample",
        json={"sample_key": "credit_risk", "rows": 300, "sync": True},
    )
    assert r_trig.status_code == 200, r_trig.text
    job_id = r_trig.json()["job_id"]
    ds_id = r_trig.json()["dataset_id"]

    # 2. Verify job status & per-step timings
    r_job = client.get(f"/api/v1/jobs/{job_id}")
    assert r_job.status_code == 200, r_job.text
    job = r_job.json()
    assert job["status"] == "COMPLETED"
    assert job["progress_pct"] == 100
    for step in ("INGESTING", "CLEANING_SILVER", "BUILDING_GOLD", "GENERATING_DASHBOARD"):
        assert step in job["step_timings_ms"]

    # 3. Verify Medallion layers on disk
    ds_root = settings.datasets_dir / ds_id
    assert (ds_root / "bronze" / "raw.parquet").exists()
    assert (ds_root / "silver" / "cleaned.parquet").exists()
    assert (ds_root / "gold" / "fact.parquet").exists()
    assert (ds_root / "metadata" / "quality_report.json").exists()
    assert (ds_root / "metadata" / "dashboard.json").exists()

    # 4. Verify Dashboard payload
    r_dash = client.get(f"/api/v1/dashboards/{ds_id}")
    assert r_dash.status_code == 200, r_dash.text
    payload = r_dash.json()
    dash = payload["dashboard"]
    assert 3 <= len(dash["kpis"]) <= 4
    assert 4 <= len(dash["charts"]) <= 6
    assert all(len(c["rows"]) > 0 for c in dash["charts"])
    assert payload["quality_report"]["quality_score"] > 90.0

    # 5. Safe Aggregation + Cache + SQL Injection Guard
    r_agg1 = client.post(
        "/api/v1/query/aggregate",
        json={"dataset_id": ds_id, "dimension": "branch_name", "metric": "loan_amount", "aggregation": "SUM"},
    )
    assert r_agg1.status_code == 200, r_agg1.text
    r_agg2 = client.post(
        "/api/v1/query/aggregate",
        json={"dataset_id": ds_id, "dimension": "branch_name", "metric": "loan_amount", "aggregation": "SUM"},
    )
    assert r_agg2.status_code == 200
    assert r_agg2.json()["cache_hit"] is True

    # Injection attempt via column name must be rejected
    r_inj = client.post(
        "/api/v1/query/aggregate",
        json={"dataset_id": ds_id, "dimension": "branch_name; DROP TABLE gold_fact", "metric": "loan_amount", "aggregation": "SUM"},
    )
    assert r_inj.status_code == 400

    # 6. AI Copilot modification
    r_cop = client.post(
        f"/api/v1/dashboards/{ds_id}/copilot",
        json={"prompt": "Đổi biểu đồ 1 sang biểu đồ cột"},
    )
    assert r_cop.status_code == 200, r_cop.text
    assert r_cop.json()["dashboard"]["charts"][0]["type"] == "bar"


def test_zero_config_auto_dashboard_upload_csv():
    csv_data = (
        "order_id,region,category,order_date,sales,profit\n"
        "O1,North,Tech,2026-01-05,1200,240\n"
        "O1,North,Tech,2026-01-05,1200,240\n"
        "O2,South,Furniture,2026-01-10,850,120\n"
        "O3,East,Office,2026-02-12,,95\n"
        "O4,West,Tech,2026-02-20,1600,320\n"
    )
    r_up = client.post(
        "/api/v1/auto-dashboard/upload",
        files={"file": ("orders.csv", io.BytesIO(csv_data.encode("utf-8")), "text/csv")},
        data={"sync": "true"},
    )
    assert r_up.status_code == 200, r_up.text
    ds_id = r_up.json()["dataset_id"]

    r_dash = client.get(f"/api/v1/dashboards/{ds_id}")
    assert r_dash.status_code == 200
    qr = r_dash.json()["quality_report"]
    assert qr["duplicate_rows_removed"] == 1
    assert qr["row_count_cleaned"] == 4
