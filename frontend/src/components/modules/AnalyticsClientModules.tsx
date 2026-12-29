"use client";

import React, { useEffect, useState } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiRequest, downloadFile, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatCard, StatusBadge } from "@/components/ui";

export function AnalyticsReportsModule({
  clientId,
  notify,
}: {
  clientId: number | null;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [days, setDays] = useState(30);
  const [platform, setPlatform] = useState("all");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ days: String(days), platform });
    if (clientId) qs.set("client_id", String(clientId));
    apiRequest(`/analytics/summary?${qs.toString()}`)
      .then(setData)
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  }, [clientId, days, platform]);

  const exportReport = async (fmt: "pdf" | "csv" | "excel") => {
    try {
      const qs = new URLSearchParams({ days: String(days), platform });
      if (clientId) qs.set("client_id", String(clientId));
      const ext = fmt === "excel" ? "xlsx" : fmt;
      await downloadFile(`/analytics/export/${fmt}?${qs.toString()}`, `analytics_report.${ext}`);
      notify(`Exported ${fmt.toUpperCase()} report!`, "success");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  if (loading) return <LoadingSpinner />;
  if (!data) return null;

  const p = data.performance;
  const o = data.operational;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Analytics & Reports</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Performance metrics returned by connected platform APIs with PDF, CSV, and Excel report generation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input-field w-36" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Weekly (7d)</option>
            <option value={30}>Monthly (30d)</option>
            <option value={90}>Quarterly (90d)</option>
          </select>
          <select className="input-field w-40" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            <option value="all">All Platforms</option>
            {PLATFORMS.map((pl) => <option key={pl.key} value={pl.key}>{pl.label}</option>)}
          </select>
          <button className="btn-secondary" onClick={() => exportReport("pdf")}><Download className="h-4 w-4" /> PDF</button>
          <button className="btn-secondary" onClick={() => exportReport("csv")}><Download className="h-4 w-4" /> CSV</button>
          <button className="btn-secondary" onClick={() => exportReport("excel")}><Download className="h-4 w-4" /> Excel</button>
        </div>
      </div>

      <AlertBanner type={data.has_platform_api_metrics ? "success" : "warning"} message={data.metrics_notice} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <StatCard label="Reach" value={p.reach ?? "N/A"} />
        <StatCard label="Impressions" value={p.impressions ?? "N/A"} />
        <StatCard label="Engagement" value={p.engagement ?? "N/A"} />
        <StatCard label="Clicks" value={p.clicks ?? "N/A"} />
        <StatCard label="Video Views" value={p.video_views ?? "N/A"} />
        <StatCard label="Published Posts" value={o.published_posts} />
        <StatCard label="Scheduled Posts" value={o.scheduled_posts} />
        <StatCard label="Failed Posts" value={o.failed_posts} />
        <StatCard label="Leads Captured" value={o.total_leads} />
        <StatCard label="Converted Leads" value={o.converted_leads} />
      </div>

      <div className="card p-5">
        <h2 className="mb-4 text-base font-semibold">Platform Performance Comparison</h2>
        {data.platform_breakdown.length > 0 ? (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.platform_breakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="platform" tickFormatter={platformLabel} fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="posts_published" name="Published Posts" fill="#6366f1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="reach" name="Reach" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                <Bar dataKey="engagement" name="Engagement" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-12 text-center text-sm text-slate-500">No platform performance records in this date window.</p>
        )}
      </div>
    </div>
  );
}

export function ClientManagementModule({
  onRefreshClients,
  notify,
}: {
  onRefreshClients: () => void;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    company_name: "",
    industry: "",
    website: "",
    contact_email: "",
    workspace_type: "client",
    timezone: "UTC",
    brand_voice: "Professional & Engaging",
    business_info: "",
    ai_instructions: "",
  });

  const load = () => {
    setLoading(true);
    apiRequest("/clients").then(setClients).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/clients", { method: "POST", body: JSON.stringify(form) });
      notify("Client workspace created!", "success");
      setModalOpen(false);
      setForm({ name: "", company_name: "", industry: "", website: "", contact_email: "", workspace_type: "client", timezone: "UTC", brand_voice: "Professional & Engaging", business_info: "", ai_instructions: "" });
      load();
      onRefreshClients();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const toggleStatus = async (c: any) => {
    await apiRequest(`/clients/${c.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: c.status === "active" ? "inactive" : "active" }),
    });
    load();
    onRefreshClients();
  };

  const remove = async (id: number) => {
    if (!confirm("Delete this client workspace and all its isolated data?")) return;
    await apiRequest(`/clients/${id}`, { method: "DELETE" });
    notify("Client deleted.", "success");
    load();
    onRefreshClients();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Client Management (Multi-Tenant Workspaces)</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage personal business and agency client workspaces with isolated accounts, content, leads, and client-specific AI instructions.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" /> Add Client Workspace
        </button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : clients.length === 0 ? (
        <EmptyState title="No clients yet" description="Create your first client workspace." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => (
            <div key={c.id} className="card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold uppercase text-indigo-500">{c.workspace_type}</span>
                    <h3 className="text-base font-bold">{c.name}</h3>
                    <p className="text-xs text-slate-500">{[c.company_name, c.industry].filter(Boolean).join(" · ")}</p>
                  </div>
                  <StatusBadge status={c.status} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-center text-xs dark:bg-slate-950">
                  <div><p className="font-bold text-sm">{c.stats.accounts}</p><p className="text-slate-500">Accounts</p></div>
                  <div><p className="font-bold text-sm">{c.stats.posts}</p><p className="text-slate-500">Posts</p></div>
                  <div><p className="font-bold text-sm">{c.stats.leads}</p><p className="text-slate-500">Leads</p></div>
                </div>
                {c.ai_instructions && (
                  <p className="mt-2 line-clamp-2 text-xs text-slate-500">AI Instructions: {c.ai_instructions}</p>
                )}
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => toggleStatus(c)}>
                  {c.status === "active" ? "Deactivate" : "Activate"}
                </button>
                <button className="btn-danger ml-auto px-2 py-1 text-xs" onClick={() => remove(c.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title="Add Client Workspace" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input className="input-field" required placeholder="Workspace / Client Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select className="input-field" value={form.workspace_type} onChange={(e) => setForm({ ...form, workspace_type: e.target.value })}>
              <option value="client">Agency Client Workspace</option>
              <option value="personal">Personal Business Workspace</option>
            </select>
            <input className="input-field" placeholder="Company Name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
            <input className="input-field" placeholder="Industry" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
            <input className="input-field" placeholder="Contact Email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
            <input className="input-field" placeholder="Brand Voice" value={form.brand_voice} onChange={(e) => setForm({ ...form, brand_voice: e.target.value })} />
          </div>
          <textarea rows={2} className="input-field" placeholder="Business Knowledge / Products / FAQ (used by AI Brain)" value={form.business_info} onChange={(e) => setForm({ ...form, business_info: e.target.value })} />
          <textarea rows={2} className="input-field" placeholder="Client-Specific AI Instructions" value={form.ai_instructions} onChange={(e) => setForm({ ...form, ai_instructions: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Create Workspace</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
