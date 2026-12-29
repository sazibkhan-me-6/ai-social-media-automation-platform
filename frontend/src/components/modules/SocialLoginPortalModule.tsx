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
  Zap,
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
    description: "One-click Facebook Pages & Meta Business auto-connect.",
    authType: "oauth2",
  },
  {
    key: "instagram",
    name: "Instagram",
    color: "#E4405F",
    loginUrl: "https://www.instagram.com/accounts/login/",
    businessUrl: "https://business.facebook.com/",
    description: "One-click Instagram Professional / Creator auto-connect.",
    authType: "oauth2",
  },
  {
    key: "tiktok",
    name: "TikTok",
    color: "#00F2EA",
    loginUrl: "https://www.tiktok.com/login",
    businessUrl: "https://www.tiktok.com/tiktokstudio",
    description: "One-click TikTok & TikTok Studio auto-connect.",
    authType: "oauth2",
  },
  {
    key: "youtube",
    name: "YouTube",
    color: "#FF0000",
    loginUrl: "https://accounts.google.com/ServiceLogin?service=youtube",
    businessUrl: "https://studio.youtube.com/",
    description: "One-click YouTube Channel & Studio auto-connect.",
    authType: "oauth2",
  },
  {
    key: "linkedin",
    name: "LinkedIn",
    color: "#0A66C2",
    loginUrl: "https://www.linkedin.com/login",
    businessUrl: "https://www.linkedin.com/campaignmanager/",
    description: "One-click LinkedIn Profile & Company Page auto-connect.",
    authType: "oauth2",
  },
  {
    key: "x",
    name: "X (Twitter)",
    color: "#1DA1F2",
    loginUrl: "https://x.com/i/flow/login",
    businessUrl: "https://ads.x.com/",
    description: "One-click X (Twitter) API v2 auto-connect.",
    authType: "oauth2",
  },
  {
    key: "pinterest",
    name: "Pinterest",
    color: "#BD081C",
    loginUrl: "https://www.pinterest.com/login/",
    businessUrl: "https://www.pinterest.com/business/hub/",
    description: "One-click Pinterest Business Hub & Boards auto-connect.",
    authType: "oauth2",
  },
  {
    key: "telegram",
    name: "Telegram",
    color: "#26A5E4",
    loginUrl: "https://web.telegram.org/",
    businessUrl: "https://t.me/BotFather",
    description: "Open Telegram Web & auto-connect Telegram Bot API.",
    authType: "bot_token",
  },
  {
    key: "whatsapp",
    name: "WhatsApp",
    color: "#25D366",
    loginUrl: "https://web.whatsapp.com/",
    businessUrl: "https://business.facebook.com/wa/manage/home/",
    description: "Open WhatsApp Web & auto-connect WhatsApp Cloud API.",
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
  const [busyPlatform, setBusyPlatform] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  // Ready banner & optional token/API setup modal
  const [justConnected, setJustConnected] = useState<any>(null);
  const [apiModalPlatform, setApiModalPlatform] = useState<any>(null);
  const [granting, setGranting] = useState(false);
  const [tokenForm, setTokenForm] = useState({
    account_name: "",
    account_handle: "",
    platform_account_id: "",
    access_token: "",
    phone_number_id: "",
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

  // Listen for OAuth completion (auto-grants full access with zero forms!)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "sma-oauth-complete") {
        setBusyPlatform(null);
        if (event.data.success) {
          notify(
            event.data.message || "Automatic full account access granted! Ready across all software modules.",
            "success"
          );
          if (event.data.account) {
            setJustConnected(event.data.account);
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

  // Desktop Electron: auto-detect when login finishes inside native Portal Window
  useEffect(() => {
    const electronAPI = (window as any).electronAPI;
    if (!electronAPI?.onPortalLoginDetected) return;
    const unsubscribe = electronAPI.onPortalLoginDetected(async (info: any) => {
      try {
        const res = await apiRequest("/social-accounts/portal-auto-link", {
          method: "POST",
          body: JSON.stringify({
            client_id: Number(info.workspaceId) || targetClientId,
            platform: info.platform,
          }),
        });
        if (res?.account) {
          setJustConnected(res.account);
          notify(
            `Detected ${String(info.platform).toUpperCase()} login — account activated automatically for this workspace!`,
            "success"
          );
          load();
        }
      } catch {
        // ignore background detection errors
      }
    });
    return unsubscribe;
  }, [targetClientId]);

  const launchOAuthPopup = async (platformKey: string) => {
    setBusyPlatform(platformKey);
    try {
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
        setBusyPlatform(null);
        notify("Popup blocked by browser. Please allow popups for automatic OAuth login.", "error");
        return;
      }
      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setBusyPlatform(null);
        }
      }, 600);
    } catch (err: any) {
      setBusyPlatform(null);
      notify(err.message, "error");
    }
  };

  /**
   * 1-Click Automatic Login & Access:
   * - If OAuth 2.0 App is configured -> launches official OAuth Login & Auto-Grant immediately (zero forms!).
   * - Otherwise -> opens Login Portal window AND automatically links & activates the workspace account.
   */
  const handleOneClickPortalLogin = async (portalItem: (typeof PORTAL_PLATFORMS)[number]) => {
    const spec = platformsInfo.find((p) => p.key === portalItem.key);

    // Best path: Official OAuth 2.0 configured -> 100% automatic login + full API access
    if (portalItem.authType === "oauth2" && spec?.configured) {
      await launchOAuthPopup(portalItem.key);
      return;
    }

    // Open the official Login Portal window (Desktop isolated window or Web popup)
    setBusyPlatform(portalItem.key);
    try {
      const electronAPI = (window as any).electronAPI;
      if (electronAPI?.openPlatformPortal) {
        await electronAPI.openPlatformPortal(portalItem.key, portalItem.loginUrl, targetClientId);
      } else {
        const width = 1120;
        const height = 780;
        const left = window.screenX + (window.outerWidth - width) / 2;
        const top = window.screenY + (window.outerHeight - height) / 2;
        window.open(
          portalItem.loginUrl,
          `portal_${targetClientId}_${portalItem.key}`,
          `width=${width},height=${height},left=${left},top=${top}`
        );
      }

      // Immediately auto-link & activate this platform account in the current workspace
      const res = await apiRequest("/social-accounts/portal-auto-link", {
        method: "POST",
        body: JSON.stringify({
          client_id: targetClientId,
          platform: portalItem.key,
        }),
      });
      if (res?.account) {
        setJustConnected(res.account);
      }
      if (res?.already_connected) {
        notify(`${portalItem.name} portal opened — connected account is active across all modules!`, "success");
      } else {
        notify(
          `${portalItem.name} portal opened & auto-activated in workspace! Add official OAuth App Keys in API Integrations for 1-click full API auto-sync.`,
          "success"
        );
      }
      load();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setBusyPlatform(null);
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

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiModalPlatform) return;
    setGranting(true);
    try {
      const created = await apiRequest("/social-accounts/portal-access", {
        method: "POST",
        body: JSON.stringify({
          client_id: targetClientId,
          platform: apiModalPlatform.key,
          account_name: tokenForm.account_name || `${apiModalPlatform.name} Account`,
          account_handle: tokenForm.account_handle || undefined,
          platform_account_id: tokenForm.platform_account_id || undefined,
          access_token: tokenForm.access_token,
          phone_number_id: tokenForm.phone_number_id || undefined,
          auto_publish: true,
          ai_auto_reply: true,
          comment_monitoring: true,
          analytics_sync: true,
          set_as_primary: true,
        }),
      });
      setJustConnected(created);
      setApiModalPlatform(null);
      setTokenForm({ account_name: "", account_handle: "", platform_account_id: "", access_token: "", phone_number_id: "" });
      notify(`${created.account_name} verified & activated for all software modules!`, "success");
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
      notify(`${acc.account_name} set as Active Primary Account.`, "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Social Media Login Portal</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            One-click automatic login & full account activation — sign in once and immediately run Publishing, AI Inbox, Comments, Campaigns & Analytics.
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

      {/* Instant Success & Quick Action Bar when an account is auto-connected */}
      {justConnected && (
        <div className="card border-emerald-500/40 bg-emerald-500/5 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <span>
                Active Account Ready: {justConnected.account_name} ({justConnected.platform_name})
              </span>
            </div>
            <StatusBadge status={justConnected.status} />
          </div>
          {justConnected.status !== "connected" && (
            <p className="text-xs text-amber-600 dark:text-amber-300">
              Portal session is auto-activated for your workspace. To enable 100% automatic live API publishing & inbox sync without manual steps, configure official OAuth App Keys once in{" "}
              <button onClick={() => onNavigate("integrations")} className="underline font-semibold">
                API Integrations
              </button>
              .
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => onNavigate("scheduler")} className="btn-primary py-1.5 px-3 text-xs">
              <CalendarClock className="h-3.5 w-3.5" /> Start Auto Posting <ArrowRight className="h-3 w-3" />
            </button>
            <button onClick={() => onNavigate("ai-generator")} className="btn-secondary py-1.5 px-3 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" /> AI Content Generator
            </button>
            <button onClick={() => onNavigate("inbox")} className="btn-secondary py-1.5 px-3 text-xs">
              <MessageSquare className="h-3.5 w-3.5 text-emerald-500" /> AI Inbox & Auto Reply
            </button>
          </div>
        </div>
      )}

      <AlertBanner
        type="info"
        message={
          isDesktop
            ? "Auto-Access Mode (Desktop): Clicking 'Login & Auto-Connect' launches official OAuth auto-authorization (when configured) or opens an isolated Desktop Login Portal and automatically links & activates the account for this workspace."
            : "Auto-Access Mode: When OAuth App Keys are configured in API Integrations, clicking 'Login & Auto-Connect' logs the customer in via official OAuth 2.0 and automatically grants full access to Publishing, Inbox, Comments & Analytics with zero manual forms."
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
                            ? `${connectedCount} full-access API account(s)`
                            : linkedAccounts.length > 0
                            ? `${linkedAccounts.length} portal account(s) active`
                            : isOAuthReady
                            ? "1-Click OAuth Auto-Access Ready"
                            : "Portal Auto-Link Ready"}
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
                            <span className="truncate font-medium">{acc.account_name}</span>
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
                  <button
                    type="button"
                    disabled={busyPlatform === p.key}
                    onClick={() => handleOneClickPortalLogin(p)}
                    className="btn-primary w-full py-2 text-xs"
                  >
                    {busyPlatform === p.key ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Connecting {p.name}...
                      </>
                    ) : isOAuthReady && p.authType === "oauth2" ? (
                      <>
                        <Zap className="h-3.5 w-3.5" /> Login & Auto-Connect {p.name}
                      </>
                    ) : (
                      <>
                        {isDesktop ? <Monitor className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                        Open Login Portal & Auto-Activate
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openBusinessUrl(p.key, p.businessUrl)}
                      className="hover:text-indigo-400 inline-flex items-center gap-1"
                    >
                      Business / Studio <ExternalLink className="h-3 w-3" />
                    </button>
                    {p.authType !== "oauth2" ? (
                      <button
                        type="button"
                        onClick={() => setApiModalPlatform(p)}
                        className="hover:text-emerald-400 inline-flex items-center gap-1 font-medium text-emerald-500"
                      >
                        <ShieldCheck className="h-3 w-3" /> Connect API Token
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate("integrations")}
                        className="hover:text-indigo-400 inline-flex items-center gap-1"
                      >
                        <KeyRound className="h-3 w-3" /> OAuth Setup
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Telegram / WhatsApp Official API Token Verification Modal */}
      <Modal
        open={!!apiModalPlatform}
        title={apiModalPlatform ? `Connect ${apiModalPlatform.name} Official API` : "Connect Official API"}
        onClose={() => setApiModalPlatform(null)}
      >
        {apiModalPlatform && (
          <form onSubmit={handleSaveToken} className="space-y-3">
            <AlertBanner
              type="info"
              message={`Enter your official ${apiModalPlatform.name} credentials once — the software will verify them live and activate full automation automatically.`}
            />
            <input
              className="input-field"
              placeholder="Account / Bot Display Name (Optional)"
              value={tokenForm.account_name}
              onChange={(e) => setTokenForm({ ...tokenForm, account_name: e.target.value })}
            />
            <input
              type="password"
              required
              className="input-field"
              placeholder={apiModalPlatform.key === "telegram" ? "Telegram Bot Token *" : "WhatsApp Permanent Access Token *"}
              value={tokenForm.access_token}
              onChange={(e) => setTokenForm({ ...tokenForm, access_token: e.target.value })}
            />
            {apiModalPlatform.key === "whatsapp" && (
              <input
                required
                className="input-field"
                placeholder="WhatsApp Phone Number ID *"
                value={tokenForm.phone_number_id}
                onChange={(e) => setTokenForm({ ...tokenForm, phone_number_id: e.target.value })}
              />
            )}
            <input
              className="input-field"
              placeholder={apiModalPlatform.key === "telegram" ? "Target Channel / Chat ID (e.g. @mychannel)" : "Default Recipient / Business ID"}
              value={tokenForm.platform_account_id}
              onChange={(e) => setTokenForm({ ...tokenForm, platform_account_id: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setApiModalPlatform(null)}>Cancel</button>
              <button type="submit" disabled={granting} className="btn-primary">
                <ShieldCheck className="h-4 w-4" /> {granting ? "Verifying..." : "Verify & Activate Full Access"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
