import csv
import io
import json
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
import pdfplumber
import polars as pl
from app.config import settings


def dataset_parquet_path(dataset_id: str, version: str = "current") -> Path:
    d = settings.datasets_dir / dataset_id
    d.mkdir(parents=True, exist_ok=True)
    if version == "current":
        gold_fact = d / "gold" / "fact.parquet"
        if gold_fact.exists():
            return gold_fact
    if version == "original":
        bronze_raw = d / "bronze" / "raw.parquet"
        if bronze_raw.exists():
            return bronze_raw
    return d / f"{version}.parquet"


def medallion_dir(dataset_id: str, layer: str) -> Path:
    """Return (and create) a Medallion layer directory: bronze | silver | gold | metadata."""
    p = settings.datasets_dir / dataset_id / layer
    p.mkdir(parents=True, exist_ok=True)
    return p


def medallion_parquet_path(dataset_id: str, layer: str, table_name: Optional[str] = None) -> Path:
    default_names = {"bronze": "raw", "silver": "cleaned", "gold": "fact"}
    name = table_name or default_names.get(layer, "data")
    return medallion_dir(dataset_id, layer) / f"{name}.parquet"


def detect_delimiter(sample_text: str) -> str:
    try:
        dialect = csv.Sniffer().sniff(sample_text[:4096], delimiters=",;\t|")
        return dialect.delimiter
    except Exception:
        return ","


def detect_encoding(raw_bytes: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            raw_bytes[:65536].decode(enc)
            return enc
        except UnicodeDecodeError:
            continue
    return "latin-1"


def inspect_file_sheets(file_path: Path, extension: str) -> Dict[str, Any]:
    ext = extension.lower().lstrip(".")
    if ext in ("xlsx", "xlsm"):
        wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
        sheets = wb.sheetnames
        wb.close()
        return {"format": ext, "sheets": sheets, "extraction_method": "excel_openpyxl"}
    elif ext == "xls":
        import xlrd
        wb = xlrd.open_workbook(str(file_path))
        return {"format": ext, "sheets": wb.sheet_names(), "extraction_method": "excel_xlrd"}
    elif ext == "pdf":
        tables_found = []
        with pdfplumber.open(str(file_path)) as pdf:
            for idx, page in enumerate(pdf.pages):
                page_tables = page.extract_tables() or []
                for t_idx, _ in enumerate(page_tables):
                    tables_found.append(f"page_{idx + 1}_table_{t_idx + 1}")
        return {
            "format": "pdf",
            "sheets": tables_found,
            "extraction_method": "pdf_tabular_extraction",
            "ocr_supported": False,
            "note": (
                "Tabular extraction via pdfplumber succeeded."
                if tables_found
                else "No embedded vector tables detected. Scanned/image PDFs requiring OCR are not supported without an OCR engine."
            ),
        }
    else:
        return {"format": ext, "sheets": ["default"], "extraction_method": "direct_parse"}


def load_file_to_polars(
    file_path: Path,
    extension: str,
    sheet_name: Optional[str] = None,
    delimiter: Optional[str] = None,
    encoding: Optional[str] = None,
    has_header: bool = True,
) -> Tuple[pl.DataFrame, Dict[str, Any]]:
    ext = extension.lower().lstrip(".")
    metadata: Dict[str, Any] = {"format": ext}

    if ext in ("csv", "txt", "tsv"):
        raw = file_path.read_bytes()
        enc = encoding or detect_encoding(raw)
        text = raw.decode(enc, errors="replace")
        delim = delimiter or ("\t" if ext == "tsv" else detect_delimiter(text))
        df = pl.read_csv(
            io.BytesIO(text.encode("utf-8")),
            separator=delim,
            has_header=has_header,
            infer_schema_length=10000,
            try_parse_dates=True,
            ignore_errors=True,
        )
        metadata["encoding"] = enc
        metadata["delimiter"] = delim

    elif ext in ("xlsx", "xlsm"):
        wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
        target = sheet_name or wb.sheetnames[0]
        ws = wb[target]
        rows = list(ws.iter_rows(values_only=True))
        wb.close()
        if not rows:
            df = pl.DataFrame()
        else:
            headers = [
                str(h).strip() if h is not None and str(h).strip() else f"col_{i+1}"
                for i, h in enumerate(rows[0])
            ] if has_header else [f"col_{i+1}" for i in range(len(rows[0]))]
            data_rows = rows[1:] if has_header else rows
            records = [
                {headers[i]: (row[i] if i < len(row) else None) for i in range(len(headers))}
                for row in data_rows
            ]
            df = pl.DataFrame(records, infer_schema_length=5000)
        metadata["sheet"] = target

    elif ext == "xls":
        import xlrd
        wb = xlrd.open_workbook(str(file_path))
        target = sheet_name or wb.sheet_names()[0]
        ws = wb.sheet_by_name(target)
        rows = [ws.row_values(r) for r in range(ws.nrows)]
        if not rows:
            df = pl.DataFrame()
        else:
            headers = [
                str(h).strip() if str(h).strip() else f"col_{i+1}"
                for i, h in enumerate(rows[0])
            ] if has_header else [f"col_{i+1}" for i in range(len(rows[0]))]
            data_rows = rows[1:] if has_header else rows
            records = [{headers[i]: row[i] for i in range(len(headers))} for row in data_rows]
            df = pl.DataFrame(records, infer_schema_length=5000)
        metadata["sheet"] = target

    elif ext == "json":
        raw_text = file_path.read_text(encoding="utf-8-sig")
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict):
            # Look for first list value
            for v in parsed.values():
                if isinstance(v, list):
                    parsed = v
                    break
            else:
                parsed = [parsed]
        df = pl.DataFrame(parsed, infer_schema_length=5000)

    elif ext == "xml":
        tree = ET.parse(str(file_path))
        root = tree.getroot()
        records = []
        for child in root:
            rec: Dict[str, Any] = dict(child.attrib)
            for sub in child:
                rec[sub.tag] = sub.text
            if not rec and child.text:
                rec[child.tag] = child.text
            if rec:
                records.append(rec)
        df = pl.DataFrame(records, infer_schema_length=5000) if records else pl.DataFrame()

    elif ext == "parquet":
        df = pl.read_parquet(file_path)

    elif ext == "pdf":
        all_tables: List[List[List[Any]]] = []
        with pdfplumber.open(str(file_path)) as pdf:
            for page in pdf.pages:
                for tbl in page.extract_tables() or []:
                    if tbl and len(tbl) > 1:
                        all_tables.append(tbl)
        if not all_tables:
            raise ValueError("No structured tables found in PDF (OCR is not enabled for scanned PDFs).")
        idx = 0
        if sheet_name and sheet_name.startswith("page_"):
            try:
                # pick matching index if possible
                idx = min(int(sheet_name.split("_")[-1]) - 1, len(all_tables) - 1)
            except Exception:
                idx = 0
        chosen = all_tables[idx]
        headers = [
            str(h).strip().replace("\n", " ") if h else f"col_{i+1}"
            for i, h in enumerate(chosen[0])
        ]
        records = [
            {headers[i]: (row[i] if i < len(row) else None) for i in range(len(headers))}
            for row in chosen[1:]
        ]
        df = pl.DataFrame(records, infer_schema_length=5000)
        metadata["extraction_method"] = "pdf_tabular_extraction"
    else:
        raise ValueError(f"Unsupported file format: .{ext}")

    # Normalize column names (strip whitespace)
    clean_cols = {}
    seen = set()
    for col in df.columns:
        base = col.strip() or "column"
        name = base
        counter = 1
        while name in seen:
            name = f"{base}_{counter}"
            counter += 1
        seen.add(name)
        clean_cols[col] = name
    if clean_cols:
        df = df.rename(clean_cols)

    return df, metadata


