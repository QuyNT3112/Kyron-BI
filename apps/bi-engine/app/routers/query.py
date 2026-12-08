from pathlib import Path
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.core.duckdb_manager import SafeAggregationRequest, query_engine
from app.security import verify_internal_token
from app.services.ingestion import dataset_parquet_path, medallion_parquet_path
from app.services.modeling import generate_date_table, suggest_relationships
from app.services.semantic import execute_semantic_query

router = APIRouter(prefix="/internal/query", tags=["Query & Modeling"], dependencies=[Depends(verify_internal_token)])


class SQLQueryRequest(BaseModel):
    sql: str
    datasets: Dict[str, str]  # table_alias -> dataset_id
    max_rows: int = 10000
    rls_filters: Optional[List[Dict[str, Any]]] = None
    restricted_columns: Optional[List[str]] = None


class SemanticQueryRequest(BaseModel):
    tables: List[Dict[str, Any]]
    relationships: List[Dict[str, Any]] = []
    measures: List[Dict[str, Any]] = []
    selected_measures: List[str] = []
    dimensions: Optional[List[str]] = None
    filters: Optional[List[Dict[str, Any]]] = None
    order_by: Optional[List[Dict[str, str]]] = None
    limit: int = 1000
    rls_filters: Optional[List[Dict[str, Any]]] = None
    restricted_columns: Optional[List[str]] = None


class SuggestRelationshipsRequest(BaseModel):
    datasets: List[Dict[str, Any]]


@router.post("/sql")
async def run_sql(req: SQLQueryRequest):
    try:
        tables: Dict[str, Path] = {
            alias: dataset_parquet_path(ds_id, "current")
            for alias, ds_id in req.datasets.items()
        }
        return query_engine.execute_query(
            sql=req.sql,
            tables=tables,
            max_rows=req.max_rows,
            rls_filters=req.rls_filters,
            restricted_columns=req.restricted_columns,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Query error: {exc}")


@router.post("/semantic")
async def run_semantic(req: SemanticQueryRequest):
    try:
        return execute_semantic_query(
            tables_meta=req.tables,
            relationships=req.relationships,
            measures=req.measures,
            selected_measures=req.selected_measures,
            dimensions=req.dimensions,
            filters=req.filters,
            order_by=req.order_by,
            limit=req.limit,
            rls_filters=req.rls_filters,
            restricted_columns=req.restricted_columns,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Semantic query error: {exc}")


@router.post("/modeling/suggest-relationships")
async def api_suggest_relationships(req: SuggestRelationshipsRequest):
    return {"suggestions": suggest_relationships(req.datasets)}


@router.post("/modeling/date-table")
async def api_generate_date_table(start_year: int = 2022, end_year: int = 2027):
    return generate_date_table(start_year=start_year, end_year=end_year)


@router.post("/aggregate")
async def run_safe_aggregation(req: SafeAggregationRequest, use_cache: bool = True):
    try:
        gold_path = medallion_parquet_path(req.dataset_id, "gold", "fact")
        if not gold_path.exists():
            gold_path = dataset_parquet_path(req.dataset_id, "current")
        return query_engine.execute_safe_aggregation(req, gold_path, use_cache=use_cache)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Aggregation error: {exc}")
