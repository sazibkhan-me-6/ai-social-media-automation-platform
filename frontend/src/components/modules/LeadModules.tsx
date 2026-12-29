"use client";

import React, { useEffect, useState } from "react";
import { Download, Plus, Sparkles, Trash2 } from "lucide-react";
import { apiRequest, downloadFile, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, StatusBadge } from "@/components/ui";

const LEAD_STATUSES = ["New", "Qualified", "Contacted", "Interested", "Follow-up", "Converted", "Not Interested"];

export function LeadGenerationModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const activeClientId = clientId || clients[0]?.id || 1;
  const [planForm, setPlanForm] = useState({ target_industry: "SaaS & E-commerce", target_location: "Global", source_platform: "linkedin", ideal_customer_profile: "Founders & Marketing Managers looking for social automation" });
  const [plan, setPlan] = useState<any>(null);
  const [planLoading, setPlanLoading] = useState(false);

  const [leadForm, setLeadForm] = useState({
    business_name: "",
    contact_name: "",
    email: "",
    phone: "",
    website: "",
    category: "",
    source_platform: "linkedin",
    buying_intent_signal: "",
  });

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanLoading(true);
    try {
      const res = await apiRequest("/leads/ai-discovery-plan", {
        method: "POST",
        body: JSON.stringify({ ...planForm, client_id: activeClientId }),
      });
      setPlan(res.plan);
      notify("Compliant AI lead discovery strategy generated!", "success");
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setPlanLoading(false);
    }
  };

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/leads", {
        method: "POST",
        body: JSON.stringify({ ...leadForm, client_id: activeClientId }),
      });
      notify("Lead saved, deduplicated, and quality-scored!", "success");
      setLeadForm({ business_name: "", contact_name: "", email: "", phone: "", website: "", category: "", source_platform: "linkedin", buying_intent_signal: "" });
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Social Media Lead Generation</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Capture publicly available business leads, detect duplicates, auto-score quality, and generate compliant buying-intent discovery plans.
        </p>
      </div>

      <AlertBanner
        type="info"
        message="Compliance Notice: Only permitted public business contact sources and official APIs are supported. Unauthorized scraping and private user data collection are strictly disabled."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleCapture} className="card space-y-3 p-5">
          <h2 className="text-base font-semibold">Capture / Save Business Lead</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input className="input-field" required placeholder="Business Name *" value={leadForm.business_name} onChange={(e) => setLeadForm({ ...leadForm, business_name: e.target.value })} />
            <input className="input-field" placeholder="Contact Person" value={leadForm.contact_name} onChange={(e) => setLeadForm({ ...leadForm, contact_name: e.target.value })} />
            <input className="input-field" type="email" placeholder="Public Business Email" value={leadForm.email} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} />
            <input className="input-field" placeholder="Business Phone" value={leadForm.phone} onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })} />
            <input className="input-field" placeholder="Website URL" value={leadForm.website} onChange={(e) => setLeadForm({ ...leadForm, website: e.target.value })} />
            <input className="input-field" placeholder="Business Category" value={leadForm.category} onChange={(e) => setLeadForm({ ...leadForm, category: e.target.value })} />
          </div>
          <select className="input-field" value={leadForm.source_platform} onChange={(e) => setLeadForm({ ...leadForm, source_platform: e.target.value })}>
            {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <textarea rows={2} className="input-field" placeholder="Buying Intent Signal (e.g., commented asking for pricing)" value={leadForm.buying_intent_signal} onChange={(e) => setLeadForm({ ...leadForm, buying_intent_signal: e.target.value })} />
          <button type="submit" className="btn-primary w-full">
            <Plus className="h-4 w-4" /> Save & Score Lead
          </button>
        </form>

        <div className="card space-y-4 p-5">
          <h2 className="text-base font-semibold">AI Compliant Lead Discovery Strategy</h2>
          <form onSubmit={handlePlan} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input className="input-field" required placeholder="Industry" value={planForm.target_industry} onChange={(e) => setPlanForm({ ...planForm, target_industry: e.target.value })} />
              <select className="input-field" value={planForm.source_platform} onChange={(e) => setPlanForm({ ...planForm, source_platform: e.target.value })}>
                {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </div>
            <input className="input-field" placeholder="Ideal Customer Profile" value={planForm.ideal_customer_profile} onChange={(e) => setPlanForm({ ...planForm, ideal_customer_profile: e.target.value })} />
            <button type="submit" disabled={planLoading} className="btn-secondary w-full">
              <Sparkles className="h-4 w-4 text-indigo-500" /> {planLoading ? "Generating Plan..." : "Generate AI Discovery Plan"}
            </button>
          </form>
          {plan && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">
              <p className="font-semibold">Buying Intent Keywords:</p>
              <p className="text-slate-600 dark:text-slate-300">{(plan.buying_intent_keywords || []).join(", ")}</p>
              <p className="font-semibold pt-1">Permitted Search Queries:</p>
              <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                {(plan.search_queries || []).map((q: string, i: number) => <li key={i}>{q}</li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function LeadManagerModule({
  clientId,
  notify,
}: {
  clientId: number | null;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [leads, setLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (clientId) qs.set("client_id", String(clientId));
    if (statusFilter !== "all") qs.set("status_filter", statusFilter);
    if (search) qs.set("search", search);
    apiRequest(`/leads?${qs.toString()}`)
      .then(setLeads)
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId, statusFilter, search]);

  const updateStatus = async (id: number, status: string) => {
    await apiRequest(`/leads/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    notify(`Lead updated to ${status}.`, "success");
    load();
  };

  const aiQualify = async (id: number) => {
    try {
      await apiRequest(`/leads/${id}/ai-qualify`, { method: "POST" });
      notify("Lead qualified by AI Brain!", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleExport = async () => {
    try {
      const qs = clientId ? `?client_id=${clientId}` : "";
      await downloadFile(`/leads/export/csv${qs}`, "leads_export.csv");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const remove = async (id: number) => {
    await apiRequest(`/leads/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Lead Manager</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track leads through New → Qualified → Contacted → Interested → Follow-up → Converted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input-field w-48" placeholder="Search business..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input-field w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn-secondary" onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : leads.length === 0 ? (
        <EmptyState title="No leads found" description="Add leads from Lead Generation to manage your sales pipeline." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <tr>
                <th className="px-4 py-3">Business & Contact</th>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Quality Score</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {leads.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{l.business_name}</p>
                    <p className="text-xs text-slate-500">{[l.contact_name, l.email, l.phone].filter(Boolean).join(" · ")}</p>
                    {l.website && <p className="text-xs text-indigo-500">{l.website}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs">{platformLabel(l.source_platform)}</td>
                  <td className="px-4 py-3 font-bold">{l.quality_score}/100</td>
                  <td className="px-4 py-3">
                    <select
                      className="input-field py-1 text-xs w-36"
                      value={l.status}
                      onChange={(e) => updateStatus(l.id, e.target.value)}
                    >
                      {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button className="btn-secondary px-2 py-1 text-xs" onClick={() => aiQualify(l.id)}>
                        <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> AI Score
                      </button>
                      <button className="btn-danger px-2 py-1 text-xs" onClick={() => remove(l.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
