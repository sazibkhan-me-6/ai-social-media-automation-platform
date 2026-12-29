"use client";

import React, { useEffect, useState } from "react";
import { Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { apiRequest, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

export function MarketingCampaignsModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const activeClientId = clientId || clients[0]?.id || 1;

  const [form, setForm] = useState({
    name: "",
    objective: "Lead Generation",
    target_platforms: ["facebook", "instagram"],
    target_audience: "",
    budget: 500,
    status: "active",
  });

  const load = () => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/campaigns${qs}`).then(setCampaigns).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest("/campaigns", {
      method: "POST",
      body: JSON.stringify({ ...form, client_id: activeClientId }),
    });
    notify("Marketing campaign created!", "success");
    setModalOpen(false);
    setForm({ name: "", objective: "Lead Generation", target_platforms: ["facebook", "instagram"], target_audience: "", budget: 500, status: "active" });
    load();
  };

  const togglePlatform = (key: string) => {
    setForm((prev) => ({
      ...prev,
      target_platforms: prev.target_platforms.includes(key)
        ? prev.target_platforms.filter((p) => p !== key)
        : [...prev.target_platforms, key],
    }));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Marketing Campaigns</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize multi-platform organic & paid campaigns and monitor connected advertising account performance.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" /> Create Campaign
        </button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : campaigns.length === 0 ? (
        <EmptyState title="No campaigns created" description="Launch your first multi-platform marketing campaign." action={<button className="btn-primary" onClick={() => setModalOpen(true)}>Create Campaign</button>} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {campaigns.map((c) => (
            <div key={c.id} className="card space-y-3 p-5">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-bold">{c.name}</h3>
                  <p className="text-xs text-slate-500">Objective: {c.objective} · Budget: ${c.budget} {c.currency}</p>
                </div>
                <StatusBadge status={c.status} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {c.target_platforms.map((p: string) => (
                  <span key={p} className="rounded bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{platformLabel(p)}</span>
                ))}
              </div>
              <p className="text-xs text-slate-500">Campaign Posts: {c.posts_published} published / {c.posts_total} total</p>
              <AlertBanner type="warning" message={c.ad_metrics_status} />
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title="Create Marketing Campaign" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <input className="input-field" required placeholder="Campaign Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <select className="input-field" value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })}>
              <option>Brand Awareness</option>
              <option>Lead Generation</option>
              <option>Website Traffic</option>
              <option>Product Launch</option>
              <option>Conversions & Sales</option>
            </select>
            <input type="number" className="input-field" placeholder="Budget (USD)" value={form.budget} onChange={(e) => setForm({ ...form, budget: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Target Platforms</label>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((p) => (
                <button
                  type="button"
                  key={p.key}
                  onClick={() => togglePlatform(p.key)}
                  className={`rounded-lg border px-2.5 py-1 text-xs ${form.target_platforms.includes(p.key) ? "border-indigo-500 bg-indigo-500/15 text-indigo-400" : "border-slate-300 dark:border-slate-700"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <textarea rows={2} className="input-field" placeholder="Target Audience Description" value={form.target_audience} onChange={(e) => setForm({ ...form, target_audience: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Create</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function CompetitorResearchModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: "", platform: "instagram", handle_or_url: "", industry: "", notes: "" });
  const activeClientId = clientId || clients[0]?.id || 1;

  const load = () => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/research/competitors${qs}`).then(setCompetitors).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest("/research/competitors", {
      method: "POST",
      body: JSON.stringify({ ...form, client_id: activeClientId }),
    });
    setForm({ name: "", platform: "instagram", handle_or_url: "", industry: "", notes: "" });
    notify("Competitor added.", "success");
    load();
  };

  const analyze = async (id: number) => {
    try {
      await apiRequest(`/research/competitors/${id}/analyze`, { method: "POST" });
      notify("AI competitor analysis completed!", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const remove = async (id: number) => {
    await apiRequest(`/research/competitors/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Competitor Research</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Track competitor accounts and run AI strategic positioning & content-gap analyses.
        </p>
      </div>

      <form onSubmit={handleAdd} className="card grid grid-cols-1 gap-3 p-4 md:grid-cols-5">
        <input className="input-field" required placeholder="Competitor Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select className="input-field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
          {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <input className="input-field" required placeholder="Handle or Public URL *" value={form.handle_or_url} onChange={(e) => setForm({ ...form, handle_or_url: e.target.value })} />
        <input className="input-field" placeholder="Industry" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
        <button type="submit" className="btn-primary"><Plus className="h-4 w-4" /> Add Competitor</button>
      </form>

      {loading ? (
        <LoadingSpinner />
      ) : competitors.length === 0 ? (
        <EmptyState title="No competitors tracked" description="Add competitor profiles above to monitor and analyze them with AI." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {competitors.map((c) => (
            <div key={c.id} className="card space-y-3 p-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase text-indigo-500">{platformLabel(c.platform)}</span>
                  <h3 className="font-bold">{c.name}</h3>
                  <p className="text-xs text-slate-500">{c.handle_or_url}</p>
                </div>
                <div className="flex gap-1.5">
                  <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => analyze(c.id)}>
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> AI Analyze
                  </button>
                  <button className="btn-danger px-2 py-1 text-xs" onClick={() => remove(c.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {c.latest_analysis && Object.keys(c.latest_analysis).length > 0 && (
                <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">
                  <p><strong>Positioning:</strong> {c.latest_analysis.positioning}</p>
                  {c.latest_analysis.gaps_and_opportunities && (
                    <p><strong>Opportunities:</strong> {c.latest_analysis.gaps_and_opportunities.join(" · ")}</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TrendResearchModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [reports, setReports] = useState<any[]>([]);
  const [running, setRunning] = useState(false);
  const [form, setForm] = useState({ research_type: "trend", query: "", platform: "all" });
  const activeClientId = clientId || clients[0]?.id || 1;

  const load = () => {
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/research/reports${qs}`).then(setReports);
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const runResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    try {
      await apiRequest("/research/run", {
        method: "POST",
        body: JSON.stringify({ ...form, client_id: activeClientId }),
      });
      notify("Research report generated!", "success");
      setForm({ ...form, query: "" });
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Trend & Hashtag Research</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          AI-powered trend discovery, hashtag recommendations, market insights, and audience content ideas.
        </p>
      </div>

      <form onSubmit={runResearch} className="card grid grid-cols-1 gap-3 p-4 md:grid-cols-4">
        <select className="input-field" value={form.research_type} onChange={(e) => setForm({ ...form, research_type: e.target.value })}>
          <option value="trend">Trending Topics</option>
          <option value="hashtag">Trending Hashtags</option>
          <option value="industry">Industry & Market Research</option>
          <option value="audience">Audience Engagement Research</option>
          <option value="content_ideas">Content Idea Recommendations</option>
        </select>
        <select className="input-field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
          <option value="all">All Platforms</option>
          {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <input className="input-field" required placeholder="Topic, niche, or keyword *" value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} />
        <button type="submit" disabled={running} className="btn-primary">
          <Search className="h-4 w-4" /> {running ? "Researching..." : "Run AI Research"}
        </button>
      </form>

      <div className="space-y-4">
        {reports.length === 0 ? (
          <EmptyState title="No research reports yet" description="Run a trend or hashtag research query above to generate actionable recommendations." />
        ) : (
          reports.map((r) => (
            <div key={r.id} className="card space-y-2 p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{r.query} <span className="text-xs font-normal text-indigo-500">({r.research_type} · {r.platform})</span></h3>
                <span className="text-xs text-slate-400">{new Date(r.created_at).toLocaleString()}</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">{r.summary}</p>
              {r.findings?.hashtags?.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {r.findings.hashtags.map((h: string, i: number) => (
                    <span key={i} className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">{h}</span>
                  ))}
                </div>
              )}
              {r.recommendations?.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-slate-500 dark:text-slate-400">
                  {r.recommendations.map((rec: string, i: number) => <li key={i}>{rec}</li>)}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
