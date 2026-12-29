"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  LogIn,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  Unplug,
} from "lucide-react";
import { apiRequest, getApiBase, PLATFORMS } from "@/lib/api";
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
  const [platformsInfo, setPlatformsInfo] = useState<any[]>([]);
  const [platformFilter, setPlatformFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [connectTab, setConnectTab] = useState<"oauth" | "direct_api" | "manual">("oauth");
  const [oauthWaiting, setOauthWaiting] = useState(false);

  // Selected workspace & platform for Login & Connect
  const [targetClientId, setTargetClientId] = useState<number>(clientId || clients[0]?.id || 1);
  const [selectedPlatform, setSelectedPlatform] = useState<string>("facebook");

  // Inline OAuth App Credentials setup (when platform app credentials aren't configured yet)
  const [showInlineSetup, setShowInlineSetup] = useState(false);
  const [oauthAppForm, setOauthAppForm] = useState({ client_id: "", client_secret: "" });
  const [savingAppCreds, setSavingAppCreds] = useState(false);

  // Direct API Verification form (Telegram / WhatsApp)
  const [directForm, setDirectForm] = useState({
    platform: "telegram",
    access_token: "",
    platform_account_id: "",
    phone_number_id: "",
    account_name: "",
  });
  const [verifyingDirect, setVerifyingDirect] = useState(false);

  // Manual entry form
  const [manualForm, setManualForm] = useState({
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
    Promise.all([
      apiRequest(`/social-accounts?${qs.toString()}`),
      apiRequest("/social-accounts/platforms"),
    ])
      .then(([accts, plats]) => {
        setAccounts(accts);
        setPlatformsInfo(plats);
      })
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId, platformFilter]);

  useEffect(() => {
    if (clientId) setTargetClientId(clientId);
    else if (clients[0]?.id) setTargetClientId(clients[0].id);
  }, [clientId, clients]);

  // Listen for OAuth popup completion postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "sma-oauth-complete") {
        setOauthWaiting(false);
        if (event.data.success) {
          notify(event.data.message || `${event.data.platform} connected successfully!`, "success");
          setModalOpen(false);
          load();
        } else {
          notify(event.data.message || `OAuth connection failed for ${event.data.platform}.`, "error");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const currentPlatformSpec = platformsInfo.find((p) => p.key === selectedPlatform);
  const callbackPreviewUrl =
    typeof window !== "undefined"
      ? `${getApiBase() || window.location.origin}/api/v1/social-accounts/oauth/callback/${selectedPlatform}`
      : "";

  const openConnectForPlatform = (platformKey: string) => {
    const spec = platformsInfo.find((p) => p.key === platformKey);
    if (spec?.auth_type === "oauth2") {
      setSelectedPlatform(platformKey);
      setConnectTab("oauth");
      setShowInlineSetup(!spec.configured);
    } else {
      setDirectForm((f) => ({ ...f, platform: platformKey }));
      setConnectTab("direct_api");
    }
    setModalOpen(true);
  };

  const handleOAuthLogin = async (platform: string, cid: number, accountId?: number) => {
    try {
      setOauthWaiting(true);
      const qs = new URLSearchParams({
        client_id: String(cid),
        frontend_origin: window.location.origin,
      });
      if (accountId) qs.set("account_id", String(accountId));
      const data = await apiRequest(`/social-accounts/oauth/authorize/${platform}?${qs.toString()}`);

      const width = 620;
      const height = 720;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(
        data.authorize_url,
        `oauth_${platform}`,
        `width=${width},height=${height},left=${left},top=${top},noopener=no`
      );
      if (!popup) {
        setOauthWaiting(false);
        notify("Popup blocked by browser. Please allow popups for this site and try again.", "error");
        return;
      }

      // Stop waiting state if user closes popup manually
      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setOauthWaiting(false);
        }
      }, 600);
    } catch (err: any) {
      setOauthWaiting(false);
      notify(err.message, "error");
      if (err.message?.toLowerCase().includes("not configured")) {
        setSelectedPlatform(platform);
        setConnectTab("oauth");
        setShowInlineSetup(true);
        setModalOpen(true);
      }
    }
  };

  const handleSaveInlineOAuthCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAppCreds(true);
    try {
      const res = await apiRequest(`/integrations/${selectedPlatform}`, {
        method: "PUT",
        body: JSON.stringify({
          is_enabled: true,
          client_id: oauthAppForm.client_id,
          client_secret: oauthAppForm.client_secret,
          redirect_uri: callbackPreviewUrl,
        }),
      });
      notify(res.message || "OAuth App credentials saved! You can now log in.", "success");
      setOauthAppForm({ client_id: "", client_secret: "" });
      setShowInlineSetup(false);
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setSavingAppCreds(false);
    }
  };

  const handleDirectVerifyConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingDirect(true);
    try {
      await apiRequest("/social-accounts/verify-connect", {
        method: "POST",
        body: JSON.stringify({
          client_id: targetClientId,
          ...directForm,
        }),
      });
      notify(`${directForm.platform.toUpperCase()} verified & connected via official API!`, "success");
      setDirectForm({ platform: directForm.platform, access_token: "", platform_account_id: "", phone_number_id: "", account_name: "" });
      setModalOpen(false);
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setVerifyingDirect(false);
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/social-accounts", {
        method: "POST",
        body: JSON.stringify({ ...manualForm, client_id: targetClientId }),
      });
      notify("Social account saved.", "success");
      setModalOpen(false);
      setManualForm({ platform: "facebook", account_name: "", account_handle: "", platform_account_id: "", access_token: "" });
      load();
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

  const copyCallback = () => {
    if (callbackPreviewUrl) {
      navigator.clipboard.writeText(callbackPreviewUrl);
      notify("OAuth Redirect URI copied to clipboard.", "success");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Social Account Manager</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Log in directly to official social platforms via OAuth 2.0 or verify Bot/Cloud API tokens to connect multiple accounts.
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
          <button
            className="btn-primary"
            onClick={() => {
              setConnectTab("oauth");
              setModalOpen(true);
            }}
          >
            <LogIn className="h-4 w-4" /> Login & Connect Platform
          </button>
        </div>
      </div>

      {/* Quick Platform Login & Connect Bar */}
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Quick Platform Login & Connect</h2>
            <p className="text-xs text-slate-500">
              Click any platform below to sign in with your official account and link it to your selected client workspace.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Target Workspace:</span>
            <select
              className="input-field w-48 py-1 text-xs"
              value={targetClientId}
              onChange={(e) => setTargetClientId(Number(e.target.value))}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
          {PLATFORMS.map((p) => {
            const spec = platformsInfo.find((x) => x.key === p.key);
            const configured = spec?.configured;
            return (
              <button
                key={p.key}
                onClick={() => openConnectForPlatform(p.key)}
                className="flex flex-col items-center justify-between rounded-xl border border-slate-200 p-3 text-center transition hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:bg-indigo-950/30"
              >
                <span
                  className="mb-1.5 h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: p.color }}
                />
                <span className="text-xs font-semibold">{p.label}</span>
                <span className="mt-1 text-[10px] text-slate-500">
                  {spec?.auth_type === "oauth2" ? (configured ? "OAuth Ready" : "Setup OAuth") : "API Login"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : accounts.length === 0 ? (
        <EmptyState
          title="No social accounts connected yet"
          description="Click any platform above or press 'Login & Connect Platform' to sign in and connect your first account."
          action={
            <button className="btn-primary" onClick={() => setModalOpen(true)}>
              <LogIn className="h-4 w-4" /> Login & Connect Platform
            </button>
          }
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
                  <p>Workspace ID: #{a.client_id} · Auth: {a.auth_type}</p>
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
                    className="btn-primary text-xs py-1.5 px-2.5"
                    disabled={oauthWaiting}
                    onClick={() => handleOAuthLogin(a.platform, a.client_id, a.id)}
                  >
                    <LogIn className="h-3.5 w-3.5" /> {a.status === "connected" ? "Re-Login" : "Login & Connect"}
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

      {/* Connect Platform Modal */}
      <Modal
        open={modalOpen}
        title="Connect Social Media Platform"
        onClose={() => {
          setModalOpen(false);
          setOauthWaiting(false);
        }}
      >
        <div className="space-y-4">
          {/* Workspace Selector */}
          <div>
            <label className="mb-1 block text-xs font-medium">Assign to Client Workspace</label>
            <select
              className="input-field"
              value={targetClientId}
              onChange={(e) => setTargetClientId(Number(e.target.value))}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Connection Method Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setConnectTab("oauth")}
              className={connectTab === "oauth" ? "btn-primary text-xs py-1.5" : "btn-secondary text-xs py-1.5"}
            >
              <LogIn className="h-3.5 w-3.5" /> Platform OAuth Login
            </button>
            <button
              type="button"
              onClick={() => setConnectTab("direct_api")}
              className={connectTab === "direct_api" ? "btn-primary text-xs py-1.5" : "btn-secondary text-xs py-1.5"}
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Telegram / WhatsApp API Login
            </button>
            <button
              type="button"
              onClick={() => setConnectTab("manual")}
              className={connectTab === "manual" ? "btn-primary text-xs py-1.5" : "btn-secondary text-xs py-1.5"}
            >
              <KeyRound className="h-3.5 w-3.5" /> Manual Token
            </button>
          </div>

          {/* TAB 1: Official OAuth 2.0 Platform Login */}
          {connectTab === "oauth" && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium">Select OAuth Platform</label>
                <select
                  className="input-field"
                  value={selectedPlatform}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedPlatform(next);
                    const spec = platformsInfo.find((p) => p.key === next);
                    setShowInlineSetup(!spec?.configured);
                  }}
                >
                  {PLATFORMS.filter((p) => p.key !== "telegram" && p.key !== "whatsapp").map((p) => {
                    const spec = platformsInfo.find((x) => x.key === p.key);
                    return (
                      <option key={p.key} value={p.key}>
                        {p.label} — {spec?.configured ? "Ready for OAuth Login" : "OAuth App Setup Needed"}
                      </option>
                    );
                  })}
                </select>
              </div>

              {currentPlatformSpec && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{currentPlatformSpec.name} ({currentPlatformSpec.api_name})</span>
                    <StatusBadge status={currentPlatformSpec.configured ? "configured" : "not_configured"} />
                  </div>
                  <p className="text-slate-500">{currentPlatformSpec.restrictions}</p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                    <span className="truncate font-mono text-[11px] text-slate-500">
                      Callback URI: {callbackPreviewUrl}
                    </span>
                    <button type="button" onClick={copyCallback} className="text-indigo-500 hover:underline inline-flex items-center gap-1 shrink-0">
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                  </div>
                </div>
              )}

              {currentPlatformSpec?.configured ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={oauthWaiting}
                    onClick={() => handleOAuthLogin(selectedPlatform, targetClientId)}
                    className="btn-primary w-full py-2.5"
                  >
                    {oauthWaiting ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" /> Waiting for {currentPlatformSpec.name} Login in Popup...
                      </>
                    ) : (
                      <>
                        <LogIn className="h-4 w-4" /> Continue & Login with {currentPlatformSpec.name}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInlineSetup(!showInlineSetup)}
                    className="text-xs text-slate-400 hover:text-indigo-400 inline-flex items-center gap-1"
                  >
                    <Settings2 className="h-3.5 w-3.5" /> Update {currentPlatformSpec.name} OAuth App Credentials
                  </button>
                </div>
              ) : (
                <AlertBanner
                  type="warning"
                  message={`To log in with ${currentPlatformSpec?.name || selectedPlatform}, enter your official ${currentPlatformSpec?.required_env?.join(" & ")} credentials below (encrypted server-side).`}
                />
              )}

              {showInlineSetup && currentPlatformSpec && (
                <form onSubmit={handleSaveInlineOAuthCreds} className="space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold">Configure {currentPlatformSpec.name} OAuth App</p>
                    <a
                      href={currentPlatformSpec.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-indigo-400 hover:underline inline-flex items-center gap-1"
                    >
                      Developer Portal <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      className="input-field"
                      required
                      placeholder={currentPlatformSpec.required_env?.[0] || "Client ID / App ID"}
                      value={oauthAppForm.client_id}
                      onChange={(e) => setOauthAppForm({ ...oauthAppForm, client_id: e.target.value })}
                    />
                    <input
                      type="password"
                      className="input-field"
                      required
                      placeholder={currentPlatformSpec.required_env?.[1] || "Client Secret / App Secret"}
                      value={oauthAppForm.client_secret}
                      onChange={(e) => setOauthAppForm({ ...oauthAppForm, client_secret: e.target.value })}
                    />
                  </div>
                  <button type="submit" disabled={savingAppCreds} className="btn-primary w-full text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {savingAppCreds ? "Saving..." : `Save & Enable ${currentPlatformSpec.name} Login`}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: Direct Official API Verification (Telegram & WhatsApp) */}
          {connectTab === "direct_api" && (
            <form onSubmit={handleDirectVerifyConnect} className="space-y-3">
              <AlertBanner
                type="info"
                message="Telegram and WhatsApp use official Bot Token / Cloud API authentication. Credentials are verified live against the official API before connecting."
              />
              <div>
                <label className="mb-1 block text-xs font-medium">Platform</label>
                <select
                  className="input-field"
                  value={directForm.platform}
                  onChange={(e) => setDirectForm({ ...directForm, platform: e.target.value })}
                >
                  <option value="telegram">Telegram (Bot API)</option>
                  <option value="whatsapp">WhatsApp (Business Cloud API)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  {directForm.platform === "telegram" ? "Telegram Bot Token (from @BotFather) *" : "WhatsApp Permanent Access Token *"}
                </label>
                <input
                  type="password"
                  required
                  className="input-field"
                  placeholder={directForm.platform === "telegram" ? "123456:ABC-DEF..." : "EAAG..."}
                  value={directForm.access_token}
                  onChange={(e) => setDirectForm({ ...directForm, access_token: e.target.value })}
                />
              </div>
              {directForm.platform === "whatsapp" && (
                <div>
                  <label className="mb-1 block text-xs font-medium">WhatsApp Phone Number ID *</label>
                  <input
                    required
                    className="input-field"
                    placeholder="e.g. 105928374651234"
                    value={directForm.phone_number_id}
                    onChange={(e) => setDirectForm({ ...directForm, phone_number_id: e.target.value })}
                  />
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    {directForm.platform === "telegram" ? "Channel / Chat ID (e.g. @mychannel)" : "Default Recipient / Business ID"}
                  </label>
                  <input
                    className="input-field"
                    value={directForm.platform_account_id}
                    onChange={(e) => setDirectForm({ ...directForm, platform_account_id: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Custom Display Name (Optional)</label>
                  <input
                    className="input-field"
                    placeholder="Auto-detected if blank"
                    value={directForm.account_name}
                    onChange={(e) => setDirectForm({ ...directForm, account_name: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={verifyingDirect} className="btn-primary">
                  <ShieldCheck className="h-4 w-4" /> {verifyingDirect ? "Verifying Live..." : "Verify & Connect"}
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: Manual Account / Token Setup */}
          {connectTab === "manual" && (
            <form onSubmit={handleManualCreate} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Platform</label>
                  <select
                    className="input-field"
                    value={manualForm.platform}
                    onChange={(e) => setManualForm({ ...manualForm, platform: e.target.value })}
                  >
                    {PLATFORMS.map((p) => (
                      <option key={p.key} value={p.key}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Account Name *</label>
                  <input
                    className="input-field"
                    required
                    placeholder="e.g. Brand Official Page"
                    value={manualForm.account_name}
                    onChange={(e) => setManualForm({ ...manualForm, account_name: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  className="input-field"
                  placeholder="Handle (e.g. @brand)"
                  value={manualForm.account_handle}
                  onChange={(e) => setManualForm({ ...manualForm, account_handle: e.target.value })}
                />
                <input
                  className="input-field"
                  placeholder="Platform Page / Account ID"
                  value={manualForm.platform_account_id}
                  onChange={(e) => setManualForm({ ...manualForm, platform_account_id: e.target.value })}
                />
              </div>
              <input
                type="password"
                className="input-field"
                placeholder="Pre-issued Official Access Token (optional, encrypted)"
                value={manualForm.access_token}
                onChange={(e) => setManualForm({ ...manualForm, access_token: e.target.value })}
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn-primary"><Plus className="h-4 w-4" /> Save Account</button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}
