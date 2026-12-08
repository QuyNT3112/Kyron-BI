"""Pydantic v2 Data Quality & Schema Validation module for Medallion Silver/Gold stages."""

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

import polars as pl
from pydantic import BaseModel, Field

SemanticRole = Literal["datetime", "dimension", "measure", "identifier"]


class ColumnQualityMetric(BaseModel):
    name: str
    dtype: str
    semantic_role: SemanticRole
    null_count: int = Field(ge=0)
    null_pct: float = Field(ge=0.0, le=100.0)
    unique_count: int = Field(ge=0)
    outlier_count: int = Field(default=0, ge=0)
    min_val: Optional[float] = None
    max_val: Optional[float] = None
    mean_val: Optional[float] = None
    sample_values: List[str] = Field(default_factory=list)


class DataQualityReport(BaseModel):
    dataset_id: str
    stage: Literal["bronze", "silver", "gold"] = "silver"
    row_count_raw: int = Field(ge=0)
    row_count_cleaned: int = Field(ge=0)
    column_count: int = Field(ge=0)
    duplicate_rows_removed: int = Field(default=0, ge=0)
    outliers_capped: int = Field(default=0, ge=0)
    overall_completeness_pct: float = Field(ge=0.0, le=100.0)
    quality_score: float = Field(ge=0.0, le=100.0)
    columns: List[ColumnQualityMetric] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    generated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


_NUMERIC_DTYPES = (
    pl.Int8,
    pl.Int16,
    pl.Int32,
    pl.Int64,
    pl.UInt8,
    pl.UInt16,
    pl.UInt32,
    pl.UInt64,
    pl.Float32,
    pl.Float64,
    pl.Decimal,
)
_DATE_DTYPES = (pl.Date, pl.Datetime, pl.Time)


def detect_semantic_role(col_name: str, series: pl.Series, total_rows: int) -> SemanticRole:
    """Classify a column into datetime, identifier, measure, or dimension."""
    name_l = col_name.lower()
    dtype = series.dtype

    if dtype in _DATE_DTYPES or any(
        tok in name_l for tok in ("date", "time", "timestamp", "month", "year", "created_at", "updated_at")
    ):
        if dtype in _DATE_DTYPES or dtype == pl.Utf8:
            return "datetime"

    is_id_name = (
        name_l == "id"
        or name_l.endswith("_id")
        or name_l.startswith("id_")
        or name_l in ("uuid", "key", "pk", "customer_id", "loan_id", "txn_id", "account_id")
    )
    if is_id_name:
        return "identifier"

    if dtype in _NUMERIC_DTYPES:
        # Binary flags or low-cardinality codes like is_npl / exited can act as measures or dimensions;
        # keep numeric columns as measures unless explicitly named as ID.
        if total_rows > 0 and series.n_unique() == total_rows and name_l.endswith("no"):
            return "identifier"
        return "measure"

    return "dimension"


def _count_iqr_outliers(series: pl.Series) -> int:
    clean = series.drop_nulls()
    if clean.len() < 8:
        return 0
    q1 = clean.quantile(0.25)
    q3 = clean.quantile(0.75)
    if q1 is None or q3 is None:
        return 0
    iqr = float(q3) - float(q1)
    if iqr <= 0:
        return 0
    low = float(q1) - 1.5 * iqr
    high = float(q3) + 1.5 * iqr
    return int(((clean < low) | (clean > high)).sum())


def build_data_quality_report(
    dataset_id: str,
    raw_df: pl.DataFrame,
    cleaned_df: pl.DataFrame,
    stage: Literal["bronze", "silver", "gold"] = "silver",
    duplicate_rows_removed: int = 0,
    outliers_capped: int = 0,
) -> DataQualityReport:
    """Validate schema, compute null ratios, detect column roles & outliers, and produce a Pydantic v2 report."""
    total_rows = cleaned_df.height
    total_cells = max(total_rows * max(cleaned_df.width, 1), 1)
    total_nulls = 0
    col_metrics: List[ColumnQualityMetric] = []
    warnings: List[str] = []

    for col in cleaned_df.columns:
        s = cleaned_df[col]
        null_cnt = int(s.null_count())
        total_nulls += null_cnt
        null_pct = round((null_cnt / total_rows * 100.0) if total_rows > 0 else 0.0, 2)
        unique_cnt = int(s.n_unique())
        role = detect_semantic_role(col, s, total_rows)

        outlier_cnt = 0
        min_val = max_val = mean_val = None
        if s.dtype in _NUMERIC_DTYPES and total_rows > 0:
            non_null = s.drop_nulls()
            if non_null.len() > 0:
                min_val = round(float(non_null.min()), 4)
                max_val = round(float(non_null.max()), 4)
                mean_val = round(float(non_null.mean()), 4)
                outlier_cnt = _count_iqr_outliers(s)

        samples = [str(v) for v in s.drop_nulls().head(3).to_list()]
        if null_pct > 20.0:
            warnings.append(f"Column '{col}' has high missing ratio ({null_pct}%).")
        if outlier_cnt > 0 and role == "measure":
            warnings.append(f"Column '{col}' has {outlier_cnt} statistical outlier(s) (IQR).")

        col_metrics.append(
            ColumnQualityMetric(
                name=col,
                dtype=str(s.dtype),
                semantic_role=role,
                null_count=null_cnt,
                null_pct=null_pct,
                unique_count=unique_cnt,
                outlier_count=outlier_cnt,
                min_val=min_val,
                max_val=max_val,
                mean_val=mean_val,
                sample_values=samples,
            )
        )

    completeness = round(100.0 - (total_nulls / total_cells * 100.0), 2)
    dup_penalty = min(15.0, (duplicate_rows_removed / max(raw_df.height, 1)) * 100.0)
    quality_score = round(max(0.0, min(100.0, completeness - dup_penalty * 0.5)), 2)

    return DataQualityReport(
        dataset_id=dataset_id,
        stage=stage,
        row_count_raw=raw_df.height,
        row_count_cleaned=cleaned_df.height,
        column_count=cleaned_df.width,
        duplicate_rows_removed=duplicate_rows_removed,
        outliers_capped=outliers_capped,
        overall_completeness_pct=completeness,
        quality_score=quality_score,
        columns=col_metrics,
        warnings=warnings[:15],
    )


def save_quality_report(report: DataQualityReport, report_path: Path) -> Path:
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
    return report_path


def load_quality_report(report_path: Path) -> Optional[Dict[str, Any]]:
    if not report_path.exists():
        return None
    return json.loads(report_path.read_text(encoding="utf-8"))
