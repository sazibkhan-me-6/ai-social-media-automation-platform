"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  CalendarClock,
  Cpu,
  FileStack,
  Globe,
  History,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  MessagesSquare,
  Moon,
  Plug,
  Radar,
  Settings,
  Share2,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  UserSearch,
  Workflow,
  X,
} from "lucide-react";
import { apiRequest, clearToken, getToken, setToken } from "@/lib/api";
import { DashboardModule } from "@/components/modules/DashboardModule";
import { SocialAccountsModule } from "@/components/modules/SocialAccountsModule";
import { SocialLoginPortalModule } from "@/components/modules/SocialLoginPortalModule";
import { AIContentGeneratorModule, ContentLibraryModule } from "@/components/modules/ContentModules";
import { PostSchedulerModule, PublishingHistoryModule } from "@/components/modules/SchedulerModules";
import { AIInboxModule, CommentManagerModule } from "@/components/modules/InboxModules";
import { LeadGenerationModule, LeadManagerModule } from "@/components/modules/LeadModules";
import { CompetitorResearchModule, MarketingCampaignsModule, TrendResearchModule } from "@/components/modules/CampaignResearchModules";
import { AnalyticsReportsModule, ClientManagementModule } from "@/components/modules/AnalyticsClientModules";
import {
  AIBrainSettingsModule,
  APIIntegrationsModule,
  NotificationsModule,
  SystemSettingsModule,
  WorkflowsModule,
} from "@/components/modules/AutomationSettingsModules";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "accounts", label: "Social Account Manager", icon: Share2 },
  { id: "login-portal", label: "Social Login Portal", icon: Globe },
  { id: "ai-generator", label: "AI Content Generator", icon: Sparkles },
  { id: "content-library", label: "Content Library", icon: FileStack },
  { id: "scheduler", label: "Post Scheduler", icon: CalendarClock },
  { id: "history", label: "Publishing History", icon: History },
  { id: "inbox", label: "AI Inbox & Messages", icon: MessageSquare },
  { id: "comments", label: "Comment Manager", icon: MessagesSquare },
  { id: "lead-gen", label: "Lead Generation", icon: UserSearch },
  { id: "lead-manager", label: "Lead Manager", icon: Target },
  { id: "campaigns", label: "Marketing Campaigns", icon: Megaphone },
  { id: "competitors", label: "Competitor Research", icon: Radar },
  { id: "trends", label: "Trend & Hashtag Research", icon: TrendingUp },
  { id: "analytics", label: "Analytics & Reports", icon: BarChart3 },
  { id: "clients", label: "Client Management", icon: Briefcase },
  { id: "workflows", label: "Automation Workflows", icon: Workflow },
  { id: "ai-brain", label: "AI Brain Settings", icon: Cpu },
  { id: "integrations", label: "API Integrations", icon: Plug },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "settings", label: "System Settings", icon: Settings },
];

