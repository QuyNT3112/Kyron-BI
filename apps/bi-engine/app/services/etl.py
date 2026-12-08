from pathlib import Path
from typing import Any, Dict, List, Optional
import polars as pl
from app.services.ingestion import dataset_parquet_path, profile_dataframe


POLARS_TYPE_MAP = {
    "string": pl.Utf8,
    "utf8": pl.Utf8,
    "int": pl.Int64,
    "int64": pl.Int64,
    "float": pl.Float64,
    "float64": pl.Float64,
    "bool": pl.Boolean,
    "boolean": pl.Boolean,
    "date": pl.Date,
    "datetime": pl.Datetime,
}


def apply_etl_step(df: pl.DataFrame, step: Dict[str, Any], aux_tables: Optional[Dict[str, pl.DataFrame]] = None) -> pl.DataFrame:
    """Apply a single reproducible transformation operation to a Polars DataFrame."""
    op = step.get("op")
    params = step.get("params", {})

    if op == "rename_columns":
        mapping = params.get("mapping", {})
        valid = {k: v for k, v in mapping.items() if k in df.columns and v}
        return df.rename(valid) if valid else df

    elif op == "remove_columns":
        cols = [c for c in params.get("columns", []) if c in df.columns]
        return df.drop(cols) if cols else df

    elif op == "reorder_columns":
        order = [c for c in params.get("columns", []) if c in df.columns]
        remaining = [c for c in df.columns if c not in order]
        return df.select(order + remaining)

    elif op == "cast_types":
        casts = params.get("casts", {})
        exprs = []
        for col, target_type in casts.items():
            if col in df.columns and target_type.lower() in POLARS_TYPE_MAP:
                pl_type = POLARS_TYPE_MAP[target_type.lower()]
                if pl_type == pl.Date:
                    exprs.append(pl.col(col).cast(pl.Utf8).str.to_date(strict=False).alias(col))
                elif pl_type == pl.Datetime:
                    exprs.append(pl.col(col).cast(pl.Utf8).str.to_datetime(strict=False).alias(col))
                else:
                    exprs.append(pl.col(col).cast(pl_type, strict=False).alias(col))
        return df.with_columns(exprs) if exprs else df

    elif op == "filter_rows":
        col = params.get("column")
        cond = params.get("operator", "==")
        val = params.get("value")
        if col not in df.columns:
            return df
        c = pl.col(col)
        if cond == "==":
            return df.filter(c == val)
        elif cond == "!=":
            return df.filter(c != val)
        elif cond == ">":
            return df.filter(c > val)
        elif cond == ">=":
            return df.filter(c >= val)
        elif cond == "<":
            return df.filter(c < val)
        elif cond == "<=":
            return df.filter(c <= val)
        elif cond == "contains":
            return df.filter(c.cast(pl.Utf8).str.contains(str(val), literal=True))
        elif cond == "is_null":
            return df.filter(c.is_null())
        elif cond == "not_null":
            return df.filter(c.is_not_null())
        return df

    elif op == "sort_rows":
        by = [c for c in params.get("columns", []) if c in df.columns]
        desc = params.get("descending", False)
        return df.sort(by, descending=desc) if by else df

    elif op == "remove_duplicates":
        subset = [c for c in params.get("subset", []) if c in df.columns] or None
        keep = params.get("keep", "first")
        return df.unique(subset=subset, keep=keep, maintain_order=True)

    elif op == "handle_nulls":
        col = params.get("column")
        strategy = params.get("strategy", "drop")
        fill_value = params.get("fill_value")
        if col and col not in df.columns:
            return df
        if strategy == "drop":
            return df.drop_nulls(subset=[col] if col else None)
        elif strategy == "fill_value" and col:
            return df.with_columns(pl.col(col).fill_null(fill_value))
        elif strategy == "fill_mean" and col:
            return df.with_columns(pl.col(col).fill_null(pl.col(col).mean()))
        elif strategy == "fill_median" and col:
            return df.with_columns(pl.col(col).fill_null(pl.col(col).median()))
        elif strategy == "fill_forward" and col:
            return df.with_columns(pl.col(col).forward_fill())
        elif strategy == "fill_zero" and col:
            return df.with_columns(pl.col(col).fill_null(0))
        return df

    elif op == "replace_values":
        col = params.get("column")
        old_val = params.get("old_value")
        new_val = params.get("new_value")
        if col in df.columns:
            return df.with_columns(pl.col(col).replace(old_val, new_val))
        return df

    elif op == "split_column":
        col = params.get("column")
        sep = params.get("delimiter", " ")
        prefix = params.get("prefix", col)
        if col in df.columns:
            parts = df[col].cast(pl.Utf8).str.split(sep)
            max_parts = int(params.get("max_parts", 2))
            exprs = [
                parts.list.get(i, null_on_oob=True).alias(f"{prefix}_{i+1}")
                for i in range(max_parts)
            ]
            return df.with_columns(exprs)
        return df

    elif op == "merge_columns":
        cols = [c for c in params.get("columns", []) if c in df.columns]
        sep = params.get("delimiter", " ")
        target = params.get("target_column", "merged")
        if cols:
            return df.with_columns(
                pl.concat_str([pl.col(c).cast(pl.Utf8).fill_null("") for c in cols], separator=sep).alias(target)
            )
        return df

    elif op == "extract_text":
        col = params.get("column")
        mode = params.get("mode", "trim")
        target = params.get("target_column", col)
        if col not in df.columns:
            return df
        s = pl.col(col).cast(pl.Utf8)
        if mode == "trim":
            expr = s.str.strip_chars()
        elif mode == "upper":
            expr = s.str.to_uppercase()
        elif mode == "lower":
            expr = s.str.to_lowercase()
        elif mode == "title":
            expr = s.str.to_titlecase()
        elif mode == "slice":
            start = int(params.get("start", 0))
            length = int(params.get("length", 5))
            expr = s.str.slice(start, length)
        else:
            expr = s
        return df.with_columns(expr.alias(target))

    elif op == "extract_date":
        col = params.get("column")
        part = params.get("part", "year")
        target = params.get("target_column", f"{col}_{part}")
        if col not in df.columns:
            return df
        d = pl.col(col)
        if df[col].dtype == pl.Utf8:
            d = d.str.to_date(strict=False)
        if part == "year":
            expr = d.dt.year()
        elif part == "month":
            expr = d.dt.month()
        elif part == "day":
            expr = d.dt.day()
        elif part == "quarter":
            expr = d.dt.quarter()
        elif part == "year_month":
            expr = d.dt.strftime("%Y-%m")
        else:
            expr = d.dt.year()
        return df.with_columns(expr.alias(target))

    elif op == "add_calculated_column":
        target = params.get("target_column", "calculated_col")
        left = params.get("left_column")
        operator = params.get("operator", "+")
        right_col = params.get("right_column")
        right_val = params.get("right_value")
        if left not in df.columns:
            return df
        lhs = pl.col(left).cast(pl.Float64)
        rhs = pl.col(right_col).cast(pl.Float64) if (right_col and right_col in df.columns) else pl.lit(float(right_val or 0))
        if operator == "+":
            expr = lhs + rhs
        elif operator == "-":
            expr = lhs - rhs
        elif operator == "*":
            expr = lhs * rhs
        elif operator == "/":
            expr = pl.when(rhs != 0).then(lhs / rhs).otherwise(None)
        else:
            expr = lhs
        return df.with_columns(expr.alias(target))

    elif op == "group_aggregate":
        group_by = [c for c in params.get("group_by", []) if c in df.columns]
        aggs_cfg = params.get("aggregations", [])
        agg_exprs = []
        for a in aggs_cfg:
            c = a.get("column")
            fn = a.get("agg", "sum")
            alias = a.get("alias", f"{c}_{fn}")
            if c not in df.columns:
                continue
            if fn == "sum":
                agg_exprs.append(pl.col(c).sum().alias(alias))
            elif fn == "mean":
                agg_exprs.append(pl.col(c).mean().alias(alias))
            elif fn == "min":
                agg_exprs.append(pl.col(c).min().alias(alias))
            elif fn == "max":
                agg_exprs.append(pl.col(c).max().alias(alias))
            elif fn == "count":
                agg_exprs.append(pl.col(c).count().alias(alias))
            elif fn == "n_unique":
                agg_exprs.append(pl.col(c).n_unique().alias(alias))
        if group_by and agg_exprs:
            return df.group_by(group_by, maintain_order=True).agg(agg_exprs)
        return df

    elif op == "join_tables":
        right_id = params.get("right_dataset_id")
        on_col = params.get("on")
        how = params.get("how", "left")
        if aux_tables and right_id in aux_tables and on_col in df.columns:
            right_df = aux_tables[right_id]
            if on_col in right_df.columns:
                return df.join(right_df, on=on_col, how=how)
        return df

    elif op == "append_tables":
        right_id = params.get("right_dataset_id")
        if aux_tables and right_id in aux_tables:
            return pl.concat([df, aux_tables[right_id]], how="diagonal")
        return df

    elif op == "pivot":
        index = [c for c in params.get("index", []) if c in df.columns]
        columns = params.get("columns")
        values = params.get("values")
        agg = params.get("aggregate_function", "sum")
        if index and columns in df.columns and values in df.columns:
            return df.pivot(on=columns, index=index, values=values, aggregate_function=agg)
        return df

    elif op == "unpivot":
        index = [c for c in params.get("index", []) if c in df.columns]
        on = [c for c in params.get("on", []) if c in df.columns]
        if index and on:
            return df.unpivot(on=on, index=index)
        return df

    elif op == "conditional_column":
        target = params.get("target_column", "condition_flag")
        col = params.get("column")
        cond = params.get("operator", ">")
        val = params.get("value", 0)
        then_val = params.get("then_value", "High")
        else_val = params.get("else_value", "Low")
        if col not in df.columns:
            return df
        c = pl.col(col)
        if cond == ">":
            pred = c > val
        elif cond == "<":
            pred = c < val
        elif cond == "==":
            pred = c == val
        else:
            pred = c.is_not_null()
        return df.with_columns(pl.when(pred).then(pl.lit(then_val)).otherwise(pl.lit(else_val)).alias(target))

    return df


