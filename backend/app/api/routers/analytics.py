from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user
from app.core.database import get_db
from app.models import Client, User
from app.services.analytics_service import (
    compute_analytics_summary,
    export_analytics_csv,
    export_analytics_excel,
    export_analytics_pdf,
)

router = APIRouter(prefix="/analytics", tags=["Analytics & Reporting"])


@router.get("/summary")
def get_analytics_summary(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    return compute_analytics_summary(db, client_id=scoped_client_id, platform=platform, days=days)


@router.get("/export/{fmt}")
def export_analytics_report(
    fmt: str,
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    summary = compute_analytics_summary(db, client_id=scoped_client_id, platform=platform, days=days)

    title = "Social Media Analytics Report"
    if scoped_client_id:
        c = db.query(Client).filter(Client.id == scoped_client_id).first()
        if c:
            title = f"{c.name} — Social Media Analytics Report"

    fmt_lower = fmt.lower()
    if fmt_lower == "csv":
        data = export_analytics_csv(summary)
        return Response(content=data, media_type="text/csv", headers={"Content-Disposition": "attachment; filename=analytics_report.csv"})
    if fmt_lower in ("xlsx", "excel"):
        data = export_analytics_excel(summary)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=analytics_report.xlsx"},
        )
    if fmt_lower == "pdf":
        data = export_analytics_pdf(summary, report_title=title)
        return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": "attachment; filename=analytics_report.pdf"})
    return {"error": "Unsupported export format. Use csv, excel, or pdf."}
