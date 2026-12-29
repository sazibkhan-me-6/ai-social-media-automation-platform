"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Globe,
  KeyRound,
  LogIn,
  MessageSquare,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { AlertBanner, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

const PORTAL_PLATFORMS = [
  {
    key: "facebook",
    name: "Facebook",
    color: "#1877F2",
    loginUrl: "https://www.facebook.com/login",
    businessUrl: "https://business.facebook.com/",
    description: "Log in to Facebook Pages & Meta Business Suite.",
    authType: "oauth2",
  },
  {
    key: "instagram",
    name: "Instagram",
    color: "#E4405F",
    loginUrl: "https://www.instagram.com/accounts/login/",
    businessUrl: "https://business.facebook.com/",
    description: "Log in to Instagram Professional / Creator account.",
    authType: "oauth2",
  },
  {
    key: "tiktok",
    name: "TikTok",
    color: "#00F2EA",
    loginUrl: "https://www.tiktok.com/login",
    businessUrl: "https://www.tiktok.com/tiktokstudio",
    description: "Log in to TikTok & TikTok Studio.",
    authType: "oauth2",
  },
  {
    key: "youtube",
    name: "YouTube",
    color: "#FF0000",
    loginUrl: "https://accounts.google.com/ServiceLogin?service=youtube",
    businessUrl: "https://studio.youtube.com/",
    description: "Log in to YouTube Channel & YouTube Studio.",
    authType: "oauth2",
  },
  {
    key: "linkedin",
    name: "LinkedIn",
    color: "#0A66C2",
    loginUrl: "https://www.linkedin.com/login",
    businessUrl: "https://www.linkedin.com/campaignmanager/",
    description: "Log in to LinkedIn Profile & Company Pages.",
    authType: "oauth2",
  },
  {
    key: "x",
    name: "X (Twitter)",
    color: "#1DA1F2",
    loginUrl: "https://x.com/i/flow/login",
    businessUrl: "https://ads.x.com/",
    description: "Log in to X (Twitter) account & X Pro.",
    authType: "oauth2",
  },
  {
    key: "pinterest",
    name: "Pinterest",
    color: "#BD081C",
    loginUrl: "https://www.pinterest.com/login/",
    businessUrl: "https://www.pinterest.com/business/hub/",
    description: "Log in to Pinterest Business Hub & Boards.",
    authType: "oauth2",
  },
  {
    key: "telegram",
    name: "Telegram",
    color: "#26A5E4",
    loginUrl: "https://web.telegram.org/",
    businessUrl: "https://t.me/BotFather",
    description: "Open Telegram Web & BotFather to manage channels/bots.",
    authType: "bot_token",
  },
  {
    key: "whatsapp",
    name: "WhatsApp",
    color: "#25D366",
    loginUrl: "https://web.whatsapp.com/",
    businessUrl: "https://business.facebook.com/wa/manage/home/",
    description: "Open WhatsApp Web & WhatsApp Business Manager.",
    authType: "cloud_api",
  },
];

export function SocialLoginPortalModule({
  clientId,
  clients,
  onNavigate,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  onNavigate: (tab: string) => void;
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [platformsInfo, setPlatformsInfo] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [targetClientId, setTargetClientId] = useState<number>(clientId || clients[0]?.id || 1);
  const [oauthBusy, setOauthBusy] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  // Grant Account Access Modal state (opens automatically when Login Portal is launched)
  const [accessModalPlatform, setAccessModalPlatform] = useState<any>(null);
  const [accessGrantedAccount, setAccessGrantedAccount] = useState<any>(null);
  const [granting, setGranting] = useState(false);
  const [accessForm, setAccessForm] = useState({
    account_name: "",
    account_handle: "",
    platform_account_id: "",
    access_token: "",
    phone_number_id: "",
    auto_publish: true,
    ai_auto_reply: true,
    comment_monitoring: true,
    analytics_sync: true,
    set_as_primary: true,
  });

  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).electronAPI?.isDesktop) {
      setIsDesktop(true);
    }
  }, []);

  useEffect(() => {
    if (clientId) setTargetClientId(clientId);
    else if (clients[0]?.id) setTargetClientId(clients[0].id);
  }, [clientId, clients]);

  const load = () => {
    setLoading(true);
    const qs = targetClientId ? `?client_id=${targetClientId}` : "";
    Promise.all([
      apiRequest(`/social-accounts${qs}`),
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
  }, [targetClientId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "sma-oauth-complete") {
        setOauthBusy(null);
        if (event.data.success) {
          notify(event.data.message || "Platform access granted via OAuth!", "success");
          if (event.data.account) {
            setAccessGrantedAccount(event.data.account);
          }
          load();
        } else {
          notify(event.data.message || "OAuth authorization failed.", "error");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const openPortalAndAccess = async (portalItem: (typeof PORTAL_PLATFORMS)[number], openWindow = true) => {
    setAccessGrantedAccount(null);
    setAccessForm({
      account_name: "",
      account_handle: "",
      platform_account_id: "",
      access_token: "",
      phone_number_id: "",
      auto_publish: true,
      ai_auto_reply: true,
      comment_monitoring: true,
      analytics_sync: true,
      set_as_primary: true,
    });
    setAccessModalPlatform(portalItem);

    if (!openWindow) return;

    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.openPlatformPortal) {
      try {
        await electronAPI.openPlatformPortal(portalItem.key, portalItem.loginUrl, targetClientId);
        notify(`Opened ${portalItem.name} Login Portal. After logging in, click 'Grant Account Access' below to use it across the software.`, "success");
        return;
      } catch (err: any) {
        notify(err.message || "Could not open desktop portal window.", "error");
      }
    }

    const width = 1120;
    const height = 780;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    const popup = window.open(
      portalItem.loginUrl,
      `portal_${targetClientId}_${portalItem.key}`,
      `width=${width},height=${height},left=${left},top=${top}`
    );
    if (!popup) {
      notify("Popup blocked by browser. Allow popups or use the Grant Access panel below.", "error");
    }
  };

  const openBusinessUrl = async (platformKey: string, url: string) => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.openPlatformPortal) {
      await electronAPI.openPlatformPortal(`${platformKey}_studio`, url, targetClientId);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleOAuthConnect = async (platformKey: string) => {
    const spec = platformsInfo.find((p) => p.key === platformKey);
    if (spec && spec.auth_type !== "oauth2") {
      const portalItem = PORTAL_PLATFORMS.find((x) => x.key === platformKey);
      if (portalItem) openPortalAndAccess(portalItem, false);
      return;
    }
    try {
      setOauthBusy(platformKey);
      const qs = new URLSearchParams({
        client_id: String(targetClientId),
        frontend_origin: window.location.origin,
      });
      const data = await apiRequest(`/social-accounts/oauth/authorize/${platformKey}?${qs.toString()}`);
      const width = 620;
      const height = 720;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(
        data.authorize_url,
        `oauth_${platformKey}`,
        `width=${width},height=${height},left=${left},top=${top},noopener=no`
      );
      if (!popup) {
        setOauthBusy(null);
        notify("Popup blocked. Please allow popups for OAuth login.", "error");
        return;
      }
      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setOauthBusy(null);
        }
      }, 600);
    } catch (err: any) {
      setOauthBusy(null);
      notify(err.message, "error");
    }
  };

  const handleGrantPortalAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessModalPlatform) return;
    setGranting(true);
    try {
      const created = await apiRequest("/social-accounts/portal-access", {
        method: "POST",
        body: JSON.stringify({
          client_id: targetClientId,
          platform: accessModalPlatform.key,
          account_name: accessForm.account_name,
          account_handle: accessForm.account_handle || undefined,
          platform_account_id: accessForm.platform_account_id || undefined,
          access_token: accessForm.access_token || undefined,
          phone_number_id: accessForm.phone_number_id || undefined,
          auto_publish: accessForm.auto_publish,
          ai_auto_reply: accessForm.ai_auto_reply,
          comment_monitoring: accessForm.comment_monitoring,
          analytics_sync: accessForm.analytics_sync,
          set_as_primary: accessForm.set_as_primary,
        }),
      });
      setAccessGrantedAccount(created);
      notify(`Account access granted for ${created.account_name}! Ready to use across all modules.`, "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setGranting(false);
    }
  };

  const handleSetPrimary = async (acc: any) => {
    try {
      await apiRequest(`/social-accounts/${acc.id}/grant-access`, {
        method: "POST",
        body: JSON.stringify({
          auto_publish: true,
          ai_auto_reply: true,
          comment_monitoring: true,
          analytics_sync: true,
          set_as_primary: true,
        }),
      });
      notify(`${acc.account_name} is now the active primary account for ${acc.platform_name}.`, "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const modalSpec = accessModalPlatform
    ? platformsInfo.find((p) => p.key === accessModalPlatform.key)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Social Media Login Portal</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Open any platform login portal, grant account access to the software, and use that active account across Publishing, AI Inbox, Comments, Campaigns & Analytics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Workspace:</span>
          <select
            className="input-field w-52 text-xs"
            value={targetClientId}
            onChange={(e) => setTargetClientId(Number(e.target.value))}
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button className="btn-secondary text-xs" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      <AlertBanner
        type="info"
        message={
          isDesktop
            ? "Desktop Mode: Clicking 'Open Login Portal' launches a workspace-isolated native login window AND opens the 'Grant Account Access' panel so you can authorize the account for all software modules."
            : "Clicking 'Open Login Portal' opens the official platform login AND displays the 'Grant Account Access' panel so you can authorize and activate that account across all software modules."
        }
      />

      {loading ? (
        <LoadingSpinner label="Loading Social Media Login Portal..." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PORTAL_PLATFORMS.map((p) => {
            const spec = platformsInfo.find((x) => x.key === p.key);
            const linkedAccounts = accounts.filter((a) => a.platform === p.key);
            const connectedCount = linkedAccounts.filter((a) => a.status === "connected").length;
            const isOAuthReady = spec?.configured;

            return (
              <div key={p.key} className="card flex flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold text-white shadow-sm"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <h3 className="text-base font-bold">{p.name}</h3>
                        <p className="text-[11px] text-slate-500">
                          {connectedCount > 0
                            ? `${connectedCount} active connected account(s)`
                            : linkedAccounts.length > 0
                            ? `${linkedAccounts.length} portal account(s) linked`
                            : "No account access granted yet"}
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      status={
                        connectedCount > 0
                          ? "connected"
                          : isOAuthReady
                          ? "ready_for_oauth"
                          : "not_configured"
                      }
                    />
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">{p.description}</p>

                  {linkedAccounts.length > 0 && (
                    <div className="space-y-1.5 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-950">
                      {linkedAccounts.map((acc) => (
                        <div key={acc.id} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 truncate">
                            {acc.is_primary && (
                              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                            )}
                            <span className="truncate font-medium">
                              {acc.account_name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!acc.is_primary && (
                              <button
                                type="button"
                                onClick={() => handleSetPrimary(acc)}
                                className="text-[10px] text-indigo-500 hover:underline"
                              >
                                Set Active
                              </button>
                            )}
                            <StatusBadge status={acc.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openPortalAndAccess(p, true)}
                      className="btn-primary px-2.5 py-2 text-xs"
                    >
                      {isDesktop ? <Monitor className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                      Open Login Portal
                    </button>
                    <button
                      type="button"
                      onClick={() => openPortalAndAccess(p, false)}
                      className="btn-secondary px-2.5 py-2 text-xs"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                      Grant Access
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openBusinessUrl(p.key, p.businessUrl)}
                      className="hover:text-indigo-400 inline-flex items-center gap-1"
                    >
                      Business / Studio <ExternalLink className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate("integrations")}
                      className="hover:text-indigo-400 inline-flex items-center gap-1"
                    >
                      <KeyRound className="h-3 w-3" /> API Setup
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Grant Account Access Modal (opens when Login Portal is launched) */}
      <Modal
        open={!!accessModalPlatform}
        title={
          accessModalPlatform
            ? `${accessModalPlatform.name} — Grant Account Access to Software`
            : "Grant Account Access"
        }
        onClose={() => setAccessModalPlatform(null)}
      >
        {accessModalPlatform && (
          <div className="space-y-4">
            {accessGrantedAccount ? (
              <div className="space-y-4">
                <AlertBanner
                  type="success"
                  message={`Access granted for "${accessGrantedAccount.account_name}" (${accessModalPlatform.name}) and set as the Active Primary Account for this workspace!`}
                />
                {accessGrantedAccount.status !== "connected" && (
                  <AlertBanner
                    type="warning"
                    message="Note: This account is linked as your active workspace account, but live automated API publishing requires an official OAuth 2.0 login or API Access Token."
                  />
                )}
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 space-y-2 text-xs">
                  <p className="font-semibold text-sm">Now use this account across the software:</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAccessModalPlatform(null);
                        onNavigate("scheduler");
                      }}
                      className="btn-primary py-2 text-xs"
                    >
                      <CalendarClock className="h-3.5 w-3.5" /> Post Scheduler <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccessModalPlatform(null);
                        onNavigate("ai-generator");
                      }}
                      className="btn-secondary py-2 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> AI Content
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccessModalPlatform(null);
                        onNavigate("inbox");
                      }}
                      className="btn-secondary py-2 text-xs"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-500" /> AI Inbox
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <AlertBanner
                  type="info"
                  message={`Step 1: Sign in inside the ${accessModalPlatform.name} Login Portal window. Step 2: Grant software access below so all automation modules (Publishing, AI Inbox, Comments, Analytics) use this account.`}
                />

                {/* Option A: Official OAuth 2.0 Full Access */}
                {accessModalPlatform.authType === "oauth2" && (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">
                        Option 1 (Recommended): Official OAuth 2.0 Account Access
                      </p>
                      <StatusBadge status={modalSpec?.configured ? "configured" : "not_configured"} />
                    </div>
                    <p className="text-xs text-slate-500">
                      Authorizes official {accessModalPlatform.name} permissions (publishing, engagement, inbox, analytics) and activates this account automatically.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={oauthBusy === accessModalPlatform.key}
                        onClick={() => handleOAuthConnect(accessModalPlatform.key)}
                        className="btn-primary text-xs py-2"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        {oauthBusy === accessModalPlatform.key
                          ? `Waiting for ${accessModalPlatform.name} Authorization...`
                          : `Authorize & Grant ${accessModalPlatform.name} Access (OAuth)`}
                      </button>
                      {!modalSpec?.configured && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccessModalPlatform(null);
                            onNavigate("integrations");
                          }}
                          className="btn-secondary text-xs py-2"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Setup OAuth App Keys
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Option B: Link Portal Account & Official API Token */}
                <form onSubmit={handleGrantPortalAccess} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <p className="text-xs font-semibold">
                    {accessModalPlatform.authType === "oauth2"
                      ? "Option 2: Link Logged-In Portal Account & Grant Module Permissions"
                      : `Verify & Grant ${accessModalPlatform.name} Official API Access`}
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium">Account / Page Name *</label>
                      <input
                        className="input-field"
                        required
                        placeholder={`e.g. My ${accessModalPlatform.name} Business`}
                        value={accessForm.account_name}
                        onChange={(e) => setAccessForm({ ...accessForm, account_name: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium">Username / Handle</label>
                      <input
                        className="input-field"
                        placeholder="@username"
                        value={accessForm.account_handle}
                        onChange={(e) => setAccessForm({ ...accessForm, account_handle: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium">
                        {accessModalPlatform.key === "telegram"
                          ? "Channel / Chat ID (@channel)"
                          : "Platform Page / Account / Channel ID"}
                      </label>
                      <input
                        className="input-field"
                        placeholder="Optional or required for live API"
                        value={accessForm.platform_account_id}
                        onChange={(e) => setAccessForm({ ...accessForm, platform_account_id: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium">
                        {accessModalPlatform.key === "telegram"
                          ? "Official Bot Token *"
                          : "Official API Access Token (Encrypted)"}
                      </label>
                      <input
                        type="password"
                        className="input-field"
                        required={accessModalPlatform.key === "telegram" || accessModalPlatform.key === "whatsapp"}
                        placeholder="Paste official token for live automation"
                        value={accessForm.access_token}
                        onChange={(e) => setAccessForm({ ...accessForm, access_token: e.target.value })}
                      />
                    </div>
                  </div>

                  {accessModalPlatform.key === "whatsapp" && (
                    <div>
                      <label className="mb-1 block text-xs font-medium">WhatsApp Phone Number ID *</label>
                      <input
                        required
                        className="input-field"
                        placeholder="e.g. 105928374651234"
                        value={accessForm.phone_number_id}
                        onChange={(e) => setAccessForm({ ...accessForm, phone_number_id: e.target.value })}
                      />
                    </div>
                  )}

                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                    <p className="mb-2 text-[11px] font-semibold uppercase text-slate-500">
                      Software Module Permissions to Grant
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={accessForm.auto_publish}
                          onChange={(e) => setAccessForm({ ...accessForm, auto_publish: e.target.checked })}
                        />
                        Auto Posting & Scheduling
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={accessForm.ai_auto_reply}
                          onChange={(e) => setAccessForm({ ...accessForm, ai_auto_reply: e.target.checked })}
                        />
                        AI Inbox & Messaging
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={accessForm.comment_monitoring}
                          onChange={(e) => setAccessForm({ ...accessForm, comment_monitoring: e.target.checked })}
                        />
                        Comment Automation
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={accessForm.analytics_sync}
                          onChange={(e) => setAccessForm({ ...accessForm, analytics_sync: e.target.checked })}
                        />
                        Analytics & Campaigns
                      </label>
                    </div>
                    <label className="mt-2.5 flex items-center gap-2 border-t border-slate-200 pt-2 text-xs font-medium text-indigo-500 dark:border-slate-800">
                      <input
                        type="checkbox"
                        checked={accessForm.set_as_primary}
                        onChange={(e) => setAccessForm({ ...accessForm, set_as_primary: e.target.checked })}
                      />
                      Set as Active Primary Account for all software modules
                    </label>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      className="btn-secondary text-xs"
                      onClick={() => openPortalAndAccess(accessModalPlatform, true)}
                    >
                      Re-open Login Window
                    </button>
                    <button type="submit" disabled={granting} className="btn-primary text-xs">
                      <ShieldCheck className="h-4 w-4" />
                      {granting ? "Granting Access..." : "Grant Account Access & Activate"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
