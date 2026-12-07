from typing import Any, Dict, List
import polars as pl
from app.services.ingestion import dataset_parquet_path, save_dataset_parquet
from datetime import date, timedelta


def suggest_relationships(datasets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Analyze multiple datasets to suggest relational links based on:
    - Matching/similar column names (e.g., customer_id, branch_id)
    - Compatible data types
    - Uniqueness (key candidates) and value overlap
    Never silently creates relationships; returns suggestions for user review.
    """
    loaded: Dict[str, pl.DataFrame] = {}
    for ds in datasets:
        ds_id = ds["id"]
        path = dataset_parquet_path(ds_id, "current")
        if path.exists():
            loaded[ds_id] = pl.read_parquet(path)

    suggestions: List[Dict[str, Any]] = []
    ds_ids = list(loaded.keys())

    for i in range(len(ds_ids)):
        for j in range(i + 1, len(ds_ids)):
            id_a, id_b = ds_ids[i], ds_ids[j]
            df_a, df_b = loaded[id_a], loaded[id_b]

            for col_a in df_a.columns:
                for col_b in df_b.columns:
                    norm_a = col_a.lower().strip()
                    norm_b = col_b.lower().strip()
                    if norm_a != norm_b and not (norm_a.endswith("_id") and norm_a == norm_b):
                        continue

                    # Check type compatibility
                    if df_a[col_a].dtype.is_numeric() != df_b[col_b].dtype.is_numeric():
                        continue

                    vals_a = set(df_a[col_a].drop_nulls().head(1000).to_list())
                    vals_b = set(df_b[col_b].drop_nulls().head(1000).to_list())
                    if not vals_a or not vals_b:
                        continue

                    overlap = len(vals_a & vals_b)
                    overlap_ratio = overlap / max(1, min(len(vals_a), len(vals_b)))
                    if overlap_ratio < 0.1:
                        continue

                    uniq_a = df_a[col_a].n_unique() == df_a.height and df_a[col_a].null_count() == 0
                    uniq_b = df_b[col_b].n_unique() == df_b.height and df_b[col_b].null_count() == 0

                    if uniq_a and uniq_b:
                        cardinality = "one_to_one"
                    elif uniq_a and not uniq_b:
                        cardinality = "one_to_many"
                    elif not uniq_a and uniq_b:
                        cardinality = "many_to_one"
                    else:
                        cardinality = "many_to_many"

                    suggestions.append({
                        "from_dataset_id": id_a,
                        "from_column": col_a,
                        "to_dataset_id": id_b,
                        "to_column": col_b,
                        "cardinality": cardinality,
                        "filter_direction": "single",
                        "confidence": round(min(0.99, 0.5 + 0.5 * overlap_ratio), 2),
                        "overlap_sample_ratio": round(overlap_ratio, 2),
                    })

    return suggestions


def generate_date_table(start_year: int = 2022, end_year: int = 2027) -> Dict[str, Any]:
    """Generate a standard BI Date Dimension table and save as Parquet."""
    start = date(start_year, 1, 1)
    end = date(end_year, 12, 31)
    rows = []
    cur = start
    while cur <= end:
        rows.append({
            "date_key": cur.isoformat(),
            "year": cur.year,
            "quarter": f"Q{(cur.month - 1) // 3 + 1}",
            "month_num": cur.month,
            "month_name": cur.strftime("%b"),
            "year_month": cur.strftime("%Y-%m"),
            "day_of_week": cur.strftime("%a"),
            "is_weekend": cur.weekday() >= 5,
        })
        cur += timedelta(days=1)

    df = pl.DataFrame(rows)
    ds_id, _, curr_path = save_dataset_parquet(df)
    return {"dataset_id": ds_id, "row_count": df.height, "path": str(curr_path)}