def run_etl_pipeline(
    dataset_id: str,
    steps: List[Dict[str, Any]],
    commit: bool = False,
) -> Dict[str, Any]:
    """
    Re-execute transformation steps starting from the preserved original Parquet file.
    Original data is NEVER overwritten.
    """
    orig_path = dataset_parquet_path(dataset_id, "original")
    if not orig_path.exists():
        raise FileNotFoundError(f"Original dataset '{dataset_id}' not found.")

    df = pl.read_parquet(orig_path)

    # Load any auxiliary tables referenced in join/append
    aux_tables: Dict[str, pl.DataFrame] = {}
    for step in steps:
        right_id = step.get("params", {}).get("right_dataset_id")
        if right_id and right_id not in aux_tables:
            r_path = dataset_parquet_path(right_id, "current")
            if r_path.exists():
                aux_tables[right_id] = pl.read_parquet(r_path)

    applied_steps = []
    for idx, step in enumerate(steps):
        if step.get("disabled"):
            continue
        df = apply_etl_step(df, step, aux_tables=aux_tables)
        applied_steps.append({"step_index": idx, "op": step.get("op"), "rows_after": df.height, "cols_after": df.width})

    if commit:
        curr_path = dataset_parquet_path(dataset_id, "current")
        df.write_parquet(curr_path)

    return {
        "dataset_id": dataset_id,
        "committed": commit,
        "applied_steps": applied_steps,
        "profile": profile_dataframe(df),
        "preview_rows": df.head(100).to_dicts(),
    }


