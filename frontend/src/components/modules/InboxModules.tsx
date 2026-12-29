"use client";

import React, { useEffect, useState } from "react";
import { Bot, Check, Plus, Send, ShieldAlert, UserCheck } from "lucide-react";
import { apiRequest, PLATFORMS, platformLabel } from "@/lib/api";
import { AlertBanner, EmptyState, LoadingSpinner, Modal, StatusBadge } from "@/components/ui";

export function AIInboxModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState("");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [newConv, setNewConv] = useState({ platform: "whatsapp", customer_name: "", customer_handle: "", external_thread_id: "", initial_message: "" });

  const activeClientId = clientId || clients[0]?.id || 1;

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (clientId) qs.set("client_id", String(clientId));
    if (search) qs.set("search", search);
    apiRequest(`/inbox/conversations?${qs.toString()}`)
      .then((list) => {
        setConversations(list);
        if (selected) {
          const updated = list.find((c: any) => c.id === selected.id);
          if (updated) setSelected(updated);
        } else if (list[0]) {
          setSelected(list[0]);
        }
      })
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest("/inbox/conversations", {
        method: "POST",
        body: JSON.stringify({ ...newConv, client_id: activeClientId }),
      });
      setModalOpen(false);
      setNewConv({ platform: "whatsapp", customer_name: "", customer_handle: "", external_thread_id: "", initial_message: "" });
      setSelected(created);
      notify("Conversation logged in inbox.", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleManualReply = async () => {
    if (!selected || !replyText.trim()) return;
    try {
      const res = await apiRequest(`/inbox/conversations/${selected.id}/reply`, {
        method: "POST",
        body: JSON.stringify({ body: replyText, dispatch_to_platform: true }),
      });
      setReplyText("");
      setSelected(res.conversation);
      if (res.dispatched) notify("Reply sent via platform API!", "success");
      else notify(`Saved locally — API dispatch failed: ${res.delivery_error}`, "error");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const handleAIDraft = async () => {
    if (!selected) return;
    try {
      const res = await apiRequest(`/inbox/conversations/${selected.id}/ai-draft`, { method: "POST" });
      setSelected(res.conversation);
      notify("AI draft reply generated for approval.", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const approveMsg = async (msgId: number) => {
    try {
      const res = await apiRequest(`/inbox/messages/${msgId}/approve`, { method: "POST" });
      setSelected(res.conversation);
      if (res.dispatched) notify("AI reply approved & sent!", "success");
      else notify(`Approval logged — delivery error: ${res.delivery_error}`, "error");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  const toggleFlag = async (field: "human_takeover" | "is_spam") => {
    if (!selected) return;
    const updated = await apiRequest(`/inbox/conversations/${selected.id}`, {
      method: "PATCH",
      body: JSON.stringify({ [field]: !selected[field] }),
    });
    setSelected(updated);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">AI Inbox & Messages</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Unified customer inbox with context-aware AI drafts, approval queue, human takeover, and spam filtering.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input className="input-field w-56" placeholder="Search customer..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn-primary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Log Conversation
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : conversations.length === 0 ? (
        <EmptyState title="Unified Inbox is empty" description="Incoming webhook messages from connected platforms or manually logged customer inquiries will appear here." />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="card divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
            {conversations.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelected(c)}
                className={`w-full p-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${selected?.id === c.id ? "bg-indigo-50/70 dark:bg-indigo-950/40" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{c.customer_name}</span>
                  <StatusBadge status={c.is_spam ? "spam" : c.status} />
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {platformLabel(c.platform)} {c.detected_intent ? `· ${c.detected_intent}` : ""}
                </p>
                {c.messages?.length > 0 && (
                  <p className="mt-1 line-clamp-1 text-xs text-slate-400">{c.messages[c.messages.length - 1].body}</p>
                )}
              </button>
            ))}
          </div>

          <div className="card flex flex-col justify-between p-4 lg:col-span-2">
            {selected ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="font-bold">{selected.customer_name}</h3>
                    <p className="text-xs text-slate-500">{platformLabel(selected.platform)} · Thread: {selected.external_thread_id || "Local"}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-secondary px-2.5 py-1 text-xs" onClick={handleAIDraft}>
                      <Bot className="h-3.5 w-3.5 text-indigo-500" /> AI Draft Reply
                    </button>
                    <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => toggleFlag("human_takeover")}>
                      <UserCheck className="h-3.5 w-3.5" /> {selected.human_takeover ? "Human Active" : "Take Over"}
                    </button>
                    <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => toggleFlag("is_spam")}>
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-500" /> {selected.is_spam ? "Unmark Spam" : "Spam"}
                    </button>
                  </div>
                </div>

                <div className="my-4 max-h-96 space-y-3 overflow-y-auto pr-1">
                  {selected.messages.map((m: any) => (
                    <div
                      key={m.id}
                      className={`max-w-[85%] rounded-xl p-3 text-sm ${
                        m.sender_type === "customer"
                          ? "bg-slate-100 dark:bg-slate-800"
                          : "ml-auto bg-indigo-600/15 border border-indigo-500/30"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-slate-500">
                        <span className="font-semibold">{m.sender_name || m.sender_type}</span>
                        <StatusBadge status={m.status} />
                      </div>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                      {m.delivery_error && <p className="mt-1 text-xs text-rose-500">{m.delivery_error}</p>}
                      {m.status === "pending_approval" && (
                        <button className="btn-primary mt-2 px-2.5 py-1 text-xs" onClick={() => approveMsg(m.id)}>
                          <Check className="h-3.5 w-3.5" /> Approve & Send
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <input
                    className="input-field"
                    placeholder="Type a manual reply..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleManualReply()}
                  />
                  <button className="btn-primary" onClick={handleManualReply}>
                    <Send className="h-4 w-4" /> Send
                  </button>
                </div>
              </>
            ) : (
              <p className="py-12 text-center text-sm text-slate-500">Select a conversation.</p>
            )}
          </div>
        </div>
      )}

      <Modal open={modalOpen} title="Log Customer Conversation" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <select className="input-field" value={newConv.platform} onChange={(e) => setNewConv({ ...newConv, platform: e.target.value })}>
              {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <input className="input-field" required placeholder="Customer Name" value={newConv.customer_name} onChange={(e) => setNewConv({ ...newConv, customer_name: e.target.value })} />
          </div>
          <input className="input-field" placeholder="External Thread / Chat ID (optional)" value={newConv.external_thread_id} onChange={(e) => setNewConv({ ...newConv, external_thread_id: e.target.value })} />
          <textarea rows={3} required className="input-field" placeholder="Customer message..." value={newConv.initial_message} onChange={(e) => setNewConv({ ...newConv, initial_message: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Save</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function CommentManagerModule({
  clientId,
  clients,
  notify,
}: {
  clientId: number | null;
  clients: any[];
  notify: (msg: string, type?: "success" | "error") => void;
}) {
  const [comments, setComments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ platform: "instagram", author_name: "", body: "" });
  const activeClientId = clientId || clients[0]?.id || 1;

  const load = () => {
    setLoading(true);
    const qs = clientId ? `?client_id=${clientId}` : "";
    apiRequest(`/inbox/comments${qs}`)
      .then(setComments)
      .catch((e) => notify(e.message, "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [clientId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest("/inbox/comments", {
      method: "POST",
      body: JSON.stringify({ ...form, client_id: activeClientId }),
    });
    setShowAdd(false);
    setForm({ platform: "instagram", author_name: "", body: "" });
    notify("Comment recorded.", "success");
    load();
  };

  const suggest = async (id: number) => {
    try {
      await apiRequest(`/inbox/comments/${id}/ai-suggest`, { method: "POST" });
      notify("AI comment reply suggested!", "success");
      load();
    } catch (err: any) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Comment Manager</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Monitor post comments, detect purchase intent, generate AI replies, and escalate sensitive conversations.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setShowAdd(!showAdd)}>
          <Plus className="h-4 w-4" /> Log Comment
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="card space-y-3 p-4">
          <div className="grid grid-cols-2 gap-3">
            <select className="input-field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
              {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <input className="input-field" required placeholder="Author Name" value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} />
          </div>
          <textarea rows={2} required className="input-field" placeholder="Comment text..." value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Save</button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingSpinner />
      ) : comments.length === 0 ? (
        <EmptyState title="No comments yet" description="Synced comments from supported platforms will appear here." />
      ) : (
        <div className="space-y-3">
          {comments.map((c) => (
            <div key={c.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.author_name}</span>
                  <span className="text-xs text-indigo-500">{platformLabel(c.platform)}</span>
                  {c.has_purchase_intent && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                      Purchase Intent
                    </span>
                  )}
                </div>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-2 text-sm">{c.body}</p>
              {c.ai_suggested_reply && (
                <div className="mt-2 rounded-lg bg-indigo-50 p-2.5 text-xs dark:bg-indigo-950/40">
                  <span className="font-semibold text-indigo-600 dark:text-indigo-300">AI Suggested Reply: </span>
                  {c.ai_suggested_reply}
                </div>
              )}
              <div className="mt-3 flex gap-2">
                <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => suggest(c.id)}>
                  <Bot className="h-3.5 w-3.5" /> Generate AI Reply
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
