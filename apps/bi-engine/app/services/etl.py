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
