from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


def _get_admin_headers(client: TestClient) -> dict:
    resp = client.post(
        "/api/v1/auth/login-json",
        json={
            "email": settings.DEFAULT_ADMIN_EMAIL,
            "password": settings.DEFAULT_ADMIN_PASSWORD,
        },
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_full_platform_end_to_end():
    with TestClient(app) as client:
        # 1. Health check
        r = client.get("/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        # 2. Auth & Me
        headers = _get_admin_headers(client)
        me = client.get("/api/v1/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["role"] == "super_admin"

        # 3. Dashboard overview
        dash = client.get("/api/v1/dashboard/overview", headers=headers)
        assert dash.status_code == 200
        assert len(dash.json()["api_statuses"]) == 9

        # 4. Client Management (multi-tenant workspace)
        c_res = client.post(
            "/api/v1/clients",
            headers=headers,
            json={
                "name": "Acme Test Agency Client",
                "company_name": "Acme Corp",
                "industry": "E-Commerce",
                "workspace_type": "client",
                "brand_voice": "Friendly & Direct",
            },
        )
        assert c_res.status_code == 201
        cid = c_res.json()["id"]

        # 5. Social Account Manager (all 9 platforms supported)
        platforms_res = client.get("/api/v1/social-accounts/platforms", headers=headers)
        assert platforms_res.status_code == 200
        assert len(platforms_res.json()) == 9

        acc_res = client.post(
            "/api/v1/social-accounts",
            headers=headers,
            json={
                "client_id": cid,
                "platform": "facebook",
                "account_name": "Acme Official Page",
                "account_handle": "@acmeofficial",
                "platform_account_id": "1234567890",
            },
        )
        assert acc_res.status_code == 201
        acc_id = acc_res.json()["id"]
        # Without token, status must honestly be credentials_required
        assert acc_res.json()["status"] == "credentials_required"

        # 6. Content Library CRUD + Approve
        content_res = client.post(
            "/api/v1/content",
            headers=headers,
            json={
                "client_id": cid,
                "title": "Spring Launch Announcement",
                "platform": "facebook",
                "body": "Introducing our new automated product lineup!",
                "hashtags": ["#launch", "#automation"],
            },
        )
        assert content_res.status_code == 201
        content_id = content_res.json()["id"]
        approve_res = client.post(f"/api/v1/content/{content_id}/approve", headers=headers)
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "approved"

        # 7. Post Scheduler & Honest Publishing Verification (never simulates success!)
        sched_res = client.post(
            "/api/v1/scheduler/posts",
            headers=headers,
            json={
                "client_id": cid,
                "social_account_id": acc_id,
                "content_item_id": content_id,
                "caption": "Scheduled test post for Acme!",
                "hashtags": ["#acme"],
                "scheduled_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
                "timezone": "UTC",
            },
        )
        assert sched_res.status_code == 201
        post_id = sched_res.json()["id"]

        pub_res = client.post(f"/api/v1/scheduler/posts/{post_id}/publish-now", headers=headers)
        assert pub_res.status_code == 200
        assert pub_res.json()["success"] is False
        assert pub_res.json()["error_code"] == "CREDENTIALS_REQUIRED"
        assert pub_res.json()["post"]["status"] == "failed"

        # 8. Inbox & Comments
        conv_res = client.post(
            "/api/v1/inbox/conversations",
            headers=headers,
            json={
                "client_id": cid,
                "platform": "whatsapp",
                "customer_name": "Jane Buyer",
                "initial_message": "Hi, how much is your pro package?",
            },
        )
        assert conv_res.status_code == 201

        comm_res = client.post(
            "/api/v1/inbox/comments",
            headers=headers,
            json={
                "client_id": cid,
                "platform": "instagram",
                "author_name": "Alex",
                "body": "Interested! What is the price?",
            },
        )
        assert comm_res.status_code == 201
        assert comm_res.json()["has_purchase_intent"] is True

        # 9. Leads + Duplicate Detection + CSV Export
        lead_res = client.post(
            "/api/v1/leads",
            headers=headers,
            json={
                "client_id": cid,
                "business_name": "BrightTech Solutions",
                "email": "hello@brighttech.example.com",
                "website": "https://brighttech.example.com",
                "source_platform": "linkedin",
                "buying_intent_signal": "Asked for social media agency quote",
            },
        )
        assert lead_res.status_code == 201
        assert lead_res.json()["quality_score"] >= 70

        dup_res = client.post(
            "/api/v1/leads",
            headers=headers,
            json={
                "client_id": cid,
                "business_name": "BrightTech Solutions",
                "email": "hello@brighttech.example.com",
                "source_platform": "linkedin",
            },
        )
        assert dup_res.status_code == 409

        csv_res = client.get(f"/api/v1/leads/export/csv?client_id={cid}", headers=headers)
        assert csv_res.status_code == 200
        assert "BrightTech Solutions" in csv_res.text

        # 10. Campaigns & Competitors
        camp_res = client.post(
            "/api/v1/campaigns",
            headers=headers,
            json={
                "client_id": cid,
                "name": "Q2 Growth Campaign",
                "objective": "Lead Generation",
                "target_platforms": ["facebook", "linkedin"],
                "budget": 1500,
            },
        )
        assert camp_res.status_code == 201

        comp_res = client.post(
            "/api/v1/research/competitors",
            headers=headers,
            json={
                "client_id": cid,
                "name": "RivalBrand",
                "platform": "instagram",
                "handle_or_url": "@rivalbrand",
            },
        )
        assert comp_res.status_code == 201

        # 11. Analytics & PDF / CSV / Excel Report Exports
        an_res = client.get(f"/api/v1/analytics/summary?client_id={cid}", headers=headers)
        assert an_res.status_code == 200
        assert an_res.json()["operational"]["total_leads"] == 1

        for fmt in ("csv", "excel", "pdf"):
            exp = client.get(f"/api/v1/analytics/export/{fmt}?client_id={cid}", headers=headers)
            assert exp.status_code == 200
            assert len(exp.content) > 50

        # 12. Automation Workflows Execution
        wfs = client.get("/api/v1/workflows", headers=headers).json()
        assert len(wfs) >= 4
        lead_wf = next(w for w in wfs if w["workflow_type"] == "lead_collection")
        run_res = client.post(f"/api/v1/workflows/{lead_wf['id']}/run", headers=headers)
        assert run_res.status_code == 200
        assert run_res.json()["status"] == "succeeded"

        # 13. AI Brain Config, Integrations, Notifications & System Settings
        assert client.get("/api/v1/ai-brain/config", headers=headers).status_code == 200
        assert len(client.get("/api/v1/integrations", headers=headers).json()) == 9
        assert client.get("/api/v1/notifications", headers=headers).status_code == 200
        assert client.get("/api/v1/system/settings", headers=headers).status_code == 200

        # Clean up test client
        del_res = client.delete(f"/api/v1/clients/{cid}", headers=headers)
        assert del_res.status_code == 200
