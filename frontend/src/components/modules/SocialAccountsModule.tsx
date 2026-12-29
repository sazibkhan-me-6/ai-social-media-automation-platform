"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Plus, RefreshCw, Trash2, Unplug } from "lucide-react";
import { apiRequest, PLATFORMS } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

export function SocialAccountsModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [platformFilter, setPlatformFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState({
    client_id: clientId || clients[0]?.id || 1,
    platform: "facebook",
    account_name: "",
    account_handle: "",
    platform_account_id: "",
    access_token: "",
  });

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (clientId) qs.set("client_id", String(clientId));
    if (platformFilter !== "all") qs.set("platform", platformFilter);
    apiRequest(`/social-accounts?${qs.toString()}`)
      .then(setAccounts)
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId, platformFilter]);

  useEffect(() => {
    if (clientId) setForm((f) => ({ ...f, client_id: clientId }));
    else if (clients[0]?.id) setForm((f) => ({ ...f, client_id: clients[0].id }));
  }, [clientId, clients]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/social-accounts", {
        method: "POST",
        body: JSON.stringify(form),
      });
      notify("Social account added.", "success");
      setModalOpen(false);
      setForm({ ...form, account_name: "", account_handle: "", platform_account_id: "", access_token: "" });
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleOAuthStart = async (platform: string, cid: number) => {
    try {
      const data = await apiRequest(`/social-accounts/oauth/authorize/${platform}?client_id=${cid}`);
      window.open(data.authorize_url, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleDisconnect = async (id: number) => {
    try {
      await apiRequest(`/social-accounts/${id}/disconnect`, { method: "POST" });
      notify("Account disconnected.", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this social account?")) return;
    try {
      await apiRequest(`/social-accounts/${id}`, { method: "DELETE" });
      notify("Account deleted.", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Social Account Manager</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Connect multiple accounts across Facebook, Instagram, TikTok, YouTube, LinkedIn, X, Pinterest, Telegram, and WhatsApp.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input-field w-44"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
          >
            <option value="all">All Platforms</option>
            {PLATFORMS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
          <button className="btn-primary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Connect Account
          </button>
        </div>
      </div>

      <AlertBanner
        type="info"
        message="Tokens are encrypted at rest with Fernet AES encryption. Accounts without an official OAuth or API token are marked 'Credentials Required' and will never simulate publishing."
      />

      {loading ? (
        <LoadingSpinner />
      ) : accounts.length === 0 ? (
        <EmptyState
          title="No social accounts connected yet"
          description="Add your first social media account and assign it to a personal or client workspace."
          action={<button className="btn-primary" onClick={() => setModalOpen(true)}>Connect First Account</button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => (
            <div key={a.id} className="card flex flex-col justify-between p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wide text-indigo-500">
                      {a.platform_name}
                    </span>
                    <h3 className="text-base font-bold">{a.account_name}</h3>
                    {a.account_handle && <p className="text-xs text-slate-500">{a.account_handle}</p>}
                  </div>
                  <StatusBadge status={a.status} />
                </div>

                <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <p>Client ID: #{a.client_id} · Auth: {a.auth_type}</p>
                  <p>Platform ID: {a.platform_account_id || "Not set"}</p>
                  {a.token_expires_at && (
                    <p className={a.token_expiring_soon ? "text-amber-500 font-medium" : ""}>
                      Token Expires: {new Date(a.token_expires_at).toLocaleDateString()}
                    </p>
                  )}
                  {a.last_error && (
                    <p className="mt-1 rounded bg-rose-50 p-1.5 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      {a.last_error}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {a.auth_type === "oauth2" && (
                  <button
                    className="btn-secondary text-xs py-1.5 px-2.5"
                    onClick={() => handleOAuthStart(a.platform, a.client_id)}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> OAuth Reconnect
                  </button>
                )}
                <button
                  className="btn-secondary text-xs py-1.5 px-2.5"
                  onClick={() => handleDisconnect(a.id)}
                >
                  <Unplug className="h-3.5 w-3.5" /> Disconnect
                </button>
                <button
                  className="btn-danger text-xs py-1.5 px-2.5 ml-auto"
                  onClick={() => handleDelete(a.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title="Connect Social Media Account" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Client Workspace</label>
              <select
                className="input-field"
                value={form.client_id}
                onChange={(e) => setForm({ ...form, client_id: Number(e.target.value) })}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Platform</label>
              <select
                className="input-field"
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
              >
                {PLATFORMS.map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Account Name *</label>
              <input
                className="input-field"
                required
                placeholder="e.g. Brand Official Page"
                value={form.account_name}
                onChange={(e) => setForm({ ...form, account_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Handle / Username</label>
              <input
                className="input-field"
                placeholder="e.g. @brandname"
                value={form.account_handle}
                onChange={(e) => setForm({ ...form, account_handle: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">
              Platform Account / Page / Channel ID (e.g. Facebook Page ID, Telegram @channel, LinkedIn URN)
            </label>
            <input
              className="input-field"
              value={form.platform_account_id}
              onChange={(e) => setForm({ ...form, platform_account_id: e.target.value })}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">
              Official OAuth Access Token / Bot Token (Optional now — encrypted in DB)
            </label>
            <input
              type="password"
              className="input-field"
              placeholder="Paste official token or leave blank to connect via OAuth later"
              value={form.access_token}
              onChange={(e) => setForm({ ...form, access_token: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Save Account</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
