import concurrent.futures
import os
import platform
import time
import polars as pl
from app.core.duckdb_manager import query_engine
from app.services.etl import run_etl_pipeline
from app.services.ingestion import save_dataset_parquet, dataset_parquet_path


def run_benchmarks():
    n_rows = 100_000
    print(f"KYRON BI Benchmark | Platform: {platform.platform()} | CPUs: {os.cpu_count()} | Rows: {n_rows:,}")

    # 1. Ingestion & Parquet write
    t0 = time.perf_counter()
    df = pl.DataFrame({
        "id": list(range(n_rows)),
        "branch": [f"Branch_{i % 12}" for i in range(n_rows)],
        "segment": [f"Seg_{i % 4}" for i in range(n_rows)],
        "amount": [float((i % 500) * 12.5 + 100.0) for i in range(n_rows)],
    })
    ds_id, _, curr_path = save_dataset_parquet(df, dataset_id="bench_100k")
    ingest_ms = round((time.perf_counter() - t0) * 1000, 2)
    print(f"1. Ingestion + Parquet Save (100k rows): {ingest_ms} ms")

    # 2. Polars ETL Pipeline
    t1 = time.perf_counter()
    run_etl_pipeline(
        ds_id,
        steps=[
            {"op": "filter_rows", "params": {"column": "amount", "operator": ">", "value": 200}},
            {"op": "add_calculated_column", "params": {"left_column": "amount", "operator": "*", "right_value": 1.1, "target_column": "amount_taxed"}},
        ],
        commit=True,
    )
    etl_ms = round((time.perf_counter() - t1) * 1000, 2)
    print(f"2. Polars ETL Pipeline (filter + calc + profile + commit): {etl_ms} ms")

    # 3. DuckDB SQL Aggregation
    sql = 'SELECT branch, segment, COUNT(*) AS cnt, SUM(amount_taxed) AS total_amt FROM bench GROUP BY branch, segment ORDER BY total_amt DESC'
    res = query_engine.execute_query(sql, tables={"bench": curr_path})
    print(f"3. DuckDB Aggregation Query (48 groups): {res['execution_time_ms']} ms (rows={res['row_count']})")

    # 4. Concurrent Queries (10 parallel)
    t3 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        futs = [ex.submit(query_engine.execute_query, sql, {"bench": curr_path}) for _ in range(10)]
        results = [f.result() for f in futs]
    conc_ms = round((time.perf_counter() - t3) * 1000, 2)
    print(f"4. 10 Concurrent DuckDB Queries: {conc_ms} ms total (avg {round(conc_ms / 10, 2)} ms/query)")


if __name__ == "__main__":
    run_benchmarks()
