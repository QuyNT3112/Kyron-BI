import shutil
import uuid
from pathlib import Path
from typing import Optional
import polars as pl
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel

from app.config import settings
from app.security import verify_internal_token
from app.services.ingestion import (
    dataset_parquet_path,
    inspect_file_sheets,
    load_file_to_polars,
    profile_dataframe,
    save_dataset_parquet,
)
from app.services.export_service import (
    export_report_to_pdf_bytes,
    export_rows_to_csv_bytes,
    export_rows_to_excel_bytes,
)

router = APIRouter(prefix="/internal/datasets", tags=["Datasets"], dependencies=[Depends(verify_internal_token)])


@router.post("/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    dataset_id: Optional[str] = Form(default=None),
    sheet_name: Optional[str] = Form(default=None),
    delimiter: Optional[str] = Form(default=None),
    encoding: Optional[str] = Form(default=None),
    has_header: bool = Form(default=True),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    ext = Path(file.filename).suffix.lower().lstrip(".")
    upload_id = str(uuid.uuid4())
    temp_path = settings.uploads_dir / f"{upload_id}_{file.filename}"

    try:
        with temp_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        sheets_info = inspect_file_sheets(temp_path, ext)
        df, meta = load_file_to_polars(
            temp_path,
            ext,
            sheet_name=sheet_name,
            delimiter=delimiter,
            encoding=encoding,
            has_header=has_header,
        )
        ds_id, orig_path, curr_path = save_dataset_parquet(df, dataset_id=dataset_id)
        prof = profile_dataframe(df)

        return {
            "dataset_id": ds_id,
            "filename": file.filename,
            "ingestion_metadata": {**sheets_info, **meta},
            "profile": prof,
            "preview_rows": df.head(50).to_dicts(),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to ingest file: {exc}")


@router.get("/{dataset_id}/preview")
async def preview_dataset(dataset_id: str, limit: int = 100, offset: int = 0, version: str = "current"):
    path = dataset_parquet_path(dataset_id, version)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = pl.read_parquet(path)
    sliced = df.slice(offset, min(limit, 1000))
    return {
        "dataset_id": dataset_id,
        "total_rows": df.height,
        "total_columns": df.width,
        "columns": [{"name": c, "dtype": str(df[c].dtype)} for c in df.columns],
        "rows": sliced.to_dicts(),
    }


@router.get("/{dataset_id}/profile")
async def get_dataset_profile(dataset_id: str):
    path = dataset_parquet_path(dataset_id, "current")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = pl.read_parquet(path)
    return {"dataset_id": dataset_id, "profile": profile_dataframe(df)}


class ExportRequest(BaseModel):
    format: str = "csv"  # csv | xlsx | pdf
    title: str = "KYRON BI Report"
    subtitle: str = "Generated from live analytical dataset"
    limit: int = 5000


@router.post("/{dataset_id}/export")
async def export_dataset(dataset_id: str, req: ExportRequest):
    path = dataset_parquet_path(dataset_id, "current")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = pl.read_parquet(path).head(req.limit)
    rows = df.to_dicts()

    fmt = req.format.lower()
    if fmt == "csv":
        data = export_rows_to_csv_bytes(rows)
        return Response(content=data, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{dataset_id}.csv"'})
    elif fmt in ("xlsx", "excel"):
        data = export_rows_to_excel_bytes(rows)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{dataset_id}.xlsx"'},
        )
    elif fmt == "pdf":
        data = export_report_to_pdf_bytes(req.title, req.subtitle, rows)
        return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{dataset_id}.pdf"'})
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported export format: {req.format}")
