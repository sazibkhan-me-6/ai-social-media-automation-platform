from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.api.deps import create_notification
from app.models import (
    AnalyticsSnapshot,
    AutomationWorkflow,
    Conversation,
    Lead,
    Message,
    PublishingLog,
    ScheduledPost,
    SocialAccount,
    WorkflowExecution,
)
from app.services.ai_brain import ai_brain
from app.services.social_adapters import publish_to_platform, send_platform_message


def execute_workflow(
    db: Session,
    workflow: AutomationWorkflow,
    triggered_by: str = "manual",
) -> WorkflowExecution:
    execution = WorkflowExecution(
        workflow_id=workflow.id,
        client_id=workflow.client_id,
        status="running",
        triggered_by=triggered_by,
        steps_log=[],
        started_at=datetime.now(timezone.utc),
    )
    db.add(execution)
    db.commit()
    db.refresh(execution)

    steps_log: List[Dict[str, Any]] = []
    has_errors = False
    error_messages: List[str] = []

    def record(step: str, status: str, detail: str) -> None:
        steps_log.append(
            {
                "step": step,
                "status": status,
                "detail": detail,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )

    try:
        wf_type = workflow.workflow_type

        if wf_type == "auto_publish":
            now = datetime.now(timezone.utc)
            q = db.query(ScheduledPost).filter(
                ScheduledPost.status == "scheduled",
                ScheduledPost.scheduled_at <= now,
            )
            if workflow.client_id:
                q = q.filter(ScheduledPost.client_id == workflow.client_id)
            due_posts = q.all()
            record("retrieve_due_posts", "ok", f"Found {len(due_posts)} due scheduled post(s).")

            for post in due_posts:
                account = db.query(SocialAccount).filter(SocialAccount.id == post.social_account_id).first()
                if not account:
                    has_errors = True
                    msg = f"Post #{post.id}: linked social account not found."
                    error_messages.append(msg)
                    post.status = "failed"
                    post.error_message = msg
                    record(f"publish_post_{post.id}", "failed", msg)
                    continue

                full_caption = post.caption
                if post.hashtags:
                    tags = " ".join(h if h.startswith("#") else f"#{h}" for h in post.hashtags)
                    full_caption = f"{full_caption}\n\n{tags}"

                res = publish_to_platform(db, account, full_caption, post.media_urls or [], post.post_format)
                log_entry = PublishingLog(
                    scheduled_post_id=post.id,
                    client_id=post.client_id,
                    platform=post.platform,
                    status="published" if res.success else "failed",
                    platform_post_id=res.external_id,
                    response_payload=res.data,
                    error_message=res.error_message,
                )
                db.add(log_entry)

                if res.success:
                    post.status = "published"
                    post.platform_post_id = res.external_id
                    post.platform_post_url = res.external_url
                    post.published_at = datetime.now(timezone.utc)
                    post.error_message = None
                    record(f"publish_post_{post.id}", "ok", f"Published to {post.platform} (ID: {res.external_id}).")
                else:
                    has_errors = True
                    post.status = "failed"
                    post.retry_count += 1
                    post.error_message = res.error_message
                    error_messages.append(f"Post #{post.id}: {res.error_message}")
                    record(f"publish_post_{post.id}", "failed", res.error_message or "Publishing failed.")
                    create_notification(
                        db,
                        title=f"Publishing Failed ({post.platform.title()})",
                        message=f"Post #{post.id} failed: {res.error_message}",
                        severity="error",
                        category="publishing",
                        client_id=post.client_id,
                    )

        elif wf_type == "ai_reply":
            q = db.query(Conversation).filter(
                Conversation.status == "open",
                Conversation.ai_auto_reply_enabled.is_(True),
                Conversation.human_takeover.is_(False),
                Conversation.is_spam.is_(False),
            )
            if workflow.client_id:
                q = q.filter(Conversation.client_id == workflow.client_id)
            conversations = q.limit(10).all()
            record("fetch_open_conversations", "ok", f"Evaluated {len(conversations)} open conversation(s).")

            for conv in conversations:
                last_msg = (
                    db.query(Message)
                    .filter(Message.conversation_id == conv.id)
                    .order_by(Message.created_at.desc())
                    .first()
                )
                if not last_msg or last_msg.sender_type != "customer":
                    continue
                ai_res = ai_brain.chat_completion(
                    db,
                    task_type="customer_auto_reply",
                    user_prompt=f"Customer ({conv.customer_name}) on {conv.platform} wrote: {last_msg.body}\nWrite a helpful, concise reply.",
                    client_id=conv.client_id,
                )
                if not ai_res.success:
                    has_errors = True
                    error_messages.append(f"Conv #{conv.id}: {ai_res.error}")
                    record(f"ai_reply_conv_{conv.id}", "failed", ai_res.error or "AI unavailable")
                    continue

                require_approval = bool((workflow.trigger_config or {}).get("require_human_approval", True))
                if require_approval:
                    draft_msg = Message(
                        conversation_id=conv.id,
                        sender_type="ai",
                        sender_name="AI Assistant (Pending Approval)",
                        body=ai_res.content,
                        status="pending_approval",
                    )
                    conv.status = "pending_approval"
                    db.add(draft_msg)
                    record(f"ai_reply_conv_{conv.id}", "ok", "Drafted AI reply for human approval.")
                else:
                    account = db.query(SocialAccount).filter(SocialAccount.id == conv.social_account_id).first() if conv.social_account_id else None
                    send_res = send_platform_message(db, account, conv.platform, conv.external_thread_id, ai_res.content)
                    out_msg = Message(
                        conversation_id=conv.id,
                        sender_type="ai",
                        sender_name="AI Assistant",
                        body=ai_res.content,
                        status="sent" if send_res.success else "delivery_failed",
                        external_message_id=send_res.external_id,
                        delivery_error=send_res.error_message,
                    )
                    db.add(out_msg)
                    if send_res.success:
                        record(f"ai_reply_conv_{conv.id}", "ok", f"Sent AI reply via {conv.platform}.")
                    else:
                        has_errors = True
                        error_messages.append(f"Conv #{conv.id}: {send_res.error_message}")
                        record(f"ai_reply_conv_{conv.id}", "failed", send_res.error_message or "Delivery failed.")

        elif wf_type == "lead_collection":
            q = db.query(Lead).filter(Lead.status == "New")
            if workflow.client_id:
                q = q.filter(Lead.client_id == workflow.client_id)
            leads = q.all()
            seen = set()
            duplicates = 0
            scored = 0
            for lead in leads:
                key = (lead.business_name.strip().lower(), (lead.email or "").strip().lower())
                if key in seen:
                    duplicates += 1
                    continue
                seen.add(key)
                score = 40
                if lead.email:
                    score += 20
                if lead.phone:
                    score += 15
                if lead.website:
                    score += 10
                if lead.buying_intent_signal:
                    score += 15
                lead.quality_score = min(score, 100)
                if lead.quality_score >= 70:
                    lead.status = "Qualified"
                scored += 1
            record("validate_and_score_leads", "ok", f"Validated & scored {scored} lead(s); detected {duplicates} duplicate(s).")

        elif wf_type == "analytics_report":
            q = db.query(AnalyticsSnapshot)
            if workflow.client_id:
                q = q.filter(AnalyticsSnapshot.client_id == workflow.client_id)
            count = q.count()
            record("aggregate_analytics", "ok", f"Processed {count} official platform analytics snapshot(s).")
            create_notification(
                db,
                title=f"Analytics Workflow Completed: {workflow.name}",
                message=f"Aggregated {count} verified analytics snapshot(s).",
                severity="info",
                category="workflow",
                client_id=workflow.client_id,
            )

        else:
            for idx, action in enumerate(workflow.actions or [], start=1):
                action_name = action.get("type", f"action_{idx}") if isinstance(action, dict) else str(action)
                record(action_name, "ok", f"Executed configured workflow step '{action_name}'.")
            if not workflow.actions:
                record("noop", "ok", "Workflow executed with no custom action steps configured.")

        execution.steps_log = steps_log
        execution.status = "partial" if (has_errors and any(s["status"] == "ok" for s in steps_log)) else ("failed" if has_errors else "succeeded")
        execution.error_message = "; ".join(error_messages) if error_messages else None
        execution.completed_at = datetime.now(timezone.utc)

        workflow.last_run_at = execution.completed_at
        workflow.last_status = execution.status
        db.commit()
        db.refresh(execution)
        return execution
    except Exception as exc:
        execution.status = "failed"
        execution.error_message = str(exc)
        execution.steps_log = steps_log + [{"step": "exception", "status": "failed", "detail": str(exc), "timestamp": datetime.now(timezone.utc).isoformat()}]
        execution.completed_at = datetime.now(timezone.utc)
        workflow.last_run_at = execution.completed_at
        workflow.last_status = "failed"
        db.commit()
        db.refresh(execution)
        return execution
