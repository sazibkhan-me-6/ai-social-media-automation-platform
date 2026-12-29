"use client";

import React, { useEffect, useState } from "react";
import { Check, ImageIcon, Plus, Sparkles, Trash2, Video, X } from "lucide-react";
import { apiRequest, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, StatusBadge } from "@/components/ui";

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
      <div>
        <h1 className="text-2xl font-bold">AI Content Generator</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Generate platform-optimized posts, captions, hashtags, promotional graphics, and short-form video scripts using the AI Brain.
        </p>
      </div>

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
          {error && <AlertBanner type="error" message={error} />}
          {!error && !result && (
            <p className="py-12 text-center text-sm text-slate-500">
              Submit a prompt on the left to generate live AI content. Configure your OpenAI (or compatible) API key in <strong>AI Brain Settings</strong>.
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