def propose_ai_cleaning_steps(df: pl.DataFrame, instruction: Optional[str] = None) -> List[Dict[str, Any]]:
    """
    Inspect DataFrame profile and user instruction to propose safe, reviewable ETL steps.
    """
    proposals: List[Dict[str, Any]] = []
    instr = (instruction or "").lower()

    # Check duplicates
    dup_count = df.height - df.unique().height
    if dup_count > 0 or "duplicate" in instr:
        proposals.append({
            "op": "remove_duplicates",
            "params": {"subset": [], "keep": "first"},
            "reason": f"Detected {dup_count} duplicate rows." if dup_count > 0 else "Requested duplicate removal.",
            "impact": f"Removes {dup_count} duplicate records while preserving first occurrence.",
        })

    # Check nulls
    for col in df.columns:
        nulls = int(df[col].null_count())
        if nulls > 0:
            if df[col].dtype.is_numeric():
                proposals.append({
                    "op": "handle_nulls",
                    "params": {"column": col, "strategy": "fill_zero"},
                    "reason": f"Numeric column '{col}' has {nulls} missing values.",
                    "impact": f"Replaces {nulls} nulls in '{col}' with 0.",
                })
            elif "missing" in instr or "null" in instr:
                proposals.append({
                    "op": "handle_nulls",
                    "params": {"column": col, "strategy": "fill_value", "fill_value": "Unknown"},
                    "reason": f"Text column '{col}' has {nulls} missing values.",
                    "impact": f"Replaces {nulls} nulls in '{col}' with 'Unknown'.",
                })

    # Check date formatting or month extraction
    for col in df.columns:
        if "date" in col.lower() and ("iso" in instr or "month" in instr or df[col].dtype == pl.Utf8):
            if "month" in instr:
                proposals.append({
                    "op": "extract_date",
                    "params": {"column": col, "part": "year_month", "target_column": f"{col}_month"},
                    "reason": f"Extract monthly period from '{col}'.",
                    "impact": f"Adds '{col}_month' (YYYY-MM) column.",
                })
            else:
                proposals.append({
                    "op": "cast_types",
                    "params": {"casts": {col: "date"}},
                    "reason": f"Normalize '{col}' to ISO Date type.",
                    "impact": f"Parses string values in '{col}' into standard ISO dates.",
                })

    # Normalize text / branch names
    if "normalize" in instr or "trim" in instr or "branch" in instr:
        for col in df.columns:
            if df[col].dtype == pl.Utf8 and ("name" in col.lower() or "branch" in col.lower() or "category" in col.lower()):
                proposals.append({
                    "op": "extract_text",
                    "params": {"column": col, "mode": "title", "target_column": col},
                    "reason": f"Standardize casing in '{col}'.",
                    "impact": f"Converts '{col}' values to consistent Title Case.",
                })

    return proposals


