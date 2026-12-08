import json
import re
from typing import Any, Dict, List, Optional, Tuple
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


# ---------------------------------------------------------------------------
# Zero-Config Auto-Dashboard (Pydantic v2 Structured Outputs) & Copilot
# ---------------------------------------------------------------------------
from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field


ChartTypeLiteral = Literal[
    "bar",
    "line",
    "area",
    "pie",
    "donut",
    "horizontal_bar",
    "treemap",
    "funnel",
    "scatter",
    "gauge",
]
AggLiteral = Literal["SUM", "AVG", "COUNT", "MIN", "MAX"]


class KPICardBlueprint(BaseModel):
    id: str
    title: str
    column: str
    aggregation: AggLiteral = "SUM"
    format: Literal["number", "currency", "percent"] = "number"
    value: Optional[float] = None
    formatted_value: Optional[str] = None


class ChartVisualBlueprint(BaseModel):
    id: str
    title: str
    type: ChartTypeLiteral = "bar"
    dimension: str
    metric: str
    aggregation: AggLiteral = "SUM"
    limit: int = Field(default=12, ge=3, le=100)
    sort_desc: bool = True
    color: Optional[str] = None
    showLegend: bool = True
    showLabels: bool = False
    rows: List[Dict[str, Any]] = Field(default_factory=list)
    query_time_ms: float = 0.0
    cache_hit: bool = False


class AutoDashboardBlueprint(BaseModel):
    dataset_id: str
    title: str
    subtitle: str
    domain: str = "General Analytics"
    summary_insight: str
    generation_mode: str = "structured_schema_ai"
    kpis: List[KPICardBlueprint] = Field(min_length=1, max_length=6)
    charts: List[ChartVisualBlueprint] = Field(min_length=1, max_length=8)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


def _infer_kpi_format(col_name: str, agg: str) -> Literal["number", "currency", "percent"]:
    cl = col_name.lower()
    if any(k in cl for k in ("pct", "rate", "ratio", "margin", "percent")):
        return "percent"
    if agg != "COUNT" and any(k in cl for k in ("amount", "balance", "revenue", "salary", "exposure", "price", "sales", "cost", "profit")):
        return "currency"
    return "number"


