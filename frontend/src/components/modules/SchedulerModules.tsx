"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Plus, RotateCcw, Send, Trash2 } from "lucide-react";
import { apiRequest, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

export function PostSchedulerModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [posts, setPosts] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"queue" | "calendar">("queue");
  const [modalOpen, setModalOpen] = useState(false);

  const activeClientId = clientId || clients[0]?.id || 1;
  const [form, setForm] = useState({
    social_account_id: "",
    post_format: "post",
    caption: "",
    hashtags: "",
    media_url: "",
    scheduled_at: new Date(Date.now() + 3600000).toISOString().slice(0, 16),
    timezone: "UTC",
    status: "scheduled",
  });

  const load = () => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    Promise.all([
      apiRequest(`/scheduler/posts${qs}`),
      apiRequest(`/social-accounts${qs}`),
    ])
      .then(([p, a]) => {
        setPosts(p);
        setAccounts(a);
        if (a.length > 0 && !form.social_account_id) {
          const preferred =
            a.find((x: any) => x.is_primary && x.status === "connected") ||
            a.find((x: any) => x.is_primary) ||
            a.find((x: any) => x.status === "connected") ||
            a[0];
          setForm((prev) => ({ ...prev, social_account_id: String(preferred.id) }));
        }
      })
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetAcct = accounts.find((a) => String(a.id) === String(form.social_account_id));
      await apiRequest("/scheduler/posts", {
        method: "POST",
        body: JSON.stringify({
          client_id: targetAcct?.client_id || activeClientId,
          social_account_id: Number(form.social_account_id),
          post_format: form.post_format,
          caption: form.caption,
          hashtags: form.hashtags.split(/\s+/).filter(Boolean),
          media_urls: form.media_url ? [form.media_url] : [],
          scheduled_at: new Date(form.scheduled_at).toISOString(),
          timezone: form.timezone,
          status: form.status,
        }),
      });
      notify("Post scheduled!", "success");
      setModalOpen(false);
      setForm({ ...form, caption: "", hashtags: "", media_url: "" });
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const publishNow = async (id: number) => {
    try {
      const res = await apiRequest(`/scheduler/posts/${id}/publish-now`, { method: "POST" });
      if (res.success) {
        notify("Confirmed published by platform API!", "success");
      } else {
        notify(`Publish failed: ${res.error_message}`, "error");
      }
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const remove = async (id: number) => {
    await apiRequest(`/scheduler/posts/${id}`, { method: "DELETE" });
    notify("Scheduled post deleted.", "success");
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Post Scheduler</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Schedule multi-platform posts, manage queues, validate platform rules, and publish via official APIs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className={viewMode === "queue" ? "btn-primary" : "btn-secondary"} onClick={() => setViewMode("queue")}>Queue View</button>
          <button className={viewMode === "calendar" ? "btn-primary" : "btn-secondary"} onClick={() => setViewMode("calendar")}>
            <Calendar className="h-4 w-4" /> Calendar View
          </button>
          <button className="btn-primary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Schedule Post
          </button>
        </div>
      </div>

      <AlertBanner
        type="info"
        message="A post is only marked 'Published' when the official platform API confirms success. Failed attempts record the exact API error and can be retried."
      />

      {loading ? (
        <LoadingSpinner />
      ) : posts.length === 0 ? (
        <EmptyState
          title="No scheduled posts"
          description="Schedule your first post to a connected social media account."
          action={<button className="btn-primary" onClick={() => setModalOpen(true)}>Schedule Post</button>}
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <tr>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Content</th>
                <th className="px-4 py-3">Scheduled For</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {posts.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-medium">
                    {platformLabel(p.platform)}
                    <div className="text-xs text-slate-400">{p.post_format}</div>
                  </td>
                  <td className="max-w-md px-4 py-3">
                    <p className="line-clamp-2">{p.caption}</p>
                    {p.error_message && (
                      <p className="mt-1 text-xs text-rose-500">{p.error_message}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(p.scheduled_at).toLocaleString()} ({p.timezone})
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {p.status !== "published" && (
                        <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => publishNow(p.id)}>
                          {p.status === "failed" ? <RotateCcw className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                          {p.status === "failed" ? "Retry" : "Publish Now"}
                        </button>
                      )}
                      <button className="btn-danger px-2 py-1 text-xs" onClick={() => remove(p.id)}>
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

      <Modal open={modalOpen} title="Schedule Social Media Post" onClose={() => setModalOpen(false)}>
        {accounts.length === 0 ? (
          <AlertBanner type="warning" message="Please connect at least one social account in Social Account Manager first." />
        ) : (
          <form onSubmit={handleSchedule} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Target Social Account *</label>
                <select className="input-field" required value={form.social_account_id} onChange={(e) => setForm({ ...form, social_account_id: e.target.value })}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.platform_name} — {a.account_name} ({a.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Post Format</label>
                <select className="input-field" value={form.post_format} onChange={(e) => setForm({ ...form, post_format: e.target.value })}>
                  <option value="post">Standard Post</option>
                  <option value="reel">Reel / Short</option>
                  <option value="video">Video</option>
                  <option value="pin">Pinterest Pin</option>
                  <option value="message">Direct / Channel Message</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Caption / Content *</label>
              <textarea rows={4} required className="input-field" value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Hashtags</label>
                <input className="input-field" placeholder="#socialmedia #growth" value={form.hashtags} onChange={(e) => setForm({ ...form, hashtags: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Public Media URL (Image/Video)</label>
                <input className="input-field" placeholder="https://..." value={form.media_url} onChange={(e) => setForm({ ...form, media_url: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Schedule Date & Time</label>
                <input type="datetime-local" required className="input-field" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Time Zone</label>
                <input className="input-field" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Initial Status</label>
                <select className="input-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="scheduled">Scheduled</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary">Save Schedule</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function PublishingHistoryModule({ clientId }: { clientId: number | null }) {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/scheduler/history${qs}`)
      .then(setLogs)
      .finally(() => setLoading(false));
  }, [clientId]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Publishing History</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Complete immutable audit trail of all API publishing attempts, confirmed platform post IDs, and API error responses.
        </p>
      </div>
      {loading ? (
        <LoadingSpinner />
      ) : logs.length === 0 ? (
        <EmptyState title="No publishing logs yet" description="Once you publish or execute scheduled posts, official API responses will appear here." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Post ID</th>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Platform Post ID / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3 text-xs text-slate-500">{new Date(l.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3">#{l.scheduled_post_id}</td>
                  <td className="px-4 py-3 font-medium">{platformLabel(l.platform)}</td>
                  <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                  <td className="px-4 py-3 text-xs">
                    {l.platform_post_id ? (
                      <span className="font-mono text-emerald-500">{l.platform_post_id}</span>
                    ) : (
                      <span className="text-rose-500">{l.error_message || "No details"}</span>
                    )}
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
