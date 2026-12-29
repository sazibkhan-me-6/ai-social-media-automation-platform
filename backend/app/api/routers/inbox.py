from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import Conversation, Message, SocialAccount, SocialComment, User
from app.services.ai_brain import ai_brain
from app.services.social_adapters import send_platform_message

router = APIRouter(prefix="/inbox", tags=["AI Inbox, Messages & Comments"])


class ConversationCreate(BaseModel):
    client_id: int
    social_account_id: Optional[int] = None
    platform: str
    external_thread_id: Optional[str] = None
    customer_name: str
    customer_handle: Optional[str] = None
    initial_message: str


class ReplyRequest(BaseModel):
    body: str
    dispatch_to_platform: bool = True


class ConversationUpdate(BaseModel):
    status: Optional[str] = None
    assigned_user_id: Optional[int] = None
    ai_auto_reply_enabled: Optional[bool] = None
    human_takeover: Optional[bool] = None
    is_spam: Optional[bool] = None


class CommentCreate(BaseModel):
    client_id: int
    social_account_id: Optional[int] = None
    platform: str
    external_post_id: Optional[str] = None
    external_comment_id: Optional[str] = None
    author_name: str
    body: str


class CommentReplyRequest(BaseModel):
    reply_body: str


def _serialize_conv(c: Conversation):
    msgs = sorted(c.messages, key=lambda m: m.created_at)
    return {
        "id": c.id,
        "client_id": c.client_id,
        "social_account_id": c.social_account_id,
        "platform": c.platform,
        "external_thread_id": c.external_thread_id,
        "customer_name": c.customer_name,
        "customer_handle": c.customer_handle,
        "status": c.status,
        "assigned_user_id": c.assigned_user_id,
        "ai_auto_reply_enabled": c.ai_auto_reply_enabled,
        "human_takeover": c.human_takeover,
        "detected_intent": c.detected_intent,
        "is_spam": c.is_spam,
        "unread_count": c.unread_count,
        "last_message_at": c.last_message_at.isoformat(),
        "messages": [
            {
                "id": m.id,
                "sender_type": m.sender_type,
                "sender_name": m.sender_name,
                "body": m.body,
                "status": m.status,
                "external_message_id": m.external_message_id,
                "delivery_error": m.delivery_error,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }


@router.get("/conversations")
def list_conversations(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(Conversation)
    if scoped_client_id is not None:
        q = q.filter(Conversation.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(Conversation.platform == platform)
    if status_filter and status_filter != "all":
        q = q.filter(Conversation.status == status_filter)
    if search:
        q = q.filter(Conversation.customer_name.ilike(f"%{search}%"))
    convs = q.order_by(Conversation.last_message_at.desc()).all()
    return [_serialize_conv(c) for c in convs]


@router.post("/conversations", status_code=201)
def create_conversation(
    payload: ConversationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    conv = Conversation(
        client_id=payload.client_id,
        social_account_id=payload.social_account_id,
        platform=payload.platform.lower(),
        external_thread_id=payload.external_thread_id,
        customer_name=payload.customer_name,
        customer_handle=payload.customer_handle,
        status="open",
        unread_count=1,
        last_message_at=datetime.now(timezone.utc),
    )
    db.add(conv)
    db.flush()
    msg = Message(
        conversation_id=conv.id,
        sender_type="customer",
        sender_name=payload.customer_name,
        body=payload.initial_message,
        status="received",
    )
    db.add(msg)
    db.commit()
    db.refresh(conv)
    return _serialize_conv(conv)


@router.patch("/conversations/{conv_id}")
def update_conversation(
    conv_id: int,
    payload: ConversationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    enforce_client_access(current_user, conv.client_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(conv, k, v)
    db.commit()
    db.refresh(conv)
    return _serialize_conv(conv)


@router.post("/conversations/{conv_id}/reply")
def send_manual_reply(
    conv_id: int,
    payload: ReplyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    enforce_client_access(current_user, conv.client_id)

    account = db.query(SocialAccount).filter(SocialAccount.id == conv.social_account_id).first() if conv.social_account_id else None
    send_res = send_platform_message(db, account, conv.platform, conv.external_thread_id, payload.body) if payload.dispatch_to_platform else None

    msg = Message(
        conversation_id=conv.id,
        sender_type="human",
        sender_name=current_user.full_name,
        body=payload.body,
        status=("sent" if (send_res and send_res.success) else "delivery_failed") if payload.dispatch_to_platform else "sent",
        external_message_id=send_res.external_id if send_res else None,
        delivery_error=send_res.error_message if (send_res and not send_res.success) else None,
    )
    conv.last_message_at = datetime.now(timezone.utc)
    conv.unread_count = 0
    if send_res and send_res.success:
        conv.status = "resolved"
    db.add(msg)
    log_audit(db, current_user, "reply_conversation", "conversation", conv.id, client_id=conv.client_id)
    db.commit()
    db.refresh(conv)
    return {
        "dispatched": bool(send_res and send_res.success),
        "delivery_error": send_res.error_message if (send_res and not send_res.success) else None,
        "conversation": _serialize_conv(conv),
    }


@router.post("/conversations/{conv_id}/ai-draft")
def generate_ai_reply_draft(
    conv_id: int,
    tone: str = Query(default="Helpful & Professional"),
    language: str = Query(default="Auto-detect"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    enforce_client_access(current_user, conv.client_id)

    history_text = "\n".join(f"{m.sender_type.upper()}: {m.body}" for m in sorted(conv.messages, key=lambda x: x.created_at)[-10:])
    prompt = (
        f"Conversation on {conv.platform} with {conv.customer_name}:\n{history_text}\n\n"
        f"Tone: {tone}. Language: {language}.\n"
        'Return strict JSON: {"intent": "...", "escalate_to_human": false, "reply": "..."}'
    )
    res = ai_brain.chat_completion(db, task_type="inbox_ai_draft", user_prompt=prompt, client_id=conv.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)

    data = res.structured or {}
    reply_text = data.get("reply") or res.content
    conv.detected_intent = data.get("intent", "General Inquiry")
    if data.get("escalate_to_human"):
        conv.status = "escalated"
        conv.human_takeover = True
    else:
        conv.status = "pending_approval"

    draft_msg = Message(
        conversation_id=conv.id,
        sender_type="ai",
        sender_name="AI Assistant (Draft)",
        body=reply_text,
        status="pending_approval",
    )
    db.add(draft_msg)
    db.commit()
    db.refresh(conv)
    return {"draft": reply_text, "intent": conv.detected_intent, "conversation": _serialize_conv(conv)}


@router.post("/messages/{message_id}/approve")
def approve_and_send_ai_message(
    message_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found.")
    conv = db.query(Conversation).filter(Conversation.id == msg.conversation_id).first()
    enforce_client_access(current_user, conv.client_id)

    account = db.query(SocialAccount).filter(SocialAccount.id == conv.social_account_id).first() if conv.social_account_id else None
    send_res = send_platform_message(db, account, conv.platform, conv.external_thread_id, msg.body)
    if send_res.success:
        msg.status = "sent"
        msg.external_message_id = send_res.external_id
        msg.delivery_error = None
        conv.status = "resolved"
    else:
        msg.status = "delivery_failed"
        msg.delivery_error = send_res.error_message
    db.commit()
    db.refresh(conv)
    return {"dispatched": send_res.success, "delivery_error": send_res.error_message, "conversation": _serialize_conv(conv)}


# ---- Comment Manager ----

def _serialize_comment(c: SocialComment):
    return {
        "id": c.id,
        "client_id": c.client_id,
        "social_account_id": c.social_account_id,
        "platform": c.platform,
        "external_post_id": c.external_post_id,
        "external_comment_id": c.external_comment_id,
        "author_name": c.author_name,
        "body": c.body,
        "detected_intent": c.detected_intent,
        "has_purchase_intent": c.has_purchase_intent,
        "is_spam": c.is_spam,
        "escalated": c.escalated,
        "status": c.status,
        "ai_suggested_reply": c.ai_suggested_reply,
        "reply_body": c.reply_body,
        "reply_error": c.reply_error,
        "replied_at": c.replied_at.isoformat() if c.replied_at else None,
        "created_at": c.created_at.isoformat(),
    }


@router.get("/comments")
def list_comments(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(SocialComment)
    if scoped_client_id is not None:
        q = q.filter(SocialComment.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(SocialComment.platform == platform)
    if status_filter and status_filter != "all":
        q = q.filter(SocialComment.status == status_filter)
    return [_serialize_comment(c) for c in q.order_by(SocialComment.created_at.desc()).all()]


@router.post("/comments", status_code=201)
def create_comment(
    payload: CommentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    lower = payload.body.lower()
    has_intent = any(w in lower for w in ("price", "cost", "buy", "order", "how much", "interested", "demo", "dm"))
    comment = SocialComment(
        **payload.model_dump(),
        has_purchase_intent=has_intent,
        detected_intent="Purchase Inquiry" if has_intent else "General Comment",
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return _serialize_comment(comment)


@router.post("/comments/{comment_id}/ai-suggest")
def ai_suggest_comment_reply(
    comment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    comment = db.query(SocialComment).filter(SocialComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found.")
    enforce_client_access(current_user, comment.client_id)

    prompt = (
        f"Comment on {comment.platform} by {comment.author_name}: \"{comment.body}\"\n"
        'Return strict JSON: {"intent": "...", "purchase_intent": true/false, "escalate": true/false, "is_spam": false, "suggested_reply": "..."}'
    )
    res = ai_brain.chat_completion(db, task_type="comment_ai_reply", user_prompt=prompt, client_id=comment.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)
    data = res.structured or {}
    comment.detected_intent = data.get("intent", comment.detected_intent)
    comment.has_purchase_intent = bool(data.get("purchase_intent", comment.has_purchase_intent))
    comment.escalated = bool(data.get("escalate", False))
    comment.is_spam = bool(data.get("is_spam", False))
    comment.ai_suggested_reply = data.get("suggested_reply", res.content)
    comment.status = "escalated" if comment.escalated else "pending_approval"
    db.commit()
    db.refresh(comment)
    return _serialize_comment(comment)


@router.post("/comments/{comment_id}/reply")
def reply_to_comment(
    comment_id: int,
    payload: CommentReplyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    comment = db.query(SocialComment).filter(SocialComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found.")
    enforce_client_access(current_user, comment.client_id)
    comment.reply_body = payload.reply_body
    if not comment.social_account_id or not comment.external_comment_id:
        comment.status = "reply_failed"
        comment.reply_error = "No connected platform account & external_comment_id linked. Reply saved locally; connect official API credentials to post live."
    else:
        comment.status = "reply_failed"
        comment.reply_error = f"Live comment reply dispatch on {comment.platform} requires verified OAuth comment-management permissions."
    db.commit()
    db.refresh(comment)
    return _serialize_comment(comment)