def _build_deterministic_blueprint(
    dataset_id: str,
    gold_schema: Dict[str, Any],
    quality_report: Optional[Dict[str, Any]] = None,
) -> AutoDashboardBlueprint:
    cols = gold_schema.get("columns", [])
    measures = [c["name"] for c in cols if c.get("semantic_role") == "measure"]
    datetimes = [c["name"] for c in cols if c.get("semantic_role") == "datetime"]
    dimensions = [c["name"] for c in cols if c.get("semantic_role") == "dimension"]
    identifiers = [c["name"] for c in cols if c.get("semantic_role") == "identifier"]

    all_col_names = [c["name"] for c in cols]
    if not measures:
        measures = [c["name"] for c in cols if any(t in c.get("dtype", "").lower() for t in ("int", "float"))]
    if not dimensions and all_col_names:
        dimensions = [c for c in all_col_names if c not in measures][:3] or [all_col_names[0]]

    # Build 3-4 KPIs
    kpis: List[KPICardBlueprint] = []
    if identifiers or all_col_names:
        id_col = identifiers[0] if identifiers else all_col_names[0]
        kpis.append(
            KPICardBlueprint(
                id="kpi_1",
                title="Total Records",
                column=id_col,
                aggregation="COUNT",
                format="number",
            )
        )
    for idx, m in enumerate(measures[:3], start=2):
        ml = m.lower()
        agg: AggLiteral = "AVG" if any(k in ml for k in ("rate", "pct", "score", "age", "tenure", "ratio")) else "SUM"
        kpis.append(
            KPICardBlueprint(
                id=f"kpi_{idx}",
                title=f"{'Avg ' if agg == 'AVG' else 'Total '}{m.replace('_', ' ').title()}",
                column=m,
                aggregation=agg,
                format=_infer_kpi_format(m, agg),
            )
        )
    if not kpis and all_col_names:
        kpis.append(KPICardBlueprint(id="kpi_1", title="Total Rows", column=all_col_names[0], aggregation="COUNT"))

    # Build 4-6 diverse ECharts visuals
    charts: List[ChartVisualBlueprint] = []
    primary_metric = measures[0] if measures else (all_col_names[0] if all_col_names else "*")
    primary_agg: AggLiteral = "SUM" if measures else "COUNT"
    secondary_metric = measures[1] if len(measures) > 1 else primary_metric
    secondary_agg: AggLiteral = "AVG" if len(measures) > 1 and any(k in secondary_metric.lower() for k in ("rate", "pct", "score")) else primary_agg

    if datetimes:
        charts.append(
            ChartVisualBlueprint(
                id="chart_1",
                title=f"{primary_metric.replace('_', ' ').title()} Trend Over Time",
                type="area",
                dimension=datetimes[0],
                metric=primary_metric,
                aggregation=primary_agg,
                limit=24,
                sort_desc=False,
            )
        )

    chart_types_cycle: List[ChartTypeLiteral] = ["bar", "donut", "horizontal_bar", "treemap", "pie"]
    for idx, dim in enumerate(dimensions[:5]):
        ctype = chart_types_cycle[idx % len(chart_types_cycle)]
        met = primary_metric if idx % 2 == 0 else secondary_metric
        agg = primary_agg if idx % 2 == 0 else secondary_agg
        charts.append(
            ChartVisualBlueprint(
                id=f"chart_{len(charts) + 1}",
                title=f"{met.replace('_', ' ').title()} by {dim.replace('_', ' ').title()}",
                type=ctype,
                dimension=dim,
                metric=met,
                aggregation=agg,
                limit=10 if ctype in ("bar", "horizontal_bar") else 8,
                sort_desc=True,
                showLabels=ctype in ("pie", "donut"),
            )
        )
        if len(charts) >= 5:
            break

    # Ensure at least 4 charts when dimensions are scarce
    while len(charts) < 4 and (dimensions or datetimes):
        dim = (dimensions or datetimes)[0]
        ctype: ChartTypeLiteral = ["bar", "pie", "horizontal_bar", "line"][len(charts) % 4]
        charts.append(
            ChartVisualBlueprint(
                id=f"chart_{len(charts) + 1}",
                title=f"Distribution by {dim.replace('_', ' ').title()} (#{len(charts) + 1})",
                type=ctype,
                dimension=dim,
                metric=primary_metric,
                aggregation="COUNT" if ctype == "pie" else primary_agg,
                limit=10,
                sort_desc=True,
            )
        )

    row_cnt = gold_schema.get("row_count", 0)
    col_cnt = gold_schema.get("column_count", len(cols))
    q_score = (quality_report or {}).get("quality_score", 100.0)
    domain = "Banking & Financial Analytics" if any(k in "_".join(all_col_names).lower() for k in ("loan", "credit", "npl", "churn", "deposit", "branch")) else "Business Intelligence"

    return AutoDashboardBlueprint(
        dataset_id=dataset_id,
        title=f"Auto-Dashboard: {dataset_id.replace('_', ' ').title()}",
        subtitle=f"{row_cnt:,} Gold rows • {col_cnt} columns • Quality Score {q_score}%",
        domain=domain,
        summary_insight=(
            f"Automatically profiled {row_cnt:,} cleaned Gold records across {len(dimensions)} dimensions "
            f"and {len(measures)} measures (Data Quality: {q_score}%). "
            f"Generated {len(kpis)} executive KPIs and {len(charts)} interactive ECharts visualizations."
        ),
        generation_mode="structured_schema_ai",
        kpis=kpis[:4],
        charts=charts[:6],
    )


async def generate_auto_dashboard_blueprint(
    dataset_id: str,
    gold_schema: Dict[str, Any],
    quality_report: Optional[Dict[str, Any]] = None,
) -> AutoDashboardBlueprint:
    """
    Generate a Pydantic-validated AutoDashboardBlueprint (3-4 KPIs + 4-6 ECharts configs).
    Attempts Ollama Structured JSON Output first, validates strictly against Gold schema,
    and falls back deterministically so JSON parsing never fails.
    """
    valid_cols = {c["name"] for c in gold_schema.get("columns", [])}
    schema_summary = [
        {"name": c["name"], "dtype": c["dtype"], "role": c.get("semantic_role", "dimension")}
        for c in gold_schema.get("columns", [])
    ]

    status = await check_ollama_status()
    if status.get("available"):
        prompt = (
            "You are a Principal BI Architect. Return ONLY valid JSON matching the schema for an executive dashboard.\n"
            f"Dataset ID: {dataset_id}\n"
            f"Columns: {json.dumps(schema_summary)}\n"
            "Requirements: 3-4 KPIs (valid column names, aggregation SUM/AVG/COUNT/MIN/MAX), "
            "4-5 charts (types: bar, line, area, pie, donut, horizontal_bar, treemap; valid dimension & metric columns), "
            "and a concise summary_insight."
        )
        try:
            async with httpx.AsyncClient(timeout=float(settings.OLLAMA_TIMEOUT_SECONDS)) as client:
                resp = await client.post(
                    f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/generate",
                    json={
                        "model": settings.OLLAMA_MODEL,
                        "prompt": prompt,
                        "stream": False,
                        "format": AutoDashboardBlueprint.model_json_schema(),
                        "options": {"temperature": 0.1},
                    },
                )
                if resp.status_code == 200:
                    raw_json = resp.json().get("response", "")
                    bp = AutoDashboardBlueprint.model_validate_json(raw_json)
                    # Verify all referenced columns exist in Gold schema
                    cols_ok = all(k.column in valid_cols for k in bp.kpis) and all(
                        c.dimension in valid_cols and c.metric in valid_cols for c in bp.charts
                    )
                    if cols_ok:
                        bp.dataset_id = dataset_id
                        bp.generation_mode = "ollama_structured_output"
                        return bp
        except Exception:
            pass

    return _build_deterministic_blueprint(dataset_id, gold_schema, quality_report)


