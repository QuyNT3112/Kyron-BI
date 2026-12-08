import concurrent.futures
import json
import os
from pathlib import Path
import platform
import time

import polars as pl

from app.core.duckdb_manager import SafeAggregationRequest, query_engine
from app.services.banking_samples import build_banking_sample_dataframe
from app.services.etl import run_gold_etl, run_silver_etl
from app.services.ingestion import medallion_parquet_path, save_bronze_parquet


def run_benchmarks(n_rows: int = 100_000, output_json: bool = True) -> dict:
    print(f"KYRON BI Benchmark | Platform: {platform.platform()} | CPUs: {os.cpu_count()} | Rows: {n_rows:,}")

    # 1. Bronze Ingestion (Synthetic Banking Credit Risk 100k rows)
    t0 = time.perf_counter()
    df = build_banking_sample_dataframe("credit_risk", rows=n_rows)
    ds_id, bronze_path = save_bronze_parquet(df, dataset_id="bench_medallion_100k")
    bronze_ms = round((time.perf_counter() - t0) * 1000, 2)
    print(f"1. Bronze Ingestion (100k rows -> Parquet): {bronze_ms} ms")

    # 2. Silver ETL (Cleaning + Typing + Pydantic Data Quality Report)
    silver_res = run_silver_etl(ds_id)
    silver_ms = silver_res["duration_ms"]
    print(f"2. Silver ETL + Data Quality Report: {silver_ms} ms (Quality Score={silver_res['quality_report']['quality_score']}%)")

    # 3. Gold ETL (Parquet ZSTD + Row-Group Sort + Pre-Aggregations)
    gold_res = run_gold_etl(ds_id)
    gold_ms = gold_res["duration_ms"]
    gold_path = medallion_parquet_path(ds_id, "gold", "fact")
    print(f"3. Gold ETL + Pre-Aggregations: {gold_ms} ms")

    # 4. DuckDB Cold Query (Safe Aggregation directly on Gold Parquet)
    query_engine.cache.invalidate_dataset(ds_id)
    agg_req = SafeAggregationRequest(
        dataset_id=ds_id,
        dimension="branch_name",
        metric="loan_amount",
        aggregation="SUM",
        limit=20,
    )
    cold_res = query_engine.execute_safe_aggregation(agg_req, gold_path, use_cache=True)
    print(f"4. DuckDB Cold Safe-Aggregation Query: {cold_res['execution_time_ms']} ms (rows={cold_res['row_count']})")

    # 5. DuckDB Cached Query
    t_cache = time.perf_counter()
    cached_res = query_engine.execute_safe_aggregation(agg_req, gold_path, use_cache=True)
    cache_ms = round((time.perf_counter() - t_cache) * 1000, 3)
    print(f"5. DuckDB Cached Query: {cache_ms} ms (cache_hit={cached_res['cache_hit']})")

    # 6. Concurrent DuckDB Queries (10 parallel)
    sql = 'SELECT branch_name, customer_segment, COUNT(*) AS cnt, SUM(loan_amount) AS total_amt FROM gold_fact GROUP BY branch_name, customer_segment ORDER BY total_amt DESC'
    t3 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        futs = [ex.submit(query_engine.execute_query, sql, {"gold_fact": gold_path}) for _ in range(10)]
        [f.result() for f in futs]
    conc_ms = round((time.perf_counter() - t3) * 1000, 2)
    print(f"6. 10 Concurrent DuckDB Queries: {conc_ms} ms total (avg {round(conc_ms / 10, 2)} ms/query)")

    summary = {
        "rows": n_rows,
        "platform": platform.platform(),
        "cpus": os.cpu_count(),
        "bronze_ingestion_ms": bronze_ms,
        "silver_etl_ms": silver_ms,
        "gold_etl_ms": gold_ms,
        "total_etl_ms": round(bronze_ms + silver_ms + gold_ms, 2),
        "duckdb_cold_query_ms": cold_res["execution_time_ms"],
        "duckdb_cached_query_ms": cache_ms,
        "duckdb_10_concurrent_ms": conc_ms,
        "quality_score": silver_res["quality_report"]["quality_score"],
    }
    if output_json:
        out_path = Path(__file__).resolve().parent / "benchmark_results.json"
        out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print(f"Saved JSON benchmark report -> {out_path}")
    return summary


if __name__ == "__main__":
    run_benchmarks()
