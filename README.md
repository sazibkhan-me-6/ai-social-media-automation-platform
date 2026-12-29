# AI-Powered Social Media Automation Platform (Web & Desktop Software)

A production-ready, multi-tenant **AI-Powered Social Media Automation Admin Platform** delivered as both a **Web Application** (Next.js + FastAPI) and a **Native Desktop Application** (Electron).

Manage personal business accounts and unlimited agency client workspaces across **9 social media platforms** from a single centralized dashboard.

---

## Key Modules (All 20 Sidebar Navigation Sections)

1. **Dashboard** — KPIs, Recharts performance charts, 9-platform API status grid, failed automation alerts, audit feed, date-range filters.
2. **Social Account Manager** — Connect/disconnect multiple accounts across Facebook, Instagram, TikTok, YouTube, LinkedIn, X, Pinterest, Telegram, WhatsApp; OAuth 2.0 flows; encrypted tokens; expiration monitoring.
3. **AI Content Generator** — AI writing (posts, captions, hashtags, descriptions, promotional, educational, multilingual), AI image generation, and AI short-form video scripts.
4. **Content Library** — Drafts, approval/rejection workflow, filtering, and asset management.
5. **Post Scheduler** — Multi-platform scheduling, queue & calendar views, bulk scheduling, platform validation, timezone support, publish now, and retry failed.
6. **Publishing History** — Immutable API publishing logs with confirmed platform post IDs and exact error messages.
7. **AI Inbox & Messages** — Unified inbox, context-aware AI reply drafts, human approval queue, human takeover, manual reply, and spam filter.
8. **Comment Manager** — Comment monitoring, purchase-intent detection, AI reply suggestions, and human escalation.
9. **Lead Generation** — Compliant public business lead capture, duplicate detection, auto-scoring, and AI discovery plans (zero unauthorized scraping).
10. **Lead Manager** — Full pipeline (`New → Qualified → Contacted → Interested → Follow-up → Converted / Not Interested`), AI qualification, search/filter, and CSV export.
11. **Marketing Campaigns** — Multi-platform campaigns & honest advertising account monitoring status.
12. **Competitor Research** — Competitor tracking & AI positioning/opportunity analysis.
13. **Trend & Hashtag Research** — AI trend, hashtag, industry, market, and audience research reports.
14. **Analytics & Reports** — Connected API performance metrics (unavailable metrics clearly marked `N/A`) with **PDF**, **CSV**, and **Excel (`.xlsx`)** report downloads.
15. **Client Management** — Multi-tenant workspaces with data isolation, brand voice, business knowledge, and client-specific AI instructions.
16. **Automation Workflows** — Configurable triggers, schedules, retry rules, execution engine, and step-by-step execution logs.
17. **AI Brain Settings** — Modular AI provider (OpenAI / compatible endpoints), models, encrypted API keys, system prompts, business knowledge, and token usage logs.
18. **API Integrations** — Encrypted official API credential setup, scopes, rate limits, documentation links, and live connection tests for all 9 platforms.
19. **Notifications** — System, publishing, and workflow alerts.
20. **System Settings** — Runtime status, RBAC users, security audit logs, and JSON backup export.

---

## Architecture & Tech Stack

- **Web Frontend (`frontend/`)**: Next.js 15, React 19, TypeScript, Tailwind CSS (Light & Dark themes), Recharts, Lucide Icons.
- **Desktop Software (`desktop/`)**: Electron 34 with native menu, splash screen, secure `preload.js` bridge, automatic local backend/frontend lifecycle management, and `electron-builder` packaging (`.exe` NSIS/portable, `.dmg`, `.AppImage`).
- **Backend (`backend/`)**: Python 3.12, FastAPI, REST + WebSocket (`/ws/events`), SQLAlchemy 2.0, Alembic migrations, Fernet AES-128 credential encryption, JWT + bcrypt RBAC.
- **Database**: PostgreSQL (production / Docker) with zero-config SQLite support for local/desktop mode.
- **Background Automation**: Redis + Celery Worker + Celery Beat (plus an automatic local in-process scheduler fallback).

---

## Installation & Quick Start (Local Development)

### 1. Configure Environment
```bash
cp .env.example .env
```
Edit `.env` to add your `OPENAI_API_KEY` and any official social platform API credentials you want to enable. (Default local Super Admin login: `admin@socialauto.local` / `Admin@123456`.)

### 2. Backend Setup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
Swagger API docs will be available at `http://127.0.0.1:8000/docs`.

### 3. Web Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` in your browser.

Or use the one-click Windows PowerShell launcher from the project root:
```powershell
.\start-web.ps1
```

### 4. Desktop Software Setup (Electron)
First build the Next.js frontend (`cd frontend && npm run build`), then launch the Desktop App:
```powershell
cd desktop
npm install
npm start
```
Or from the project root:
```powershell
.\start-desktop.ps1
```
To build a distributable Windows `.exe` installer / portable executable:
```powershell
cd desktop
npm run build:win
```

---

## Production Deployment (Docker Compose)

Run the full production stack (PostgreSQL + Redis + FastAPI + Celery Worker + Celery Beat + Next.js):
```bash
cp .env.example .env
# Update SECRET_KEY, passwords, and API credentials in .env
docker compose up -d --build
```

---

## Official Social Media API Setup Guide

Never expose API secrets in frontend code. Configure them either in `.env` or encrypted inside **API Integrations** in the Admin Panel:

| Platform | Official API | Required Credentials |
|---|---|---|
| **Facebook** | Meta Graph API | `META_APP_ID`, `META_APP_SECRET` |
| **Instagram** | Instagram Graph API (Meta) | `META_APP_ID`, `META_APP_SECRET` |
| **TikTok** | TikTok Content Posting API | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` |
| **YouTube** | YouTube Data API v3 | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` |
| **LinkedIn** | LinkedIn Marketing / Posts API | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` |
| **X (Twitter)** | X API v2 (OAuth 2.0) | `X_CLIENT_ID`, `X_CLIENT_SECRET` |
| **Pinterest** | Pinterest API v5 | `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` |
| **Telegram** | Telegram Bot API | `TELEGRAM_BOT_TOKEN` |
| **WhatsApp** | WhatsApp Business Cloud API | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |

> **Honesty & Compliance Guarantee:** This platform never simulates or fabricates successful publishing, message delivery, or analytics metrics. Unconfigured integrations clearly display their status and required permissions.

---

## Running Automated Tests

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```