export function AppShell() {
  const [user, setUser] = useState<any>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [clients, setClients] = useState<any[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  // Login state
  const [email, setEmail] = useState("admin@socialauto.local");
  const [password, setPassword] = useState("Admin@123456");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const notify = (msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).electronAPI?.isDesktop) {
      setIsDesktop(true);
    }
    const handleUnauth = () => setUser(null);
    window.addEventListener("sma-unauthorized", handleUnauth);
    return () => window.removeEventListener("sma-unauthorized", handleUnauth);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const loadClients = () => {
    apiRequest("/clients").then(setClients).catch(() => {});
  };

  useEffect(() => {
    if (getToken()) {
      apiRequest("/auth/me")
        .then((u) => {
          setUser(u);
          loadClients();
        })
        .catch(() => clearToken())
        .finally(() => setAuthChecked(true));
    } else {
      setAuthChecked(true);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError("");
    try {
      const res = await apiRequest("/auth/login-json", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setToken(res.access_token);
      setUser(res.user);
      loadClients();
    } catch (err: any) {
      setLoginError(err.message || "Login failed");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearToken();
    setUser(null);
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-slate-400">Initializing platform...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
        <div className="card w-full max-w-md space-y-6 p-8">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Bot className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-bold">AI Social Media Automation</h1>
            <p className="mt-1 text-xs text-slate-400">
              {isDesktop ? "Desktop Edition" : "Web Admin Platform"} · Multi-Client Automation Suite
            </p>
          </div>
          {loginError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-300">
              {loginError}
            </div>
          )}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Admin Email</label>
              <input className="input-field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Password</label>
              <input className="input-field" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <button type="submit" disabled={loggingIn} className="btn-primary w-full">
              {loggingIn ? "Signing In..." : "Sign In to Admin Panel"}
            </button>
          </form>
          <p className="text-center text-[11px] text-slate-500">
            Default local admin: admin@socialauto.local / Admin@123456
          </p>
        </div>
      </div>
    );
  }

  const renderModule = () => {
    switch (activeTab) {
      case "dashboard":
        return <DashboardModule clientId={selectedClientId} onNavigate={setActiveTab} />;
      case "accounts":
        return <SocialAccountsModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "login-portal":
        return (
          <SocialLoginPortalModule
            clientId={selectedClientId}
            clients={clients}
            onNavigate={setActiveTab}
            notify={notify}
          />
        );
      case "ai-generator":
        return <AIContentGeneratorModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "content-library":
        return <ContentLibraryModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "scheduler":
        return <PostSchedulerModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "history":
        return <PublishingHistoryModule clientId={selectedClientId} />;
      case "inbox":
        return <AIInboxModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "comments":
        return <CommentManagerModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "lead-gen":
        return <LeadGenerationModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "lead-manager":
        return <LeadManagerModule clientId={selectedClientId} notify={notify} />;
      case "campaigns":
        return <MarketingCampaignsModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "competitors":
        return <CompetitorResearchModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "trends":
        return <TrendResearchModule clientId={selectedClientId} clients={clients} notify={notify} />;
      case "analytics":
        return <AnalyticsReportsModule clientId={selectedClientId} notify={notify} />;
      case "clients":
        return <ClientManagementModule onRefreshClients={loadClients} notify={notify} />;
      case "workflows":
        return <WorkflowsModule clientId={selectedClientId} notify={notify} />;
      case "ai-brain":
        return <AIBrainSettingsModule clientId={selectedClientId} notify={notify} />;
      case "integrations":
        return <APIIntegrationsModule notify={notify} />;
      case "notifications":
        return <NotificationsModule clientId={selectedClientId} notify={notify} />;
      case "settings":
        return <SystemSettingsModule notify={notify} />;
      default:
        return <DashboardModule clientId={selectedClientId} onNavigate={setActiveTab} />;
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold leading-tight">SocialAuto AI</p>
              <p className="text-[10px] text-slate-500">
                {isDesktop ? "Desktop App" : "Web Admin Panel"}
              </p>
            </div>
          </div>
          <button className="lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <div className="truncate">
              <p className="truncate text-xs font-semibold">{user.full_name}</p>
              <p className="truncate text-[10px] text-slate-500">{user.role}</p>
            </div>
            <button onClick={handleLogout} title="Sign out" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 lg:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden" onClick={() => setSidebarOpen(true)}>
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs font-medium text-slate-500 sm:inline">Workspace:</span>
              <select
                className="input-field w-52 py-1.5 text-xs"
                value={selectedClientId ?? ""}
                onChange={(e) => setSelectedClientId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">All Clients (Agency View)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab("login-portal")}
              className="btn-secondary hidden py-1.5 px-3 text-xs sm:inline-flex"
              title="Open Social Media Login Portal"
            >
              <Globe className="h-3.5 w-3.5 text-indigo-500" /> Social Login Portal
            </button>
            <button
              onClick={() => setActiveTab("notifications")}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Toggle Light / Dark Theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          {renderModule()}
        </main>
      </div>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-lg px-4 py-3 text-sm font-medium text-white shadow-lg ${
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-600"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
