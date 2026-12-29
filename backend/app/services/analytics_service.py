from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from openpyxl import Workbook
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.models import (
    AnalyticsSnapshot,
    Campaign,
    Client,
    Conversation,
    Lead,
    ScheduledPost,
    SocialAccount,
    SocialComment,
)


def compute_analytics_summary(
    db: Session,
    client_id: Optional[int] = None,
    platform: Optional[str] = None,
    days: int = 30,
) -> Dict[str, Any]:
    since = datetime.now(timezone.utc) - timedelta(days=days)

    snap_q = db.query(AnalyticsSnapshot).filter(AnalyticsSnapshot.metric_date >= since)
    post_q = db.query(ScheduledPost).filter(ScheduledPost.created_at >= since)
    lead_q = db.query(Lead).filter(Lead.created_at >= since)
    conv_q = db.query(Conversation).filter(Conversation.created_at >= since)
    comment_q = db.query(SocialComment).filter(SocialComment.created_at >= since)
    acct_q = db.query(SocialAccount)
    camp_q = db.query(Campaign)

    if client_id is not None:
        snap_q = snap_q.filter(AnalyticsSnapshot.client_id == client_id)
        post_q = post_q.filter(ScheduledPost.client_id == client_id)
        lead_q = lead_q.filter(Lead.client_id == client_id)
        conv_q = conv_q.filter(Conversation.client_id == client_id)
        comment_q = comment_q.filter(SocialComment.client_id == client_id)
        acct_q = acct_q.filter(SocialAccount.client_id == client_id)
        camp_q = camp_q.filter(Campaign.client_id == client_id)

    if platform and platform != "all":
        snap_q = snap_q.filter(AnalyticsSnapshot.platform == platform)
        post_q = post_q.filter(ScheduledPost.platform == platform)
        lead_q = lead_q.filter(Lead.source_platform == platform)
        conv_q = conv_q.filter(Conversation.platform == platform)
        comment_q = comment_q.filter(SocialComment.platform == platform)
        acct_q = acct_q.filter(SocialAccount.platform == platform)

    snapshots = snap_q.order_by(AnalyticsSnapshot.metric_date.asc()).all()
    posts = post_q.all()
    leads = lead_q.all()
    accounts = acct_q.all()
    campaigns = camp_q.all()

    has_api_metrics = len(snapshots) > 0

    def _sum(attr: str) -> Optional[int]:
        vals = [getattr(s, attr) for s in snapshots if getattr(s, attr) is not None]
        return sum(vals) if vals else None

    platform_breakdown: Dict[str, Dict[str, Any]] = {}
    for s in snapshots:
        pb = platform_breakdown.setdefault(
            s.platform,
            {"platform": s.platform, "reach": 0, "impressions": 0, "engagement": 0, "likes": 0, "comments": 0, "shares": 0, "followers": 0, "video_views": 0, "clicks": 0, "conversions": 0, "posts_published": 0},
        )
        for field in ("reach", "impressions", "engagement", "likes", "comments", "shares", "video_views", "clicks", "conversions"):
            pb[field] += getattr(s, field) or 0
        if s.followers is not None:
            pb["followers"] = max(pb["followers"], s.followers)

    for p in posts:
        pb = platform_breakdown.setdefault(
            p.platform,
            {"platform": p.platform, "reach": None, "impressions": None, "engagement": None, "likes": None, "comments": None, "shares": None, "followers": None, "video_views": None, "clicks": None, "conversions": None, "posts_published": 0},
        )
        if p.status == "published":
            pb["posts_published"] = (pb.get("posts_published") or 0) + 1

    trends = [
        {
            "date": s.metric_date.strftime("%Y-%m-%d"),
            "platform": s.platform,
            "reach": s.reach or 0,
            "impressions": s.impressions or 0,
            "engagement": s.engagement or 0,
            "followers": s.followers or 0,
            "clicks": s.clicks or 0,
        }
        for s in snapshots
    ]

    return {
        "period_days": days,
        "has_platform_api_metrics": has_api_metrics,
        "metrics_notice": (
            "Showing verified metrics returned by connected platform APIs."
            if has_api_metrics
            else "No platform API analytics snapshots synced yet. Connect official social accounts and sync analytics to populate reach, impressions, engagement, and follower growth. Unavailable metrics are marked as N/A."
        ),
        "performance": {
            "reach": _sum("reach"),
            "impressions": _sum("impressions"),
            "engagement": _sum("engagement"),
            "likes": _sum("likes"),
            "comments": _sum("comments"),
            "shares": _sum("shares"),
            "followers_latest": max((s.followers for s in snapshots if s.followers is not None), default=None),
            "video_views": _sum("video_views"),
            "clicks": _sum("clicks"),
            "conversions": _sum("conversions"),
        },
        "operational": {
            "total_accounts": len(accounts),
            "connected_accounts": sum(1 for a in accounts if a.status == "connected"),
            "total_posts": len(posts),
            "published_posts": sum(1 for p in posts if p.status == "published"),
            "scheduled_posts": sum(1 for p in posts if p.status == "scheduled"),
            "failed_posts": sum(1 for p in posts if p.status == "failed"),
            "total_leads": len(leads),
            "converted_leads": sum(1 for l in leads if l.status == "Converted"),
            "total_conversations": conv_q.count(),
            "total_comments": comment_q.count(),
            "active_campaigns": sum(1 for c in campaigns if c.status == "active"),
        },
        "platform_breakdown": list(platform_breakdown.values()),
        "trends": trends,
    }


