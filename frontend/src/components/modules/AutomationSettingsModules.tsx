"use client";

import React, { useEffect, useState } from "react";
import { CheckCheck, Download, ExternalLink, Play, Plus, Save, Shield, Trash2, Zap } from "lucide-react";
import { apiRequest, downloadFile } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

export function WorkflowsModule({
  clientId,
  notify,
}: {
  clientId: number | null;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [executions, setExecutions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", workflow_type: "auto_publish", trigger_type: "schedule", schedule_cron: "0 * * * *" });

  const load = () => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    Promise.all([apiRequest(`/workflows${qs}`), apiRequest(`/workflows/executions${qs}`)])
      .then(([w, e]) => {
        setWorkflows(w);
        setExecutions(e);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest("/workflows", { method: "POST", body: JSON.stringify({ ...form, client_id: clientId }) });
    notify("Automation workflow created!", "success");
    setModalOpen(false);
    setForm({ name: "", description: "", workflow_type: "auto_publish", trigger_type: "schedule", schedule_cron: "0 * * * *" });
    load();
  };

  const toggle = async (wf: any) => {
    await apiRequest(`/workflows/${wf.id}`, { method: "PATCH", body: JSON.stringify({ is_enabled: !wf.is_enabled }) });
    load();
  };

  const runNow = async (id: number) => {
    try {
      const ex = await apiRequest(`/workflows/${id}/run`, { method: "POST" });
      notify(`Workflow finished with status: ${ex.status}`, ex.status === "failed" ? "error" : "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Automation Workflows</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure triggers, schedules, retry rules, and monitor step-by-step workflow executions.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" /> New Workflow
        </button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {workflows.map((w) => (
              <div key={w.id} className="card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold">{w.name}</h3>
                    <p className="text-xs text-slate-500">{w.description}</p>
                  </div>
                  <StatusBadge status={w.is_enabled ? "active" : "disconnected"} />
                </div>
                <p className="text-xs text-slate-500">
                  Type: <span className="font-mono">{w.workflow_type}</span> · Trigger: {w.trigger_type} {w.schedule_cron ? `(${w.schedule_cron})` : ""}
                </p>
                {w.last_run_at && (
                  <p className="text-xs text-slate-400">
                    Last Run: {new Date(w.last_run_at).toLocaleString()} — <StatusBadge status={w.last_status || "ok"} />
                  </p>
                )}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button className="btn-primary px-3 py-1 text-xs" onClick={() => runNow(w.id)}>
                    <Play className="h-3.5 w-3.5" /> Run Now
                  </button>
                  <button className="btn-secondary px-3 py-1 text-xs" onClick={() => toggle(w)}>
                    {w.is_enabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="card p-5">
            <h2 className="mb-3 text-base font-semibold">Recent Execution History</h2>
            {executions.length === 0 ? (
              <p className="text-sm text-slate-500">No workflow executions recorded yet. Click "Run Now" on any workflow above to test.</p>
            ) : (
              <div className="space-y-2">
                {executions.slice(0, 12).map((ex) => (
                  <div key={ex.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Execution #{ex.id} (Workflow #{ex.workflow_id}) · {ex.triggered_by}</span>
                      <StatusBadge status={ex.status} />
                    </div>
                    {ex.error_message && <p className="mt-1 text-rose-500">{ex.error_message}</p>}
                    <div className="mt-1.5 space-y-0.5 text-slate-500">
                      {ex.steps_log.map((s: any, idx: number) => (
                        <p key={idx}>• [{s.status}] {s.step}: {s.detail}</p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <Modal open={modalOpen} title="Create Automation Workflow" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3">
          <input className="input-field" required placeholder="Workflow Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <textarea rows={2} className="input-field" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <select className="input-field" value={form.workflow_type} onChange={(e) => setForm({ ...form, workflow_type: e.target.value })}>
              <option value="auto_publish">Automated Content Publishing</option>
              <option value="ai_reply">AI Customer Reply</option>
              <option value="lead_collection">Lead Collection & Qualification</option>
              <option value="analytics_report">Analytics Reporting</option>
              <option value="custom">Custom Workflow</option>
            </select>
            <input className="input-field" placeholder="Cron Schedule (e.g. 0 * * * *)" value={form.schedule_cron} onChange={(e) => setForm({ ...form, schedule_cron: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Create Workflow</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AIBrainSettingsModule({
  clientId,
  notify,
}: {
  clientId: number | null;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [config, setConfig] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () => {
    const qs = clientId ? `?client_id=${clientId}` : "";
    Promise.all([apiRequest(`/ai-brain/config${qs}`), apiRequest(`/ai-brain/usage${qs}`)]).then(([c, u]) => {
      setConfig(c);
      setUsage(u);
    });
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest("/ai-brain/config", {
        method: "PUT",
        body: JSON.stringify({
          client_id: clientId,
          provider: config.provider,
          text_model: config.text_model,
          image_model: config.image_model,
          api_key: apiKeyInput || undefined,
          custom_base_url: config.custom_base_url || undefined,
          temperature: Number(config.temperature),
          max_tokens: Number(config.max_tokens),
          system_prompt: config.system_prompt,
          business_knowledge: config.business_knowledge,
        }),
      });
      setApiKeyInput("");
      notify("AI Brain configuration saved (API key encrypted).", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!config) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">AI Brain Settings</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Modular AI provider configuration, models, encrypted API keys, business knowledge, and token usage tracking.
          </p>
        </div>
        <StatusBadge status={config.configured ? "configured" : "not_configured"} />
      </div>

      <form onSubmit={handleSave} className="card space-y-4 p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium">AI Provider</label>
            <select className="input-field" value={config.provider} onChange={(e) => setConfig({ ...config, provider: e.target.value })}>
              <option value="openai">OpenAI</option>
              <option value="custom_openai_compatible">OpenAI-Compatible (OpenRouter / Local / Custom)</option>
              <option value="anthropic">Anthropic (via Compatible Proxy)</option>
              <option value="gemini">Google Gemini (via OpenAI Compat)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Text Model</label>
            <input className="input-field" value={config.text_model} onChange={(e) => setConfig({ ...config, text_model: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Image Model</label>
            <input className="input-field" value={config.image_model} onChange={(e) => setConfig({ ...config, image_model: e.target.value })} />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">
              API Key (Encrypted in DB) {config.masked_api_key ? `· Current: ${config.masked_api_key}` : ""}
            </label>
            <input type="password" className="input-field" placeholder="sk-..." value={apiKeyInput} onChange={(e) => setApiKeyInput(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Custom Base URL (Optional)</label>
            <input className="input-field" placeholder="https://api.openai.com/v1" value={config.custom_base_url || ""} onChange={(e) => setConfig({ ...config, custom_base_url: e.target.value })} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium">System Prompt</label>
          <textarea rows={3} className="input-field" value={config.system_prompt || ""} onChange={(e) => setConfig({ ...config, system_prompt: e.target.value })} />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium">Business Knowledge Base</label>
          <textarea rows={3} className="input-field" placeholder="Brand details, products, pricing, FAQs..." value={config.business_knowledge || ""} onChange={(e) => setConfig({ ...config, business_knowledge: e.target.value })} />
        </div>

        <button type="submit" disabled={saving} className="btn-primary">
          <Save className="h-4 w-4" /> {saving ? "Saving..." : "Save AI Brain Settings"}
        </button>
      </form>

      {usage && (
        <div className="card p-5">
          <h2 className="mb-2 text-base font-semibold">AI Usage Logs ({usage.total_calls} calls · {usage.total_tokens} tokens)</h2>
          <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
            {usage.logs.map((l: any) => (
              <div key={l.id} className="flex items-center justify-between border-b border-slate-100 pb-1.5 dark:border-slate-800">
                <span>{l.task_type} ({l.provider}/{l.model}) — {l.total_tokens} tok</span>
                <StatusBadge status={l.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function APIIntegrationsModule({
  notify,
}: {
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [editing, setEditing] = useState<any>(null);
  const [creds, setCreds] = useState({ client_id: "", client_secret: "", redirect_uri: "" });

  const load = () => {
    apiRequest("/integrations").then(setItems);
  };

  useEffect(() => {
    load();
  }, []);

  const saveCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/integrations/${editing.platform}`, {
        method: "PUT",
        body: JSON.stringify({
          is_enabled: true,
          client_id: creds.client_id || undefined,
          client_secret: creds.client_secret || undefined,
          redirect_uri: creds.redirect_uri || undefined,
        }),
      });
      notify(res.message, res.status === "error" ? "error" : "success");
      setEditing(null);
      setCreds({ client_id: "", client_secret: "", redirect_uri: "" });
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const testConn = async (platform: string) => {
    const res = await apiRequest(`/integrations/${platform}/test`, { method: "POST" });
    notify(res.message, res.configured && res.status !== "error" ? "success" : "error");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">API Integrations (All 9 Platforms)</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure official OAuth 2.0, Bot Token, and Cloud API credentials. All secrets are encrypted server-side and never exposed to the frontend.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => (
          <div key={i.platform} className="card flex flex-col justify-between p-4">
            <div className="space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold">{i.name}</h3>
                  <p className="text-xs text-slate-500">{i.api_name} ({i.auth_type})</p>
                </div>
                <StatusBadge status={i.status} />
              </div>
              <p className="text-xs text-slate-500">{i.restrictions}</p>
              <p className="text-[11px] text-slate-400">Required Env: {i.required_env.join(", ")}</p>
              <p className="text-[11px] text-slate-400">Scopes: {i.required_scopes.slice(0, 3).join(", ")}{i.required_scopes.length > 3 ? "…" : ""}</p>
            </div>
            <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button className="btn-primary px-2.5 py-1 text-xs" onClick={() => { setEditing(i); setCreds({ client_id: "", client_secret: "", redirect_uri: i.redirect_uri || "" }); }}>
                Configure
              </button>
              <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => testConn(i.platform)}>
                <Zap className="h-3.5 w-3.5" /> Test
              </button>
              <a href={i.docs_url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-indigo-500 hover:underline inline-flex items-center gap-1">
                Docs <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        ))}
      </div>

      <Modal open={!!editing} title={`Configure ${editing?.name} API`} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={saveCreds} className="space-y-3">
            <AlertBanner type="info" message={`Required credentials: ${editing.required_env.join(", ")}`} />
            <div>
              <label className="mb-1 block text-xs font-medium">
                {editing.platform === "telegram" ? "Telegram Bot Token" : editing.platform === "whatsapp" ? "WhatsApp Phone Number ID" : "Client ID / App ID"}
              </label>
              <input className="input-field" placeholder={editing.masked_client_id || "Enter credential"} value={creds.client_id} onChange={(e) => setCreds({ ...creds, client_id: e.target.value })} />
            </div>
            {editing.platform !== "telegram" && (
              <div>
                <label className="mb-1 block text-xs font-medium">
                  {editing.platform === "whatsapp" ? "WhatsApp Permanent Access Token" : "Client Secret / App Secret"}
                </label>
                <input type="password" className="input-field" placeholder="Enter secret" value={creds.client_secret} onChange={(e) => setCreds({ ...creds, client_secret: e.target.value })} />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium">OAuth Redirect URI</label>
              <input className="input-field" value={creds.redirect_uri} onChange={(e) => setCreds({ ...creds, redirect_uri: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary">Save Encrypted Credentials</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function NotificationsModule({ clientId, notify }: { clientId: number | null; notify: (m: string, t?: "success" | "error") => void }) {
  const [items, setItems] = useState<any[]>([]);
  const load = () => {
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/notifications${qs}`).then(setItems);
  };
  useEffect(() => { load(); }, [clientId]);

  const markAll = async () => {
    await apiRequest("/notifications/read-all", { method: "POST" });
    notify("All notifications marked as read.", "success");
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">System alerts, publishing confirmations, and workflow error notices.</p>
        </div>
        <button className="btn-secondary" onClick={markAll}><CheckCheck className="h-4 w-4" /> Mark All Read</button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No notifications" description="You are all caught up." />
      ) : (
        <div className="space-y-2">
          {items.map((n) => (
            <div key={n.id} className={`card p-4 ${n.is_read ? "opacity-70" : "border-indigo-500/40"}`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm">{n.title}</span>
                <StatusBadge status={n.severity} />
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{n.message}</p>
              <p className="mt-1 text-[11px] text-slate-400">{new Date(n.created_at).toLocaleString()}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SystemSettingsModule({ notify }: { notify: (m: string, t?: "success" | "error") => void }) {
  const [data, setData] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    Promise.all([
      apiRequest("/system/settings"),
      apiRequest("/auth/users").catch(() => []),
      apiRequest("/system/audit-logs").catch(() => []),
    ]).then(([s, u, a]) => {
      setData(s);
      setUsers(u);
      setAuditLogs(a);
    });
  }, []);

  const exportBackup = async () => {
    try {
      await downloadFile("/system/backup/export", "platform_backup.json");
      notify("Backup snapshot exported!", "success");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  if (!data) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">System Settings & Security</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Runtime environment, RBAC user management, database backups, and audit logs.</p>
        </div>
        <button className="btn-secondary" onClick={exportBackup}><Download className="h-4 w-4" /> Export JSON Backup</button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-4 text-sm">
          <p className="text-xs text-slate-500">Environment</p>
          <p className="mt-1 font-bold uppercase">{data.runtime.app_env}</p>
        </div>
        <div className="card p-4 text-sm">
          <p className="text-xs text-slate-500">Database Engine</p>
          <p className="mt-1 font-bold uppercase">{data.runtime.database_driver}</p>
        </div>
        <div className="card p-4 text-sm">
          <p className="text-xs text-slate-500">Credential Encryption</p>
          <p className="mt-1 font-bold text-emerald-500 flex items-center gap-1"><Shield className="h-4 w-4" /> Fernet AES-128 Active</p>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="mb-3 text-base font-semibold">Users & Role-Based Access Control (RBAC)</h2>
        <div className="space-y-2 text-sm">
          {users.map((u) => (
            <div key={u.id} className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
              <div>
                <p className="font-semibold">{u.full_name} <span className="text-xs font-normal text-slate-500">({u.email})</span></p>
                <p className="text-xs text-slate-400">Role: {u.role} · Timezone: {u.timezone}</p>
              </div>
              <StatusBadge status={u.is_active ? "active" : "disconnected"} />
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5">
        <h2 className="mb-3 text-base font-semibold">Security Audit Trail</h2>
        <div className="max-h-64 space-y-1.5 overflow-y-auto text-xs">
          {auditLogs.map((l) => (
            <div key={l.id} className="flex items-center justify-between border-b border-slate-100 pb-1.5 dark:border-slate-800">
              <span><strong>{l.user_email}</strong> · {l.action} on {l.resource_type} #{l.resource_id || "-"}</span>
              <span className="text-slate-400">{new Date(l.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