def _sanitize_col_name(name: str) -> str:
    import re

    cleaned = re.sub(r"[^0-9a-zA-Z_]+", "_", name.strip()).strip("_")
    return cleaned or "col"


def run_silver_etl(dataset_id: str) -> Dict[str, Any]:
    """
    Medallion Bronze -> Silver transformation:
    - Normalize column names & types (auto-parse date strings)
    - Remove exact duplicate rows
    - Trim strings, standardize missing values (median/0 for measures, 'Unknown' for dimensions)
    - Winsorize extreme >3*IQR numeric spikes
    - Persist silver/cleaned.parquet + metadata/quality_report.json
    """
    import time
    from app.services.data_quality import build_data_quality_report, save_quality_report
    from app.services.ingestion import medallion_dir, medallion_parquet_path

    t0 = time.perf_counter()
    bronze_path = medallion_parquet_path(dataset_id, "bronze", "raw")
    if not bronze_path.exists():
        legacy = dataset_parquet_path(dataset_id, "original")
        if legacy.exists():
            bronze_path = legacy
        else:
            raise FileNotFoundError(f"Bronze dataset not found for '{dataset_id}'")

    raw_df = pl.read_parquet(bronze_path)
    df = raw_df.clone()

    # 1. Sanitize column names uniquely
    rename_map: Dict[str, str] = {}
    seen: set = set()
    for col in df.columns:
        base = _sanitize_col_name(col)
        cand = base
        idx = 1
        while cand in seen:
            cand = f"{base}_{idx}"
            idx += 1
        seen.add(cand)
        if cand != col:
            rename_map[col] = cand
    if rename_map:
        df = df.rename(rename_map)

    # 2. Deduplicate
    before_dedup = df.height
    df = df.unique(maintain_order=True)
    dups_removed = before_dedup - df.height

    # 3. Clean string columns & auto-parse date columns
    str_exprs: List[pl.Expr] = []
    for col in df.columns:
        if df[col].dtype == pl.Utf8:
            trimmed = pl.col(col).str.strip_chars()
            str_exprs.append(
                pl.when(trimmed == "").then(None).otherwise(trimmed).alias(col)
            )
    if str_exprs:
        df = df.with_columns(str_exprs)

    for col in df.columns:
        if df[col].dtype == pl.Utf8 and any(
            k in col.lower() for k in ("date", "created_at", "updated_at", "timestamp")
        ):
            parsed = df.select(pl.col(col).str.to_date(strict=False).alias("_d"))["_d"]
            non_null_orig = df[col].drop_nulls().len()
            if non_null_orig > 0 and parsed.drop_nulls().len() >= 0.8 * non_null_orig:
                df = df.with_columns(parsed.alias(col))

    # 4. Handle nulls & extreme (>3*IQR) outliers
    outliers_capped = 0
    fill_exprs: List[pl.Expr] = []
    for col in df.columns:
        s = df[col]
        if s.dtype.is_numeric():
            if s.null_count() > 0:
                med = s.median()
                fill_val = med if med is not None else 0
                fill_exprs.append(pl.col(col).fill_null(fill_val).alias(col))
            # Extreme outlier capping (>3*IQR) only on continuous floats with enough rows
            if s.dtype in (pl.Float32, pl.Float64) and df.height >= 20:
                non_null = s.drop_nulls()
                if non_null.len() >= 20 and non_null.n_unique() > 10:
                    q1, q3 = non_null.quantile(0.25), non_null.quantile(0.75)
                    if q1 is not None and q3 is not None:
                        iqr = float(q3) - float(q1)
                        if iqr > 0:
                            low, high = float(q1) - 3.0 * iqr, float(q3) + 3.0 * iqr
                            ext_cnt = int(((non_null < low) | (non_null > high)).sum())
                            if ext_cnt > 0:
                                outliers_capped += ext_cnt
                                fill_exprs.append(pl.col(col).clip(low, high).alias(col))
        elif s.dtype == pl.Utf8 and s.null_count() > 0:
            fill_exprs.append(pl.col(col).fill_null("Unknown").alias(col))

    if fill_exprs:
        df = df.with_columns(fill_exprs)

    silver_path = medallion_parquet_path(dataset_id, "silver", "cleaned")
    df.write_parquet(silver_path, compression="zstd")

    quality_report = build_data_quality_report(
        dataset_id=dataset_id,
        raw_df=raw_df,
        cleaned_df=df,
        stage="silver",
        duplicate_rows_removed=dups_removed,
        outliers_capped=outliers_capped,
    )
    report_path = medallion_dir(dataset_id, "metadata") / "quality_report.json"
    save_quality_report(quality_report, report_path)

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "dataset_id": dataset_id,
        "silver_path": str(silver_path),
        "quality_report_path": str(report_path),
        "quality_report": quality_report.model_dump(),
        "duration_ms": elapsed_ms,
    }


