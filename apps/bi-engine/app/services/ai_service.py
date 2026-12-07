import json
import re
from typing import Any, Dict, List, Optional
import httpx
from app.config import settings
from app.core.duckdb_manager import query_engine
from app.services.ingestion import dataset_parquet_path
from app.security import validate_readonly_sql


async def check_ollama_status(base_url: Optional[str] = None) -> Dict[str, Any]:
    url = (base_url or settings.OLLAMA_BASE_URL).rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(f"{url}/api/tags")
            if resp.status_code == 200:
                data = resp.json()
                models = [m.get("name") for m in data.get("models", [])]
                return {"available": True, "base_url": url, "models": models, "active_model": settings.OLLAMA_MODEL}
    except Exception as exc:
        return {"available": False, "base_url": url, "models": [], "error": str(exc)}
    return {"available": False, "base_url": url, "models": []}


async def call_ollama_generate(prompt: str, model: Optional[str] = None, base_url: Optional[str] = None) -> Optional[str]:
    url = (base_url or settings.OLLAMA_BASE_URL).rstrip("/")
    mdl = model or settings.OLLAMA_MODEL
    try:
        async with httpx.AsyncClient(timeout=float(settings.OLLAMA_TIMEOUT_SECONDS)) as client:
            resp = await client.post(
                f"{url}/api/generate",
                json={"model": mdl, "prompt": prompt, "stream": False, "options": {"temperature": 0.1}},
            )
            if resp.status_code == 200:
                return resp.json().get("response", "")
    except Exception:
        return None
    return None


