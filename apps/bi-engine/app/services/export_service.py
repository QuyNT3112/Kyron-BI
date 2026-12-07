import io
from pathlib import Path
from typing import Any, Dict, List
import openpyxl
import polars as pl
from reportlab.lib.pagesizes import letter, landscape
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors


def export_rows_to_csv_bytes(rows: List[Dict[str, Any]]) -> bytes:
    if not rows:
        return b""
    df = pl.DataFrame(rows)
    return df.write_csv().encode("utf-8")


def export_rows_to_excel_bytes(rows: List[Dict[str, Any]], sheet_name: str = "KYRON_BI_Export") -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]
    if rows:
        headers = list(rows[0].keys())
        ws.append(headers)
        for r in rows:
            ws.append([r.get(h) for h in headers])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_report_to_pdf_bytes(title: str, subtitle: str, rows: List[Dict[str, Any]]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(letter))
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"KYRON BI — {title}", styles["Title"]),
        Paragraph(subtitle, styles["Normal"]),
        Spacer(1, 14),
    ]
    if rows:
        headers = list(rows[0].keys())[:10]
        table_data = [headers] + [[str(r.get(h, ""))[:32] for h in headers] for r in rows[:80]]
        t = Table(table_data)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ]))
        elements.append(t)
    doc.build(elements)
    return buf.getvalue()
