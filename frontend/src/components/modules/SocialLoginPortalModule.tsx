"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  KeyRound,
  LogIn,
  Monitor,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { AlertBanner, LoadingSpinner, StatusBadge } from "@/components/ui";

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
          notify(event.data.message || "Platform connected via OAuth!", "success");
          load();
        } else {
          notify(event.data.message || "OAuth login failed.", "error");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const openWebPortal = async (platformKey: string, url: string) => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.openPlatformPortal) {
      try {
        await electronAPI.openPlatformPortal(platformKey, url, targetClientId);
        notify(`Opened isolated ${platformKey.toUpperCase()} desktop portal for Workspace #${targetClientId}.`, "success");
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
      url,
      `portal_${targetClientId}_${platformKey}`,
      `width=${width},height=${height},left=${left},top=${top}`
    );
    if (!popup) {
      notify("Popup blocked by browser. Please allow popups to open the Social Login Portal.", "error");
    }
  };

  const handleOAuthConnect = async (platformKey: string) => {
    const spec = platformsInfo.find((p) => p.key === platformKey);
    if (spec && spec.auth_type !== "oauth2") {
      onNavigate("accounts");
      notify(`Use 'Telegram / WhatsApp API Login' in Social Account Manager to verify and connect ${spec.name}.`, "success");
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
      if (err.message?.toLowerCase().includes("not configured")) {
        onNavigate("integrations");
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Social Media Login Portal</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Centralized login hub for all 9 social media platforms — launch official login portals or connect via OAuth 2.0 for automation.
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
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
          </button>
        </div>
      </div>

      <AlertBanner
        type="info"
        message={
          isDesktop
            ? "Desktop Mode Active: Clicking 'Open Login Portal' launches a persistent, workspace-isolated native window inside the software so each client stays logged in separately."
            : "Web Mode: Clicking 'Open Login Portal' opens the official platform login in a dedicated window, while 'OAuth API Connect' authorizes automated publishing, inbox, and analytics."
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
                          {connectedCount > 0 ? `${connectedCount} connected account(s)` : "No API account connected"}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={connectedCount > 0 ? "connected" : isOAuthReady ? "ready_for_oauth" : "not_configured"} />
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">{p.description}</p>

                  {linkedAccounts.length > 0 && (
                    <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-950">
                      {linkedAccounts.map((acc) => (
                        <div key={acc.id} className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">
                            {acc.account_name} {acc.account_handle ? `(${acc.account_handle})` : ""}
                          </span>
                          <StatusBadge status={acc.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openWebPortal(p.key, p.loginUrl)}
                      className="btn-primary px-2.5 py-2 text-xs"
                    >
                      {isDesktop ? <Monitor className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                      Open Login Portal
                    </button>
                    <button
                      type="button"
                      disabled={oauthBusy === p.key}
                      onClick={() => handleOAuthConnect(p.key)}
                      className="btn-secondary px-2.5 py-2 text-xs"
                    >
                      {p.authType === "oauth2" ? (
                        <>
                          <LogIn className="h-3.5 w-3.5 text-indigo-500" />
                          {oauthBusy === p.key ? "Logging in..." : "OAuth Connect"}
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> API Verify
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openWebPortal(`${p.key}_studio`, p.businessUrl)}
                      className="hover:text-indigo-400 inline-flex items-center gap-1"
                    >
                      Business / Studio Portal <ExternalLink className="h-3 w-3" />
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

      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          <span>All OAuth tokens & API credentials are encrypted server-side with Fernet AES-128 and isolated per client workspace.</span>
        </div>
        <button className="text-indigo-500 font-medium hover:underline" onClick={() => onNavigate("accounts")}>
          Manage Connected Accounts →
        </button>
      </div>
    </div>
  );
}
