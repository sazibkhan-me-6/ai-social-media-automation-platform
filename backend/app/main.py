from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api.routers import (
    ai_brain,
    analytics,
    auth,
    campaigns,
    clients,
    content,
    dashboard,
    inbox,
    integrations,
    leads,
    notifications,
    research,
    scheduler,
    social_accounts,
    system,
    workflows,
)
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine
from app.core.security import get_password_hash
from app.core.websocket import ws_manager
from app.models import AutomationWorkflow, Client, Notification, User
from app.services.workflow_engine import execute_workflow


def bootstrap_initial_data() -> None:
    """Creates tables if not migrated yet and seeds the Super Admin, default workspace, and 4 standard workflow templates."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        admin = db.query(User).filter(User.email == settings.DEFAULT_ADMIN_EMAIL.lower()).first()
        if not admin:
            admin = User(
                email=settings.DEFAULT_ADMIN_EMAIL.lower(),
                full_name=settings.DEFAULT_ADMIN_NAME,
                hashed_password=get_password_hash(settings.DEFAULT_ADMIN_PASSWORD),
                role="super_admin",
                is_active=True,
                timezone="UTC",
            )
            db.add(admin)
            db.flush()

        if db.query(Client).count() == 0:
            default_client = Client(
                name="Personal Business Workspace",
                company_name="Primary Business",
                industry="Digital Marketing & SaaS",
                workspace_type="personal",
                status="active",
                timezone="UTC",
                assigned_platforms=["facebook", "instagram", "linkedin", "x", "youtube", "tiktok", "pinterest", "telegram", "whatsapp"],
                business_info="Primary business social media automation workspace.",
                ai_instructions="Write clear, helpful, engaging content tailored to each social media platform.",
                brand_voice="Professional & Engaging",
            )
            db.add(default_client)
            db.flush()

        if db.query(AutomationWorkflow).count() == 0:
            templates = [
                AutomationWorkflow(
                    name="Automated Content Publishing",
                    description="Retrieves due scheduled posts, validates platform rules, publishes via official APIs, and logs results.",
                    workflow_type="auto_publish",
                    is_enabled=True,
                    trigger_type="schedule",
                    schedule_cron="* * * * *",
                    actions=[
                        {"type": "retrieve_approved_content"},
                        {"type": "validate_platform_requirements"},
                        {"type": "publish_via_official_api"},
                        {"type": "record_status_and_notify"},
                    ],
                ),
                AutomationWorkflow(
                    name="AI Customer Reply",
                    description="Reads open customer conversations, detects intent using client business knowledge, and drafts or sends replies.",
                    workflow_type="ai_reply",
                    is_enabled=True,
                    trigger_type="message_received",
                    trigger_config={"require_human_approval": True},
                    actions=[
                        {"type": "retrieve_conversation"},
                        {"type": "detect_customer_intent"},
                        {"type": "generate_ai_reply"},
                        {"type": "request_human_approval_or_send"},
                    ],
                ),
                AutomationWorkflow(
                    name="Lead Collection & Qualification",
                    description="Validates incoming leads, removes duplicates, scores lead quality, and updates lead status.",
                    workflow_type="lead_collection",
                    is_enabled=True,
                    trigger_type="schedule",
                    schedule_cron="0 */6 * * *",
                    actions=[
                        {"type": "validate_lead_information"},
                        {"type": "deduplicate_leads"},
                        {"type": "score_lead_quality"},
                        {"type": "notify_administrator"},
                    ],
                ),
                AutomationWorkflow(
                    name="Weekly Analytics Reporting",
                    description="Aggregates official platform API analytics snapshots and notifies administrators.",
                    workflow_type="analytics_report",
                    is_enabled=True,
                    trigger_type="schedule",
                    schedule_cron="0 9 * * 1",
                    actions=[
                        {"type": "retrieve_available_analytics"},
                        {"type": "compare_periods"},
                        {"type": "generate_report_notification"},
                    ],
                ),
            ]
            db.add_all(templates)

        if db.query(Notification).count() == 0:
            db.add(
                Notification(
                    severity="info",
                    category="system",
                    title="Platform Initialized",
                    message="Welcome to the AI-Powered Social Media Automation Platform. Configure your OpenAI API key in AI Brain Settings and official platform credentials in API Integrations.",
                )
            )

        db.commit()
    finally:
        db.close()


async def _local_scheduler_loop():
    """Lightweight in-process scheduler fallback when Celery/Redis is not running locally."""
    while True:
        await asyncio.sleep(60)
        try:
            db = SessionLocal()
            try:
                workflows_due = (
                    db.query(AutomationWorkflow)
                    .filter(
                        AutomationWorkflow.is_enabled.is_(True),
                        AutomationWorkflow.workflow_type == "auto_publish",
                    )
                    .all()
                )
                for wf in workflows_due:
                    execute_workflow(db, wf, triggered_by="local_scheduler")
            finally:
                db.close()
        except Exception:
            pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    bootstrap_initial_data()
    scheduler_task = None
    if settings.ENABLE_LOCAL_SCHEDULER:
        scheduler_task = asyncio.create_task(_local_scheduler_loop())
    yield
    if scheduler_task:
        scheduler_task.cancel()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Production-ready AI-Powered Social Media Automation Admin Platform API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list + ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

API_PREFIX = "/api/v1"
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(dashboard.router, prefix=API_PREFIX)
app.include_router(clients.router, prefix=API_PREFIX)
app.include_router(social_accounts.router, prefix=API_PREFIX)
app.include_router(content.router, prefix=API_PREFIX)
app.include_router(scheduler.router, prefix=API_PREFIX)
app.include_router(inbox.router, prefix=API_PREFIX)
app.include_router(leads.router, prefix=API_PREFIX)
app.include_router(campaigns.router, prefix=API_PREFIX)
app.include_router(research.router, prefix=API_PREFIX)
app.include_router(analytics.router, prefix=API_PREFIX)
app.include_router(workflows.router, prefix=API_PREFIX)
app.include_router(ai_brain.router, prefix=API_PREFIX)
app.include_router(integrations.router, prefix=API_PREFIX)
app.include_router(notifications.router, prefix=API_PREFIX)
app.include_router(system.router, prefix=API_PREFIX)


@app.get("/health")
def health_check():
    return {"status": "ok", "app": settings.APP_NAME, "env": settings.APP_ENV}


@app.websocket("/ws/events")
async def websocket_events(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