def run_gold_etl(dataset_id: str) -> Dict[str, Any]:
    """
    Medallion Silver -> Gold transformation:
    - Sort by primary datetime/date column for Parquet row-group pruning
    - Write gold/fact.parquet (and legacy current.parquet)
    - Build pre-aggregated summary Parquet tables (gold/agg_<dim>.parquet)
    - Persist metadata/gold_schema.json
    """
    import json
    import time
    from app.config import settings
    from app.services.data_quality import load_quality_report
    from app.services.ingestion import medallion_dir, medallion_parquet_path

    t0 = time.perf_counter()
    silver_path = medallion_parquet_path(dataset_id, "silver", "cleaned")
    if not silver_path.exists():
        raise FileNotFoundError(f"Silver dataset not found for '{dataset_id}'")

    df = pl.read_parquet(silver_path)
    meta_dir = medallion_dir(dataset_id, "metadata")
    q_report = load_quality_report(meta_dir / "quality_report.json") or {}
    col_roles = {c["name"]: c["semantic_role"] for c in q_report.get("columns", [])}

    # Sort by first datetime column if available
    dt_cols = [c for c in df.columns if col_roles.get(c) == "datetime"]
    if dt_cols:
        try:
            df = df.sort(dt_cols[0])
        except Exception:
            pass

    gold_fact_path = medallion_parquet_path(dataset_id, "gold", "fact")
    df.write_parquet(gold_fact_path, compression="zstd")
    # Sync legacy current.parquet
    df.write_parquet(settings.datasets_dir / dataset_id / "current.parquet", compression="zstd")

    measures = [c for c in df.columns if col_roles.get(c) == "measure" and df[c].dtype.is_numeric()]
    dimensions = [
        c for c in df.columns
        if col_roles.get(c) in ("dimension", "datetime") and 1 < df[c].n_unique() <= 200
    ]

    pre_aggs: List[Dict[str, Any]] = []
    if measures:
        for dim in dimensions[:4]:
            agg_exprs = [pl.len().alias("row_count")]
            for m in measures[:6]:
                agg_exprs.append(pl.col(m).sum().alias(f"sum_{m}"))
                agg_exprs.append(pl.col(m).mean().alias(f"avg_{m}"))
            agg_df = df.group_by(dim).agg(agg_exprs).sort("row_count", descending=True)
            agg_name = f"agg_{dim}"
            agg_path = medallion_parquet_path(dataset_id, "gold", agg_name)
            agg_df.write_parquet(agg_path, compression="zstd")
            pre_aggs.append({
                "table_name": agg_name,
                "dimension": dim,
                "row_count": agg_df.height,
                "path": str(agg_path),
            })

    gold_schema = {
        "dataset_id": dataset_id,
        "fact_table": str(gold_fact_path),
        "row_count": df.height,
        "column_count": df.width,
        "parquet_size_bytes": gold_fact_path.stat().st_size,
        "columns": [
            {
                "name": c,
                "dtype": str(df[c].dtype),
                "semantic_role": col_roles.get(c, "measure" if df[c].dtype.is_numeric() else "dimension"),
            }
            for c in df.columns
        ],
        "pre_aggregations": pre_aggs,
    }
    schema_path = meta_dir / "gold_schema.json"
    schema_path.write_text(json.dumps(gold_schema, indent=2), encoding="utf-8")

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "dataset_id": dataset_id,
        "gold_path": str(gold_fact_path),
        "gold_schema": gold_schema,
        "duration_ms": elapsed_ms,
    }
