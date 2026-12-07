import json
import re
import zipfile
from pathlib import Path
from typing import Any, Dict, List


def parse_tmdl_text(content: str) -> Dict[str, Any]:
    """Parse TMDL (Tabular Model Definition Language) text into tables, columns, and measures."""
    tables: List[Dict[str, Any]] = []
    measures: List[Dict[str, Any]] = []
    current_table: Dict[str, Any] | None = None

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("///"):
            continue
        if line.startswith("table "):
            t_name = line[6:].strip().strip("'")
            current_table = {"name": t_name, "columns": []}
            tables.append(current_table)
        elif line.startswith("column ") and current_table is not None:
            col_name = line[7:].strip().strip("'")
            current_table["columns"].append(col_name)
        elif line.startswith("measure "):
            m_part = line[8:].strip()
            if "=" in m_part:
                name_part, expr_part = m_part.split("=", 1)
                measures.append({
                    "name": name_part.strip().strip("'"),
                    "dax_expression": expr_part.strip(),
                    "table": current_table["name"] if current_table else None,
                    "conversion_status": "partial_dax_review_required",
                })
    return {"tables": tables, "measures": measures}


def inspect_powerbi_artifact(file_path: Path, filename: str) -> Dict[str, Any]:
    """
    Inspect Power BI artifacts (.pbip, .pbir, .tmdl, .pbit, .pbix) and produce
    a structured diagnostics report of supported, partially supported, and unsupported features.
    """
    ext = Path(filename).suffix.lower()
    supported: List[str] = []
    partially_supported: List[str] = []
    unsupported: List[str] = []
    warnings: List[str] = []
    extracted_tables: List[Dict[str, Any]] = []
    extracted_measures: List[Dict[str, Any]] = []
    extracted_visuals: List[Dict[str, Any]] = []

    if ext == ".tmdl":
        text = file_path.read_text(encoding="utf-8", errors="replace")
        parsed = parse_tmdl_text(text)
        extracted_tables = parsed["tables"]
        extracted_measures = parsed["measures"]
        supported.append(f"TMDL table definitions ({len(extracted_tables)} tables)")
        if extracted_measures:
            partially_supported.append(f"DAX measures ({len(extracted_measures)} found — manual SQL/semantic review needed)")

    elif ext in (".pbir", ".json"):
        raw = json.loads(file_path.read_text(encoding="utf-8", errors="replace"))
        if "visual" in raw or "visualContainers" in raw or "sections" in raw:
            supported.append("PBIR/Report JSON structure detected")
            sections = raw.get("sections", [])
            for sec in sections:
                for vc in sec.get("visualContainers", []):
                    cfg = vc.get("config", {})
                    if isinstance(cfg, str):
                        try:
                            cfg = json.loads(cfg)
                        except Exception:
                            cfg = {}
                    v_type = cfg.get("singleVisual", {}).get("visualType", "unknown")
                    extracted_visuals.append({"visual_type": v_type, "mapped_kyron_type": _map_pbi_visual(v_type)})
        else:
            partially_supported.append("PBIP/PBIR metadata JSON parsed")

    elif ext in (".pbit", ".pbix"):
        if not zipfile.is_zipfile(file_path):
            unsupported.append(f"{ext.upper()} file is not a valid OPC/ZIP archive.")
        else:
            with zipfile.ZipFile(file_path, "r") as zf:
                names = zf.namelist()
                supported.append(f"Archive contents inspected ({len(names)} entries)")

                if "DataModelSchema" in names:
                    raw_bytes = zf.read("DataModelSchema")
                    # DataModelSchema in PBIT is typically UTF-16LE JSON
                    for enc in ("utf-16-le", "utf-8"):
                        try:
                            schema_json = json.loads(raw_bytes.decode(enc).lstrip("\ufeff"))
                            model = schema_json.get("model", {})
                            for tbl in model.get("tables", []):
                                extracted_tables.append({
                                    "name": tbl.get("name"),
                                    "columns": [c.get("name") for c in tbl.get("columns", [])],
                                })
                                for m in tbl.get("measures", []):
                                    extracted_measures.append({
                                        "name": m.get("name"),
                                        "dax_expression": m.get("expression"),
                                        "table": tbl.get("name"),
                                        "conversion_status": "partial_dax_review_required",
                                    })
                            supported.append("DataModelSchema metadata extracted")
                            break
                        except Exception:
                            continue

                if "DataModel" in names:
                    unsupported.append("Binary VertiPaq DataModel inside PBIX is proprietary and cannot be directly read without Analysis Services.")
                    warnings.append("PBIX binary data model requires exporting as PBIT or PBIP/TMDL for full schema & data extraction.")

                if "Report/Layout" in names:
                    raw_layout = zf.read("Report/Layout")
                    for enc in ("utf-16-le", "utf-8"):
                        try:
                            layout = json.loads(raw_layout.decode(enc).lstrip("\ufeff"))
                            for sec in layout.get("sections", []):
                                for vc in sec.get("visualContainers", []):
                                    cfg_str = vc.get("config", "{}")
                                    try:
                                        cfg = json.loads(cfg_str) if isinstance(cfg_str, str) else cfg_str
                                        v_type = cfg.get("singleVisual", {}).get("visualType", "unknown")
                                        extracted_visuals.append({
                                            "visual_type": v_type,
                                            "mapped_kyron_type": _map_pbi_visual(v_type),
                                        })
                                    except Exception:
                                        pass
                            supported.append(f"Report/Layout parsed ({len(extracted_visuals)} visuals found)")
                            break
                        except Exception:
                            continue

                if "DataMashup" in names:
                    partially_supported.append("Power Query M DataMashup binary detected (requires M-to-Polars manual mapping).")
    else:
        unsupported.append(f"File extension '{ext}' is not a recognized Power BI artifact.")

    return {
        "filename": filename,
        "format": ext.lstrip("."),
        "compatibility_disclaimer": "KYRON BI provides partial structural import and diagnostics. 100% Power BI / DAX / VertiPaq parity is not claimed.",
        "diagnostics": {
            "supported": supported,
            "partially_supported": partially_supported,
            "unsupported": unsupported,
            "warnings": warnings,
        },
        "extracted": {
            "tables": extracted_tables,
            "measures": extracted_measures,
            "visuals": extracted_visuals,
        },
    }


def _map_pbi_visual(pbi_type: str) -> str:
    mapping = {
        "clusteredColumnChart": "bar",
        "clusteredBarChart": "horizontal_bar",
        "stackedColumnChart": "stacked_bar",
        "lineChart": "line",
        "areaChart": "area",
        "pieChart": "pie",
        "donutChart": "donut",
        "scatterChart": "scatter",
        "treemap": "treemap",
        "waterfallChart": "waterfall",
        "funnel": "funnel",
        "gauge": "gauge",
        "card": "kpi",
        "tableEx": "table",
        "pivotTable": "matrix",
    }
    return mapping.get(pbi_type, "unsupported_custom_visual")
