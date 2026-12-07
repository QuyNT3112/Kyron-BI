from typing import Any, Dict, List, Optional
import numpy as np
import polars as pl
from app.services.ingestion import dataset_parquet_path


def run_descriptive_analytics(dataset_id: str, column: str, group_by: Optional[str] = None) -> Dict[str, Any]:
    df = pl.read_parquet(dataset_parquet_path(dataset_id, "current"))
    if column not in df.columns:
        raise ValueError(f"Column '{column}' not found.")

    if group_by and group_by in df.columns:
        grouped = (
            df.group_by(group_by)
            .agg([
                pl.col(column).count().alias("count"),
                pl.col(column).sum().alias("sum"),
                pl.col(column).mean().alias("mean"),
                pl.col(column).min().alias("min"),
                pl.col(column).max().alias("max"),
            ])
            .sort("sum", descending=True)
            .head(50)
        )
        return {"type": "grouped_descriptive", "data_classification": "actual_observations", "rows": grouped.to_dicts()}

    s = df[column].drop_nulls()
    if s.dtype.is_numeric():
        arr = s.to_numpy()
        return {
            "type": "numeric_summary",
            "data_classification": "actual_observations",
            "count": int(len(arr)),
            "sum": float(np.sum(arr)),
            "mean": float(np.mean(arr)),
            "median": float(np.median(arr)),
            "std": float(np.std(arr)),
            "min": float(np.min(arr)),
            "max": float(np.max(arr)),
            "p25": float(np.percentile(arr, 25)),
            "p75": float(np.percentile(arr, 75)),
        }
    else:
        vc = s.value_counts().sort("count", descending=True).head(25)
        return {"type": "categorical_distribution", "data_classification": "actual_observations", "rows": vc.to_dicts()}


def run_correlation_analysis(dataset_id: str, columns: Optional[List[str]] = None) -> Dict[str, Any]:
    df = pl.read_parquet(dataset_parquet_path(dataset_id, "current"))
    num_cols = [c for c in (columns or df.columns) if c in df.columns and df[c].dtype.is_numeric()]
    if len(num_cols) < 2:
        return {"columns": num_cols, "matrix": [], "note": "Need at least 2 numeric columns for correlation."}

    sub = df.select(num_cols).drop_nulls()
    if sub.height < 3:
        return {"columns": num_cols, "matrix": [], "note": "Not enough non-null rows."}

    mat = np.corrcoef(sub.to_numpy().T)
    pairs = []
    for i in range(len(num_cols)):
        for j in range(i + 1, len(num_cols)):
            val = float(mat[i, j]) if not np.isnan(mat[i, j]) else 0.0
            pairs.append({"col_a": num_cols[i], "col_b": num_cols[j], "pearson_r": round(val, 4)})
    pairs.sort(key=lambda x: abs(x["pearson_r"]), reverse=True)

    return {
        "data_classification": "statistical_estimates",
        "columns": num_cols,
        "matrix": [[round(float(v) if not np.isnan(v) else 0.0, 4) for v in row] for row in mat],
        "top_correlations": pairs[:15],
    }


def run_anomaly_detection(
    dataset_id: str,
    value_column: str,
    date_column: Optional[str] = None,
    z_threshold: float = 2.5,
) -> Dict[str, Any]:
    df = pl.read_parquet(dataset_parquet_path(dataset_id, "current"))
    if value_column not in df.columns:
        raise ValueError(f"Column '{value_column}' not found.")

    if date_column and date_column in df.columns:
        df = df.sort(date_column)

    s = df[value_column].cast(pl.Float64)
    mean_val = float(s.mean() or 0.0)
    std_val = float(s.std() or 1.0) or 1.0

    df_z = df.with_columns(((pl.col(value_column).cast(pl.Float64) - mean_val) / std_val).alias("z_score"))
    anomalies = df_z.filter(pl.col("z_score").abs() >= z_threshold).head(100)

    return {
        "data_classification": "statistical_estimates",
        "method": "z_score",
        "threshold": z_threshold,
        "mean": round(mean_val, 4),
        "std": round(std_val, 4),
        "anomaly_count": anomalies.height,
        "anomalies": anomalies.to_dicts(),
    }


def run_forecast(
    dataset_id: str,
    date_column: str,
    value_column: str,
    periods: int = 6,
) -> Dict[str, Any]:
    """
    Time-series linear trend + residual confidence interval forecast.
    Clearly labels historical observations vs forecasted estimates.
    """
    df = pl.read_parquet(dataset_parquet_path(dataset_id, "current"))
    if date_column not in df.columns or value_column not in df.columns:
        raise ValueError("Specified date or value column not found.")

    agg = (
        df.group_by(date_column)
        .agg(pl.col(value_column).cast(pl.Float64).sum().alias("value"))
        .sort(date_column)
    )
    if agg.height < 3:
        raise ValueError("Need at least 3 time periods to generate a forecast.")

    y = agg["value"].to_numpy()
    x = np.arange(len(y), dtype=float)
    slope, intercept = np.polyfit(x, y, 1)
    y_hat = slope * x + intercept
    residuals = y - y_hat
    std_err = float(np.std(residuals))

    historical = [
        {
            "period": str(row[date_column]),
            "actual": round(float(row["value"]), 2),
            "fitted": round(float(y_hat[idx]), 2),
            "kind": "actual_observation",
        }
        for idx, row in enumerate(agg.to_dicts())
    ]

    forecasts = []
    for step in range(1, periods + 1):
        fx = len(y) - 1 + step
        pred = float(slope * fx + intercept)
        margin = 1.96 * std_err * (1 + 0.1 * step)
        forecasts.append({
            "period": f"Forecast +{step}",
            "forecast": round(pred, 2),
            "lower_95": round(pred - margin, 2),
            "upper_95": round(pred + margin, 2),
            "kind": "forecast_estimate",
        })

    return {
        "data_classification": "forecasts_and_actuals",
        "model": "linear_trend_with_95_ci",
        "slope_per_period": round(float(slope), 4),
        "historical": historical,
        "forecast": forecasts,
    }


def run_what_if_simulation(
    base_metrics: Dict[str, float],
    adjustments: Dict[str, float],
) -> Dict[str, Any]:
    """Prescriptive What-If / Sensitivity simulation."""
    results = {}
    for k, base_val in base_metrics.items():
        pct_change = adjustments.get(k, 0.0)
        new_val = base_val * (1.0 + pct_change / 100.0)
        results[k] = {
            "baseline": round(base_val, 2),
            "adjustment_pct": pct_change,
            "simulated": round(new_val, 2),
            "delta": round(new_val - base_val, 2),
        }
    return {"data_classification": "hypothetical_simulation", "scenarios": results}