def export_analytics_csv(summary: Dict[str, Any]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Metric Category", "Metric", "Value"])
    for k, v in summary["operational"].items():
        writer.writerow(["Operational", k, v])
    for k, v in summary["performance"].items():
        writer.writerow(["Platform API Performance", k, "Unavailable (API not synced)" if v is None else v])
    writer.writerow([])
    writer.writerow(["Platform", "Posts Published", "Reach", "Impressions", "Engagement", "Likes", "Comments", "Shares", "Clicks"])
    for pb in summary["platform_breakdown"]:
        writer.writerow([
            pb["platform"],
            pb.get("posts_published", 0),
            pb["reach"] if pb["reach"] is not None else "N/A",
            pb["impressions"] if pb["impressions"] is not None else "N/A",
            pb["engagement"] if pb["engagement"] is not None else "N/A",
            pb["likes"] if pb["likes"] is not None else "N/A",
            pb["comments"] if pb["comments"] is not None else "N/A",
            pb["shares"] if pb["shares"] is not None else "N/A",
            pb["clicks"] if pb["clicks"] is not None else "N/A",
        ])
    return buf.getvalue().encode("utf-8")


def export_analytics_excel(summary: Dict[str, Any]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Analytics Summary"
    ws.append(["AI Social Media Automation — Analytics Report"])
    ws.append(["Generated At (UTC)", datetime.now(timezone.utc).isoformat()])
    ws.append(["Period (Days)", summary["period_days"]])
    ws.append(["Notice", summary["metrics_notice"]])
    ws.append([])
    ws.append(["Category", "Metric", "Value"])
    for k, v in summary["operational"].items():
        ws.append(["Operational", k, v])
    for k, v in summary["performance"].items():
        ws.append(["Platform API", k, "N/A (Not Synced)" if v is None else v])

    ws2 = wb.create_sheet("Platform Breakdown")
    ws2.append(["Platform", "Posts Published", "Reach", "Impressions", "Engagement", "Likes", "Comments", "Shares", "Clicks"])
    for pb in summary["platform_breakdown"]:
        ws2.append([
            pb["platform"],
            pb.get("posts_published", 0),
            pb["reach"] if pb["reach"] is not None else "N/A",
            pb["impressions"] if pb["impressions"] is not None else "N/A",
            pb["engagement"] if pb["engagement"] is not None else "N/A",
            pb["likes"] if pb["likes"] is not None else "N/A",
            pb["comments"] if pb["comments"] is not None else "N/A",
            pb["shares"] if pb["shares"] is not None else "N/A",
            pb["clicks"] if pb["clicks"] is not None else "N/A",
        ])

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_analytics_pdf(summary: Dict[str, Any], report_title: str = "Social Media Analytics Report") -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(report_title, styles["Title"]),
        Paragraph(f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | Window: Last {summary['period_days']} days", styles["Normal"]),
        Spacer(1, 8),
        Paragraph(summary["metrics_notice"], styles["Italic"]),
        Spacer(1, 12),
        Paragraph("Operational Overview", styles["Heading2"]),
    ]

    op_rows = [["Metric", "Value"]] + [[k.replace("_", " ").title(), str(v)] for k, v in summary["operational"].items()]
    op_table = Table(op_rows, colWidths=[280, 180])
    op_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
    ]))
    elements.append(op_table)
    elements.append(Spacer(1, 14))
    elements.append(Paragraph("Platform API Performance Metrics", styles["Heading2"]))

    perf_rows = [["Metric", "Value"]] + [
        [k.replace("_", " ").title(), "Unavailable (API not synced)" if v is None else str(v)]
        for k, v in summary["performance"].items()
    ]
    perf_table = Table(perf_rows, colWidths=[280, 180])
    perf_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f766e")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
    ]))
    elements.append(perf_table)
    doc.build(elements)
    return buf.getvalue()