def profile_dataframe(df: pl.DataFrame) -> Dict[str, Any]:
    """Generate comprehensive column-level data profile."""
    row_count = df.height
    col_count = df.width
    columns_profile = []

    for col_name in df.columns:
        series = df[col_name]
        dtype_str = str(series.dtype)
        null_count = int(series.null_count())
        non_null = row_count - null_count
        distinct_count = int(series.n_unique())
        is_unique = distinct_count == row_count and null_count == 0 and row_count > 0

        col_info: Dict[str, Any] = {
            "name": col_name,
            "dtype": dtype_str,
            "null_count": null_count,
            "null_pct": round((null_count / row_count) * 100, 2) if row_count else 0.0,
            "distinct_count": distinct_count,
            "is_key_candidate": is_unique,
            "role": "measure" if series.dtype.is_numeric() else "dimension",
        }

        if non_null > 0:
            try:
                if series.dtype.is_numeric():
                    col_info["min"] = float(series.min()) if series.min() is not None else None
                    col_info["max"] = float(series.max()) if series.max() is not None else None
                    col_info["mean"] = round(float(series.mean()), 4) if series.mean() is not None else None
                    col_info["std"] = round(float(series.std()), 4) if series.std() is not None else None
                    col_info["sum"] = float(series.sum()) if series.sum() is not None else None
                else:
                    col_info["min"] = str(series.min())
                    col_info["max"] = str(series.max())
            except Exception:
                pass
            col_info["sample_values"] = [
                str(v) for v in series.drop_nulls().head(5).to_list()
            ]
        else:
            col_info["sample_values"] = []

        columns_profile.append(col_info)

    return {
        "row_count": row_count,
        "column_count": col_count,
        "columns": columns_profile,
    }


def save_bronze_parquet(df: pl.DataFrame, dataset_id: Optional[str] = None) -> Tuple[str, Path]:
    ds_id = dataset_id or str(uuid.uuid4())
    bronze_path = medallion_parquet_path(ds_id, "bronze", "raw")
    df.write_parquet(bronze_path, compression="snappy")
    # Keep legacy original.parquet pointer
    legacy_orig = settings.datasets_dir / ds_id / "original.parquet"
    df.write_parquet(legacy_orig, compression="snappy")
    return ds_id, bronze_path


def save_dataset_parquet(df: pl.DataFrame, dataset_id: Optional[str] = None) -> Tuple[str, Path, Path]:
    ds_id = dataset_id or str(uuid.uuid4())
    bronze_path = medallion_parquet_path(ds_id, "bronze", "raw")
    gold_path = medallion_parquet_path(ds_id, "gold", "fact")
    if not bronze_path.exists():
        df.write_parquet(bronze_path, compression="snappy")
    df.write_parquet(gold_path, compression="snappy")
    # Keep legacy original/current paths for backward compatibility
    legacy_orig = settings.datasets_dir / ds_id / "original.parquet"
    legacy_curr = settings.datasets_dir / ds_id / "current.parquet"
    if not legacy_orig.exists():
        df.write_parquet(legacy_orig, compression="snappy")
    df.write_parquet(legacy_curr, compression="snappy")
    return ds_id, bronze_path, gold_path
