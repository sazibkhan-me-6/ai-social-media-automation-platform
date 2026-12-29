"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Megaphone,
  MessageSquare,
  Send,
  Share2,
  Target,
  Users,
  Workflow,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest, platformLabel } from "@/lib/api";
import { AlertBanner, LoadingSpinner, StatCard, StatusBadge } from "@/components/ui";

export function DashboardModule({
  clientId,
  onNavigate,
}: {
  clientId: number | null;
  onNavigate: (tab: string) => void;
}) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    const qs = new URLSearchParams({ days: String(days) });
    if (clientId) qs.set("client_id", String(clientId));
    apiRequest(`/dashboard/overview?${qs.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [clientId, days]);

  if (loading) return <LoadingSpinner label="Loading admin dashboard..." />;
  if (error) return <AlertBanner type="error" message={error} />;
  if (!data) return null;

  const k = data.kpis;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Main Admin Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Centralized real-time overview across connected accounts, clients, publishing, inbox, leads, campaigns, and automation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input-field w-40"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={365}>Last 12 Months</option>
          </select>
        </div>
      </div>

      <AlertBanner type="info" message={data.metrics_notice} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Connected Accounts" value={`${k.total_connected_accounts} / ${k.total_accounts}`} sub="Across 9 supported platforms" icon={<Share2 className="h-5 w-5" />} />
        <StatCard label="Active Clients" value={k.total_clients} sub="Isolated workspaces" icon={<Users className="h-5 w-5" />} />
        <StatCard label="Published Posts" value={k.published_posts} sub={`${k.scheduled_posts} scheduled · ${k.pending_posts} pending`} icon={<Send className="h-5 w-5" />} />
        <StatCard label="Messages & Comments" value={k.total_messages} sub={`${k.unanswered_messages} unanswered · ${k.total_comments} comments`} icon={<MessageSquare className="h-5 w-5" />} />
        <StatCard label="Leads Captured" value={k.total_leads} sub={`${k.converted_leads} converted`} icon={<Target className="h-5 w-5" />} />
        <StatCard label="Active Campaigns" value={k.active_campaigns} sub="Marketing & Ads" icon={<Megaphone className="h-5 w-5" />} />
        <StatCard label="Active Workflows" value={k.active_workflows} sub="Automation engine" icon={<Workflow className="h-5 w-5" />} />
        <StatCard label="Engagement (API)" value={data.performance.engagement ?? "N/A"} sub={`Followers: ${data.performance.followers_latest ?? "N/A"}`} icon={<Activity className="h-5 w-5" />} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-4 text-base font-semibold">Platform-wise Activity</h2>
          {data.platform_breakdown.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.platform_breakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                  <XAxis dataKey="platform" tickFormatter={platformLabel} fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="posts_published" name="Published Posts" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="engagement" name="Engagement" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-slate-500">
              No published posts or synced platform metrics in this period yet.
            </p>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">API Connection Status (9 Platforms)</h2>
            <button onClick={() => onNavigate("integrations")} className="text-xs font-medium text-indigo-500 hover:underline">
              Configure APIs →
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {data.api_statuses.map((item: any) => (
              <div key={item.platform} className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                <div>
                  <p className="font-semibold">{item.name}</p>
                  <p className="text-slate-500">{item.connected_accounts}/{item.total_accounts} connected</p>
                </div>
                <StatusBadge status={item.configured ? "configured" : "not_configured"} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-500" />
            <h2 className="text-base font-semibold">Failed Automation & Publishing Alerts</h2>
          </div>
          {data.failed_alerts.length === 0 ? (
            <div className="flex items-center gap-2 py-6 text-sm text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" /> No failed jobs or publishing errors.
            </div>
          ) : (
            <div className="space-y-2">
              {data.failed_alerts.map((a: any, idx: number) => (
                <div key={idx} className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 text-xs dark:border-rose-900/50 dark:bg-rose-950/30">
                  <p className="font-semibold text-rose-700 dark:text-rose-300">{a.title}</p>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">{a.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-3 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-indigo-500" />
            <h2 className="text-base font-semibold">Recent Audit Activities</h2>
          </div>
          {data.recent_activities.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No recent activities logged yet.</p>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto">
              {data.recent_activities.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs last:border-0 dark:border-slate-800">
                  <div>
                    <span className="font-medium">{a.action.replace(/_/g, " ")}</span>{" "}
                    <span className="text-slate-500">on {a.resource_type} {a.resource_id ? `#${a.resource_id}` : ""}</span>
                    <p className="text-[11px] text-slate-400">{a.user_email}</p>
                  </div>
                  <span className="text-[11px] text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