def modify_dashboard_with_copilot(
    blueprint: AutoDashboardBlueprint,
    instruction: str,
    valid_columns: List[str],
) -> Tuple[AutoDashboardBlueprint, List[str]]:
    """
    Modify an existing AutoDashboardBlueprint based on a Vietnamese/English Copilot prompt
    (e.g., 'Đổi biểu đồ 1 sang biểu đồ cột', 'Change chart 2 to donut', 'Top 5').
    """
    instr = instruction.lower()
    updated = blueprint.model_copy(deep=True)
    changes: List[str] = []

    # Detect target chart index (1-based in user prompt: "biểu đồ 1", "chart 2", etc.)
    target_idx: Optional[int] = None
    idx_match = re.search(r"(?:biểu đồ|bieu do|chart)\s*#?\s*(\d+)", instr)
    if idx_match:
        idx_num = int(idx_match.group(1)) - 1
        if 0 <= idx_num < len(updated.charts):
            target_idx = idx_num

    # Detect requested chart type
    type_map: List[Tuple[Tuple[str, ...], ChartTypeLiteral]] = [
        (("cột ngang", "cot ngang", "horizontal"), "horizontal_bar"),
        (("cột", "cot", "bar"), "bar"),
        (("đường", "duong", "line"), "line"),
        (("miền", "mien", "area"), "area"),
        (("donut", "vòng", "vong"), "donut"),
        (("tròn", "tron", "pie"), "pie"),
        (("treemap",), "treemap"),
        (("funnel", "phễu", "pheu"), "funnel"),
    ]
    new_type: Optional[ChartTypeLiteral] = None
    for keywords, ctype in type_map:
        if any(kw in instr for kw in keywords):
            new_type = ctype
            break

    if new_type:
        indices = [target_idx] if target_idx is not None else [0]
        for i in indices:
            if 0 <= i < len(updated.charts):
                old_t = updated.charts[i].type
                updated.charts[i].type = new_type
                updated.charts[i].showLabels = new_type in ("pie", "donut")
                changes.append(f"Chart {i + 1} ('{updated.charts[i].title}'): {old_t} -> {new_type}")

    # Detect top N limit
    top_m = re.search(r"\btop\s+(\d+)\b", instr)
    if top_m:
        lim = max(3, min(int(top_m.group(1)), 50))
        indices = [target_idx] if target_idx is not None else list(range(len(updated.charts)))
        for i in indices:
            if 0 <= i < len(updated.charts):
                updated.charts[i].limit = lim
                changes.append(f"Chart {i + 1}: limit -> Top {lim}")

    # Detect aggregation change
    for agg_kw, agg_val in (("trung bình", "AVG"), ("avg", "AVG"), ("mean", "AVG"), ("đếm", "COUNT"), ("count", "COUNT"), ("tổng", "SUM"), ("sum", "SUM")):
        if agg_kw in instr:
            indices = [target_idx] if target_idx is not None else [0]
            for i in indices:
                if 0 <= i < len(updated.charts):
                    updated.charts[i].aggregation = agg_val  # type: ignore[assignment]
                    changes.append(f"Chart {i + 1}: aggregation -> {agg_val}")
            break

    # Detect column switch if mentioned explicitly
    for col in valid_columns:
        if col.lower() in instr or col.lower().replace("_", " ") in instr:
            i = target_idx if target_idx is not None else 0
            if 0 <= i < len(updated.charts):
                if any(k in col.lower() for k in ("amount", "balance", "revenue", "score", "rate", "exposure", "salary")):
                    updated.charts[i].metric = col
                    changes.append(f"Chart {i + 1}: metric -> {col}")
                else:
                    updated.charts[i].dimension = col
                    changes.append(f"Chart {i + 1}: dimension -> {col}")
            break

    if not changes:
        changes.append("No structural chart change matched; try e.g. 'Đổi biểu đồ 1 sang biểu đồ cột' or 'Top 5'.")

    return updated, changes
