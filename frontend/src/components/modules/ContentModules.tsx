"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  ImageIcon,
  LogIn,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  X,
  Zap,
} from "lucide-react";
import { apiRequest, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

const AI_PORTAL_PROVIDERS = [
  {
    key: "openrouter",
    name: "OpenRouter (1-Click OAuth Auto-Connect)",
    subtitle: "Instant login with Google/Email — unlocks GPT-4o, Claude & Gemini automatically",
    portalUrl: "https://openrouter.ai/keys",
    supportsOAuth: true,
    defaultModel: "openai/gpt-4o-mini",
  },
  {
    key: "openai",
    name: "OpenAI (ChatGPT / DALL-E)",
    subtitle: "Official OpenAI Platform for GPT-4o & DALL-E 3 image generation",
    portalUrl: "https://platform.openai.com/api-keys",
    supportsOAuth: false,
    defaultModel: "gpt-4o-mini",
  },
  {
    key: "gemini",
    name: "Google Gemini (AI Studio)",
    subtitle: "Google Gemini 2.0 Flash via OpenAI-compatible API",
    portalUrl: "https://aistudio.google.com/apikey",
    supportsOAuth: false,
    defaultModel: "gemini-2.0-flash",
  },
  {
    key: "anthropic",
    name: "Anthropic (Claude)",
    subtitle: "Claude 3.5 Sonnet for high-converting marketing copy",
    portalUrl: "https://console.anthropic.com/settings/keys",
    supportsOAuth: false,
    defaultModel: "claude-3-5-sonnet-latest",
  },
];

export function AIContentGeneratorModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [mode, setMode] = useState<"text" | "image" | "video">("text");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");

  // AI Login Portal & Connection state
  const [aiStatus, setAiStatus] = useState<any>(null);
  const [portalOpen, setPortalOpen] = useState(false);
  const [oauthWaiting, setOauthWaiting] = useState(false);
  const [selectedAiProvider, setSelectedAiProvider] = useState("openai");
  const [aiKeyInput, setAiKeyInput] = useState("");
  const [verifyingAi, setVerifyingAi] = useState(false);

  const activeClientId = clientId || clients[0]?.id || 1;
  const [form, setForm] = useState({
    platform: "instagram",
    content_type: "post",
    topic: "",
    category: "Promotional",
    language: "English",
    tone: "Professional & Engaging",
    target_audience: "Small Business Owners",
    image_style: "Modern SaaS promotional graphic",
    image_size: "1024x1024",
  });

  const loadAiStatus = () => {
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/ai-brain/config${qs}`)
      .then(setAiStatus)
      .catch(() => {});
  };

  useEffect(() => {
    loadAiStatus();
  }, [clientId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "sma-ai-oauth-complete") {
        setOauthWaiting(false);
        if (event.data.success) {
          notify(event.data.message || "AI automatically connected via Login Portal!", "success");
          setPortalOpen(false);
          setError("");
          loadAiStatus();
        } else {
          notify(event.data.message || "AI OAuth login failed.", "error");
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const handleOneClickAiOAuth = async () => {
    setOauthWaiting(true);
    try {
      const qs = new URLSearchParams({ provider: "openrouter" });
      if (clientId) qs.set("client_id", String(clientId));
      const data = await apiRequest(`/ai-brain/oauth/authorize?${qs.toString()}`);
      const width = 600;
      const height = 720;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(
        data.authorize_url,
        "ai_oauth_login",
        `width=${width},height=${height},left=${left},top=${top},noopener=no`
      );
      if (!popup) {
        setOauthWaiting(false);
        notify("Popup blocked by browser. Please allow popups for 1-click AI Login.", "error");
        return;
      }
      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setOauthWaiting(false);
        }
      }, 600);
    } catch (err: any) {
      setOauthWaiting(false);
      notify(err.message, "error");
    }
  };

  const openAiProviderPortal = async (providerKey: string, url: string) => {
    setSelectedAiProvider(providerKey);
    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.openPlatformPortal) {
      await electronAPI.openPlatformPortal(`ai_${providerKey}`, url, activeClientId);
      return;
    }
    const width = 1080;
    const height = 760;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    window.open(url, `ai_portal_${providerKey}`, `width=${width},height=${height},left=${left},top=${top}`);
  };

  const handleVerifyAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingAi(true);
    try {
      const provObj = AI_PORTAL_PROVIDERS.find((p) => p.key === selectedAiProvider);
      await apiRequest("/ai-brain/verify-connect", {
        method: "POST",
        body: JSON.stringify({
          client_id: clientId,
          provider: selectedAiProvider,
          api_key: aiKeyInput,
          text_model: provObj?.defaultModel,
        }),
      });
      setAiKeyInput("");
      setPortalOpen(false);
      setError("");
      notify(`${provObj?.name || selectedAiProvider} verified & auto-connected!`, "success");
      loadAiStatus();
    } catch (err: any) {
      notify(err.message, "error");
    } finally {
      setVerifyingAi(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      if (mode === "image") {
        const res = await apiRequest("/content/generate-image", {
          method: "POST",
          body: JSON.stringify({
            client_id: activeClientId,
            platform: form.platform,
            prompt: form.topic,
            style: form.image_style,
            size: form.image_size,
            save_to_library: true,
          }),
        });
        setResult(res);
        notify("AI image generated & saved to Content Library!", "success");
      } else {
        const res = await apiRequest("/content/generate", {
          method: "POST",
          body: JSON.stringify({
            client_id: activeClientId,
            platform: form.platform,
            content_type: mode === "video" ? "video_script" : form.content_type,
            topic: form.topic,
            category: form.category,
            language: form.language,
            tone: form.tone,
            target_audience: form.target_audience,
            save_to_library: true,
          }),
        });
        setResult(res);
        notify("AI content generated & saved to Content Library!", "success");
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">AI Content Generator</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Generate platform-optimized posts, captions, hashtags, promotional graphics, and short-form video scripts using the AI Brain.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={oauthWaiting}
            onClick={handleOneClickAiOAuth}
            className="btn-primary text-xs"
          >
            {oauthWaiting ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Connecting AI...
              </>
            ) : (
              <>
                <Zap className="h-3.5 w-3.5" /> 1-Click AI Login & Auto-Connect
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPortalOpen(true)}
            className="btn-secondary text-xs"
          >
            <LogIn className="h-3.5 w-3.5 text-indigo-500" /> AI Login Portal
          </button>
        </div>
      </div>

      {/* Live AI Connection Status Bar */}
      {aiStatus && (
        <div
          className={`card flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs ${
            aiStatus.configured
              ? "border-emerald-500/40 bg-emerald-500/5"
              : "border-amber-500/40 bg-amber-500/5"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {aiStatus.configured ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
            ) : (
              <Cpu className="h-4 w-4 text-amber-500 shrink-0" />
            )}
            <div>
              <span className="font-semibold">
                {aiStatus.configured
                  ? `AI Brain Connected (${aiStatus.provider} · ${aiStatus.text_model})`
                  : "AI Provider Not Connected Yet"}
              </span>
              <span className="ml-2 text-slate-500">
                {aiStatus.configured
                  ? "Ready for live AI writing, scripts, replies & research."
                  : "Click '1-Click AI Login & Auto-Connect' or open the AI Login Portal to connect automatically."}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={aiStatus.configured ? "connected" : "not_configured"} />
            <button
              type="button"
              onClick={() => setPortalOpen(true)}
              className="text-indigo-500 font-medium hover:underline"
            >
              {aiStatus.configured ? "Switch AI Provider" : "Connect Now →"}
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button className={mode === "text" ? "btn-primary" : "btn-secondary"} onClick={() => setMode("text")}>
          <Sparkles className="h-4 w-4" /> AI Writing
        </button>
        <button className={mode === "image" ? "btn-primary" : "btn-secondary"} onClick={() => setMode("image")}>
          <ImageIcon className="h-4 w-4" /> AI Image
        </button>
        <button className={mode === "video" ? "btn-primary" : "btn-secondary"} onClick={() => setMode("video")}>
          <Video className="h-4 w-4" /> AI Video Script
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleGenerate} className="card space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Target Platform</label>
              <select className="input-field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </div>
            {mode === "text" && (
              <div>
                <label className="mb-1 block text-xs font-medium">Content Type</label>
                <select className="input-field" value={form.content_type} onChange={(e) => setForm({ ...form, content_type: e.target.value })}>
                  <option value="post">Social Media Post</option>
                  <option value="caption">Caption & Hashtags</option>
                  <option value="promotional">Promotional Offer</option>
                  <option value="educational">Educational Thread/Post</option>
                  <option value="product_description">Product Description</option>
                  <option value="idea">Content Ideas List</option>
                </select>
              </div>
            )}
            {mode === "image" && (
              <div>
                <label className="mb-1 block text-xs font-medium">Visual Style</label>
                <input className="input-field" value={form.image_style} onChange={(e) => setForm({ ...form, image_style: e.target.value })} />
              </div>
            )}
          </div>

          {mode !== "image" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Language</label>
                <input className="input-field" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Writing Tone</label>
                <input className="input-field" value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Category</label>
                <input className="input-field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium">Target Audience</label>
            <input className="input-field" value={form.target_audience} onChange={(e) => setForm({ ...form, target_audience: e.target.value })} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">
              {mode === "image" ? "Image Description / Visual Prompt *" : "Topic, Product, or Campaign Brief *"}
            </label>
            <textarea
              rows={4}
              required
              className="input-field"
              placeholder="Describe what you want the AI to create..."
              value={form.topic}
              onChange={(e) => setForm({ ...form, topic: e.target.value })}
            />
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            <Sparkles className="h-4 w-4" /> {loading ? "Generating via AI Brain..." : "Generate & Save Draft"}
          </button>
        </form>

        <div className="card p-5">
          <h2 className="mb-3 text-base font-semibold">Generated Output</h2>
          {error && (
            <div className="space-y-3">
              <AlertBanner type="error" message={error} />
              <button type="button" onClick={() => setPortalOpen(true)} className="btn-primary text-xs">
                <LogIn className="h-3.5 w-3.5" /> Open AI Login Portal to Connect
              </button>
            </div>
          )}
          {!error && !result && (
            <p className="py-12 text-center text-sm text-slate-500">
              Submit a prompt on the left to generate live AI content. Use <strong>1-Click AI Login & Auto-Connect</strong> above to connect your AI account automatically.
            </p>
          )}
          {result?.generated && (
            <div className="space-y-3 text-sm">
              <p className="font-bold text-base">{result.generated.title}</p>
              <div className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 dark:bg-slate-950">{result.generated.body}</div>
              {result.generated.hashtags?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {result.generated.hashtags.map((h: string, i: number) => (
                    <span key={i} className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">{h}</span>
                  ))}
                </div>
              )}
              {result.generated.video_script && (
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-400">Video Script</p>
                  <div className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">{result.generated.video_script}</div>
                </div>
              )}
              <p className="text-xs text-slate-400">Provider: {result.generated.provider} · Model: {result.generated.model} · Tokens: {result.generated.total_tokens}</p>
            </div>
          )}
          {result?.image_url && (
            <div className="space-y-3">
              <img src={result.image_url} alt="AI Generated" className="w-full rounded-lg border border-slate-200 dark:border-slate-800" />
              <p className="text-xs text-slate-400">Model: {result.model}</p>
            </div>
          )}
        </div>
      </div>

      {/* AI Login Portal Modal */}
      <Modal open={portalOpen} title="AI Login Portal — Automatic AI Connect" onClose={() => setPortalOpen(false)}>
        <div className="space-y-4">
          {/* 1-Click OAuth Auto-Connect */}
          <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/5 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold">1-Click Automatic AI Login (Recommended)</p>
              <StatusBadge status="ready_for_oauth" />
            </div>
            <p className="text-xs text-slate-500">
              Sign in with Google, GitHub, or Email via OpenRouter OAuth PKCE — the software automatically receives an encrypted AI key and unlocks GPT-4o, Gemini, and Claude with zero copy-pasting!
            </p>
            <button
              type="button"
              disabled={oauthWaiting}
              onClick={handleOneClickAiOAuth}
              className="btn-primary w-full py-2.5 text-xs"
            >
              {oauthWaiting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" /> Waiting for AI Login in Popup...
                </>
              ) : (
                <>
                  <Zap className="h-4 w-4" /> Login & Auto-Connect AI (OpenRouter OAuth)
                </>
              )}
            </button>
          </div>

          {/* Direct Provider Login Portals */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase text-slate-500">
              Or Open Official AI Provider Login Portal
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {AI_PORTAL_PROVIDERS.filter((p) => !p.supportsOAuth).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => openAiProviderPortal(p.key, p.portalUrl)}
                  className={`rounded-xl border p-3 text-left text-xs transition hover:border-indigo-500 ${
                    selectedAiProvider === p.key
                      ? "border-indigo-500 bg-indigo-500/10"
                      : "border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <p className="font-semibold flex items-center justify-between">
                    {p.name.split(" ")[0]} <ExternalLink className="h-3 w-3 text-indigo-400" />
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 line-clamp-2">{p.subtitle}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Live Verify & Connect Box */}
          <form onSubmit={handleVerifyAiKey} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-xs font-semibold">
              Verify & Auto-Connect ({selectedAiProvider.toUpperCase()})
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                className="input-field"
                value={selectedAiProvider}
                onChange={(e) => setSelectedAiProvider(e.target.value)}
              >
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="openrouter">OpenRouter</option>
              </select>
              <input
                type="password"
                required
                className="input-field sm:col-span-2"
                placeholder="Paste your API key from the Login Portal (encrypted server-side)"
                value={aiKeyInput}
                onChange={(e) => setAiKeyInput(e.target.value)}
              />
            </div>
            <button type="submit" disabled={verifyingAi} className="btn-primary w-full text-xs">
              <ShieldCheck className="h-4 w-4" />
              {verifyingAi ? "Verifying Live..." : "Verify & Connect AI Automatically"}
            </button>
          </form>
        </div>
      </Modal>
    </div>
  );
}

export function ContentLibraryModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ title: "", platform: "facebook", body: "", hashtags: "" });

  const activeClientId = clientId || clients[0]?.id || 1;

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (clientId) qs.set("client_id", String(clientId));
    if (statusFilter !== "all") qs.set("status_filter", statusFilter);
    apiRequest(`/content?${qs.toString()}`)
      .then(setItems)
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/content", {
        method: "POST",
        body: JSON.stringify({
          client_id: activeClientId,
          title: form.title,
          platform: form.platform,
          body: form.body,
          hashtags: form.hashtags.split(/\s+/).filter(Boolean),
        }),
      });
      notify("Content draft saved.", "success");
      setShowCreate(false);
      setForm({ title: "", platform: "facebook", body: "", hashtags: "" });
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const act = async (id: number, action: "approve" | "reject" | "delete") => {
    try {
      if (action === "delete") {
        await apiRequest(`/content/${id}`, { method: "DELETE" });
      } else {
        await apiRequest(`/content/${id}/${action}`, { method: "POST" });
      }
      notify(`Content ${action}d.`, "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Content Library</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage drafts, approve or reject AI-generated content, and organize reusable assets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select className="input-field w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>
            <Plus className="h-4 w-4" /> New Draft
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="card space-y-3 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input className="input-field" required placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <select className="input-field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
              {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          <textarea rows={3} required className="input-field" placeholder="Post copy..." value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <input className="input-field" placeholder="Hashtags (space separated, e.g. #marketing #ai)" value={form.hashtags} onChange={(e) => setForm({ ...form, hashtags: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Save Draft</button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingSpinner />
      ) : items.length === 0 ? (
        <EmptyState title="Content Library is empty" description="Generate content with AI or create a manual draft to get started." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((item) => (
            <div key={item.id} className="card flex flex-col justify-between p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold uppercase text-indigo-500">
                      {platformLabel(item.platform)} · {item.content_type}
                    </span>
                    <h3 className="font-bold">{item.title}</h3>
                  </div>
                  <StatusBadge status={item.status} />
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{item.body}</p>
                {item.hashtags?.length > 0 && (
                  <p className="mt-2 text-xs text-indigo-500">{item.hashtags.join(" ")}</p>
                )}
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button className="btn-secondary text-xs py-1 px-2.5" onClick={() => act(item.id, "approve")}>
                  <Check className="h-3.5 w-3.5 text-emerald-500" /> Approve
                </button>
                <button className="btn-secondary text-xs py-1 px-2.5" onClick={() => act(item.id, "reject")}>
                  <X className="h-3.5 w-3.5 text-amber-500" /> Reject
                </button>
                <button className="btn-danger text-xs py-1 px-2.5 ml-auto" onClick={() => act(item.id, "delete")}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