def _heuristic_nl_to_sql(
    question: str,
    table_name: str,
    columns: List[Dict[str, Any]],
    measures: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Deterministic schema-aware NL-to-SQL generator used when Ollama is offline
    or as a fast validated fallback. Never fabricates data; always compiles
    against actual dataset columns.
    """
    q = question.lower()
    num_cols = [c["name"] for c in columns if any(t in c.get("dtype", "").lower() for t in ("int", "float", "decimal", "double"))]
    dim_cols = [c["name"] for c in columns if c["name"] not in num_cols]
    date_cols = [c["name"] for c in columns if "date" in c["name"].lower() or "month" in c["name"].lower() or "year" in c["name"].lower()]

    # Pick metric column
    metric_col = num_cols[0] if num_cols else None
    for nc in num_cols:
        if nc.lower().replace("_", " ") in q or any(tok in nc.lower() for tok in q.split() if len(tok) > 3):
            metric_col = nc
            break

    # Pick dimension column
    dim_col = dim_cols[0] if dim_cols else None
    if any(w in q for w in ("month", "trend", "over time", "monthly", "growth")) and date_cols:
        dim_col = date_cols[0]
    else:
        for dc in dim_cols:
            if dc.lower().replace("_", " ") in q or any(tok in dc.lower() for tok in q.split() if len(tok) > 3):
                dim_col = dc
                break

    agg = "SUM"
    if "average" in q or "avg" in q or "mean" in q:
        agg = "AVG"
    elif "count" in q or "how many" in q:
        agg = "COUNT"
    elif "max" in q or "highest" in q:
        agg = "MAX"
    elif "min" in q or "lowest" in q:
        agg = "MIN"

    limit = 100
    top_match = re.search(r"\btop\s+(\d+)\b", q)
    if top_match:
        limit = min(int(top_match.group(1)), 500)

    safe_table = f'"{table_name}"'
    if metric_col and dim_col:
        sql = (
            f'SELECT "{dim_col}" AS dimension, {agg}("{metric_col}") AS metric_value '
            f"FROM {safe_table} "
            f'GROUP BY "{dim_col}" '
            f"ORDER BY metric_value DESC LIMIT {limit}"
        )
        chart_type = "line" if dim_col in date_cols else "bar"
    elif metric_col:
        sql = f'SELECT {agg}("{metric_col}") AS metric_value FROM {safe_table}'
        chart_type = "kpi"
    else:
        sql = f"SELECT * FROM {safe_table} LIMIT 50"
        chart_type = "table"

    return {
        "sql": sql,
        "recommended_chart": chart_type,
        "reasoning": f"Mapped question to {agg}({metric_col or '*'}) grouped by {dim_col or 'none'} on table '{table_name}'.",
        "mode": "schema_heuristic_fallback",
    }


async def answer_nl_query(
    question: str,
    dataset_id: str,
    table_name: str,
    columns: List[Dict[str, Any]],
    measures: Optional[List[Dict[str, Any]]] = None,
    model: Optional[str] = None,
    ollama_url: Optional[str] = None,
) -> Dict[str, Any]:
    col_desc = ", ".join(f'{c["name"]} ({c.get("dtype", "string")})' for c in columns)
    measure_desc = ", ".join(f'{m["name"]}: {m["expression"]}' for m in (measures or []))

    prompt = (
        "You are a DuckDB SQL generator for KYRON BI. Return ONLY a JSON object with keys: "
        '"sql", "recommended_chart" (bar|line|pie|kpi|table), "reasoning".\n'
        f'Table name: "{table_name}"\n'
        f"Columns: {col_desc}\n"
        f"Semantic measures: {measure_desc or 'none'}\n"
        f"User question: {question}\n"
        "Rules: Only SELECT queries, quote identifiers with double quotes, include LIMIT <= 500."
    )

    llm_raw = await call_ollama_generate(prompt, model=model, base_url=ollama_url)
    candidate: Optional[Dict[str, Any]] = None

    if llm_raw:
        json_match = re.search(r"\{.*\}", llm_raw, re.DOTALL)
        if json_match:
            try:
                parsed = json.loads(json_match.group(0))
                if isinstance(parsed, dict) and parsed.get("sql"):
                    candidate = {
                        "sql": parsed["sql"],
                        "recommended_chart": parsed.get("recommended_chart", "bar"),
                        "reasoning": parsed.get("reasoning", "Generated via Ollama LLM."),
                        "mode": "ollama_llm",
                    }
            except Exception:
                candidate = None

    if not candidate:
        candidate = _heuristic_nl_to_sql(question, table_name, columns, measures)

    # Validate & execute against real DuckDB dataset
    parquet_path = dataset_parquet_path(dataset_id, "current")
    tables = {table_name: parquet_path}

    try:
        validated_sql = validate_readonly_sql(candidate["sql"], max_rows=500)
        result = query_engine.execute_query(validated_sql, tables=tables, max_rows=500)
    except Exception as exc:
        # Automatic error-correction fallback to safe heuristic
        fallback = _heuristic_nl_to_sql(question, table_name, columns, measures)
        validated_sql = validate_readonly_sql(fallback["sql"], max_rows=500)
        result = query_engine.execute_query(validated_sql, tables=tables, max_rows=500)
        candidate = {**fallback, "error_correction_note": f"Adjusted SQL after validation/execution error: {exc}"}

    return {
        "question": question,
        "sql": validated_sql,
        "mode": candidate["mode"],
        "recommended_chart": candidate["recommended_chart"],
        "reasoning": candidate["reasoning"],
        "data_classification": "calculated_metrics_from_actual_observations",
        "result": result,
    }


async def generate_dashboard_spec(
    prompt_text: str,
    dataset_id: str,
    table_name: str,
    columns: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Generate a validated, structured KYRON BI Dashboard JSON specification
    using actual dataset columns (never fabricates data or JS code).
    """
    num_cols = [c["name"] for c in columns if any(t in c.get("dtype", "").lower() for t in ("int", "float", "decimal", "double"))]
    dim_cols = [c["name"] for c in columns if c["name"] not in num_cols]
    date_cols = [c["name"] for c in columns if "date" in c["name"].lower() or "month" in c["name"].lower() or "year" in c["name"].lower()]

    visuals: List[Dict[str, Any]] = []
    # 1. KPI Cards (up to 4)
    for idx, nc in enumerate(num_cols[:4]):
        visuals.append({
            "id": f"kpi_{idx+1}",
            "type": "kpi",
            "title": f"Total {nc.replace('_', ' ').title()}",
            "dataset_id": dataset_id,
            "table_name": table_name,
            "metric": nc,
            "aggregation": "SUM",
            "layout": {"x": idx * 3, "y": 0, "w": 3, "h": 2},
        })

    # 2. Time-series / Trend Chart
    if date_cols and num_cols:
        visuals.append({
            "id": "trend_1",
            "type": "line",
            "title": f"{num_cols[0].replace('_', ' ').title()} Trend Over Time",
            "dataset_id": dataset_id,
            "table_name": table_name,
            "dimension": date_cols[0],
            "metric": num_cols[0],
            "aggregation": "SUM",
            "layout": {"x": 0, "y": 2, "w": 6, "h": 4},
        })

    # 3. Category Breakdown Bar Chart
    non_date_dims = [d for d in dim_cols if d not in date_cols]
    if non_date_dims and num_cols:
        visuals.append({
            "id": "bar_1",
            "type": "bar",
            "title": f"{num_cols[0].replace('_', ' ').title()} by {non_date_dims[0].replace('_', ' ').title()}",
            "dataset_id": dataset_id,
            "table_name": table_name,
            "dimension": non_date_dims[0],
            "metric": num_cols[0],
            "aggregation": "SUM",
            "layout": {"x": 6 if (date_cols and num_cols) else 0, "y": 2, "w": 6, "h": 4},
        })

    # 4. Distribution Pie / Donut
    if len(non_date_dims) > 1 and num_cols:
        visuals.append({
            "id": "donut_1",
            "type": "donut",
            "title": f"Share by {non_date_dims[1].replace('_', ' ').title()}",
            "dataset_id": dataset_id,
            "table_name": table_name,
            "dimension": non_date_dims[1],
            "metric": num_cols[0],
            "aggregation": "SUM",
            "layout": {"x": 0, "y": 6, "w": 5, "h": 4},
        })

    # 5. Detail Table
    visuals.append({
        "id": "table_1",
        "type": "table",
        "title": f"{table_name.replace('_', ' ').title()} Details",
        "dataset_id": dataset_id,
        "table_name": table_name,
        "columns": [c["name"] for c in columns[:8]],
        "layout": {"x": 5 if (len(non_date_dims) > 1 and num_cols) else 0, "y": 6, "w": 7, "h": 4},
    })

    filters = []
    if date_cols:
        filters.append({"column": date_cols[0], "type": "select", "label": date_cols[0].replace("_", " ").title()})
    if non_date_dims:
        filters.append({"column": non_date_dims[0], "type": "select", "label": non_date_dims[0].replace("_", " ").title()})

    return {
        "title": f"AI Executive Dashboard — {table_name.replace('_', ' ').title()}",
        "description": f"Generated from prompt: {prompt_text}",
        "pages": [
            {
                "id": "page_1",
                "name": "Overview",
                "visuals": visuals,
                "filters": filters,
            }
        ],
        "explanation": f"Selected {len(visuals)} visuals and {len(filters)} filters validated against dataset '{table_name}' ({len(columns)} columns).",
    }


def refine_dashboard_spec(dashboard: Dict[str, Any], instruction: str) -> Dict[str, Any]:
    """
    Apply conversational refinement to an existing dashboard spec without rebuilding unrelated components.
    """
    instr = instruction.lower()
    pages = dashboard.get("pages", [])
    if not pages:
        return dashboard

    page = pages[0]
    visuals = page.get("visuals", [])
    changes = []

    if "horizontal bar" in instr or "bar chart" in instr:
        for v in visuals:
            if v.get("type") in ("pie", "donut") or ("pie" in instr and v.get("type") == "pie"):
                v["type"] = "horizontal_bar" if "horizontal" in instr else "bar"
                changes.append(f"Converted '{v['title']}' to {v['type']}.")

    if "top 10" in instr:
        for v in visuals:
            if v.get("type") in ("bar", "horizontal_bar", "table"):
                v["limit"] = 10
                changes.append(f"Limited '{v['title']}' to top 10.")

    if "date filter" in instr:
        filters = page.setdefault("filters", [])
        if not any("date" in f.get("column", "").lower() for f in filters):
            filters.append({"column": "date", "type": "select", "label": "Date"})
            changes.append("Added date filter.")

    if "kpi" in instr and "top" in instr:
        for idx, v in enumerate(v for v in visuals if v.get("type") == "kpi"):
            v["layout"]["y"] = 0
            changes.append(f"Moved KPI '{v['title']}' to top row.")

    return {
        "dashboard": dashboard,
        "changes_applied": changes or ["No matching structural change detected; dashboard preserved."],
    }
