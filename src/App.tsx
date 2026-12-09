import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  GitBranch,
  Minus,
  PanelLeft,
  Search,
  Square,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import BrainGraph from "./components/BrainGraph";
import MarkdownView from "./components/MarkdownView";
import {
  computeSessionContext,
  formatCompactTokens,
} from "./utils/contextWindow";
import {
  BrainIndex,
  ConversationDetail,
  ConversationSummary,
  ProjectGroup,
  UserProfile,
} from "./types";

type DetailTab = "graph" | "timeline" | "raw";

const appWindow = getCurrentWindow();

export default function App() {
  const [brainDir, setBrainDir] = useState<string>("");
  const [projects, setProjects] = useState<ProjectGroup[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile>({
    name: "User",
    email: "",
    avatar_data_url: null,
  });
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isMaximized, setIsMaximized] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>("graph");
  const [expandedThinking, setExpandedThinking] = useState<Set<number>>(new Set());
  const [expandedTools, setExpandedTools] = useState<Set<string>>(new Set());
  const [expandedGeneric, setExpandedGeneric] = useState<Set<number>>(new Set());
  const [expandedContent, setExpandedContent] = useState<Set<number>>(new Set());

  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  useEffect(() => {
    invoke<BrainIndex>("get_brain_index").then((res) => {
      setBrainDir(res.brain_dir);
      setProjects(res.projects);
      setUserProfile(res.user_profile);
    });

    appWindow.isMaximized().then(setIsMaximized).catch(() => {});
    const unlisten = appWindow.onResized(() => {
      appWindow.isMaximized().then(setIsMaximized).catch(() => {});
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const summaryMap = useMemo(() => {
    const map = new Map<string, ConversationSummary>();
    for (const proj of projects) {
      for (const conv of proj.conversations) {
        map.set(conv.id, conv);
      }
    }
    return map;
  }, [projects]);

  const selectedSummary = selectedId ? summaryMap.get(selectedId) ?? null : null;

  const sessionTokens = useMemo(() => {
    if (!detail) return { inTokens: 0, outTokens: 0 };
    let inTokens = 0;
    let outTokens = 0;
    for (const step of detail.steps) {
      if (step.input_tokens) inTokens += step.input_tokens;
      if (step.output_tokens) outTokens += step.output_tokens;
    }
    return { inTokens, outTokens };
  }, [detail]);

  const sessionContext = useMemo(
    () => computeSessionContext(detail?.steps ?? []),
    [detail]
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects
      .map((proj) => ({
        ...proj,
        conversations: proj.conversations.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            proj.name.toLowerCase().includes(q) ||
            c.id.toLowerCase().includes(q)
        ),
      }))
      .filter((p) => p.conversations.length > 0);
  }, [projects, searchQuery]);

  async function selectConversation(id: string, pushHistory = true) {
    if (id === selectedId) return;
    const summary = summaryMap.get(id);
    if (!summary) return;

    setSelectedId(id);
    setDetail(null);
    setLoadingDetail(true);
    setActiveTab("graph");
    setExpandedThinking(new Set());
    setExpandedTools(new Set());
    setExpandedGeneric(new Set());
    setExpandedContent(new Set());

    if (pushHistory) {
      const nextHistory = history.slice(0, historyIdx + 1);
      nextHistory.push(id);
      setHistory(nextHistory);
      setHistoryIdx(nextHistory.length - 1);
    }

    const loaded = await invoke<ConversationDetail>("load_conversation_detail", {
      convPath: summary.path,
    });
    setDetail(loaded);
    setLoadingDetail(false);
  }

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx >= 0 && historyIdx + 1 < history.length;

  function goBack() {
    if (!canGoBack) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    selectConversation(history[nextIdx], false);
  }

  function goForward() {
    if (!canGoForward) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    selectConversation(history[nextIdx], false);
  }

  function toggleProject(name: string) {
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return (
    <div className="flex flex-col h-screen w-screen bg-[#161619] text-zinc-100 overflow-hidden">
      {/* Titlebar */}
      <header className="flex items-center justify-between h-10 w-full bg-[#161619] shrink-0">
        <div className="flex items-center gap-2 pl-2.5 h-full">
          <button
            type="button"
            className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-zinc-800 transition-colors cursor-default"
            title="Inagy"
          >
            <img
              src="/icon_nobg.png"
              alt="Inagy"
              className="w-[18px] h-[18px] object-contain"
            />
            <ChevronDown className="w-3 h-3 text-zinc-400" />
          </button>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
              title="Toggle Sidebar"
            >
              <PanelLeft className="w-[15px] h-[15px]" />
            </button>
            <button
              type="button"
              onClick={goBack}
              disabled={!canGoBack}
              className={`flex items-center justify-center w-7 h-7 rounded-md transition-colors ${
                canGoBack
                  ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  : "text-zinc-600 cursor-default"
              }`}
              title="Back"
            >
              <ArrowLeft className="w-[15px] h-[15px]" />
            </button>
            <button
              type="button"
              onClick={goForward}
              disabled={!canGoForward}
              className={`flex items-center justify-center w-7 h-7 rounded-md transition-colors ${
                canGoForward
                  ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  : "text-zinc-600 cursor-default"
              }`}
              title="Forward"
            >
              <ArrowRight className="w-[15px] h-[15px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  const next = !v;
                  if (next) setSidebarOpen(true);
                  else setSearchQuery("");
                  return next;
                });
              }}
              className={`flex items-center justify-center w-7 h-7 rounded-md transition-colors ${
                searchOpen
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              }`}
              title="Search Conversations"
            >
              <Search className="w-[15px] h-[15px]" />
            </button>
          </div>
        </div>

        {/* Draggable middle region */}
        <div data-tauri-drag-region className="flex-1 h-full" />

        {/* Window controls */}
        <div className="flex items-center h-full">
          <button
            type="button"
            onClick={() => appWindow.minimize()}
            className="flex items-center justify-center w-[42px] h-full text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            title="Minimize"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => appWindow.toggleMaximize()}
            className="flex items-center justify-center w-[42px] h-full text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            title={isMaximized ? "Restore" : "Maximize"}
          >
            {isMaximized ? (
              <Copy className="w-3 h-3" />
            ) : (
              <Square className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => appWindow.close()}
            className="flex items-center justify-center w-[44px] h-full text-zinc-400 hover:bg-red-600 hover:text-white transition-colors"
            title="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex flex-1 min-h-0 w-full pr-2.5 pb-2.5">
        {/* Left Sidebar or 10px gutter */}
        {sidebarOpen ? (
          <aside className="flex flex-col w-[260px] h-full bg-[#161619] px-2.5 py-1.5 gap-2 shrink-0">
            {searchOpen && (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#09090b] border border-white/[0.06]">
                <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setSearchOpen(false);
                      setSearchQuery("");
                    }
                  }}
                  placeholder="Filter conversations…"
                  className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
                />
              </div>
            )}

            <div className="px-2 text-xs font-medium text-zinc-500">Projects</div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 pr-0.5">
              {filteredProjects.map((proj) => {
                const isCollapsed =
                  !searchQuery.trim() && collapsedProjects.has(proj.name);
                return (
                  <div key={proj.name} className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => toggleProject(proj.name)}
                      className="flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-zinc-800/70 transition-colors text-left"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCollapsed ? (
                          <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        ) : (
                          <FolderOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-zinc-300 truncate">
                          {proj.name}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-500 shrink-0 ml-2">
                        {proj.conversations.length}
                      </span>
                    </button>

                    {!isCollapsed &&
                      proj.conversations.map((conv) => {
                        const isSelected = conv.id === selectedId;
                        return (
                          <button
                            key={conv.id}
                            type="button"
                            onClick={() => selectConversation(conv.id, true)}
                            className={`flex items-center justify-between gap-2 pl-6 pr-2 py-1.5 rounded-lg text-left transition-colors ${
                              isSelected
                                ? "bg-zinc-800 text-zinc-100"
                                : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                            }`}
                          >
                            <span className="text-xs truncate flex-1">
                              {conv.title}
                            </span>
                            {conv.short_time && (
                              <span className="text-[11px] text-zinc-500 shrink-0">
                                {conv.short_time}
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </aside>
        ) : (
          <div className="w-2.5 h-full bg-[#161619] shrink-0" />
        )}

        {/* Main Content Canvas */}
        <main className="flex-1 min-w-0 h-full flex flex-col bg-[#09090b] rounded-xl border border-white/[0.06] overflow-hidden">
          {!selectedSummary ? (
            <div className="flex-1 flex flex-col p-6 gap-4">
              <div className="flex flex-col gap-1.5 p-4 rounded-lg bg-zinc-900/50 border border-white/[0.06]">
                <span className="text-xs font-medium text-zinc-400">
                  Brain Directory
                </span>
                <span className="text-sm text-zinc-100 font-mono select-text">
                  {brainDir || "Scanning…"}
                </span>
              </div>
              <div className="flex-1 flex items-center justify-center rounded-lg border border-white/[0.06] text-sm text-zinc-500">
                Select a conversation from the sidebar to inspect thoughts, transcripts, and artifacts.
              </div>
            </div>
          ) : (
            <>
              {/* Unified Minimal Header */}
              <div className="flex items-center justify-between gap-4 px-6 py-3 border-b border-white/[0.06] shrink-0">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h1 className="text-sm font-semibold text-zinc-100 truncate">
                    {selectedSummary.title}
                  </h1>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-500 truncate">
                    <span>{selectedSummary.workspace_name}</span>
                    <span>·</span>
                    <span className="font-mono select-text">{selectedSummary.id}</span>
                    {detail && (
                      <>
                        <span>·</span>
                        <span>{detail.steps.length} steps</span>
                        {detail.artifacts.length > 0 && (
                          <>
                            <span>·</span>
                            <span>{detail.artifacts.length} artifacts</span>
                          </>
                        )}
                        {(sessionTokens.inTokens > 0 || sessionTokens.outTokens > 0) && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-2 font-mono">
                              <span className="inline-flex items-center gap-0.5 text-emerald-400">
                                <ArrowDown className="w-3 h-3" />
                                {sessionTokens.inTokens.toLocaleString()}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-rose-400">
                                <ArrowUp className="w-3 h-3" />
                                {sessionTokens.outTokens.toLocaleString()}
                              </span>
                            </span>
                          </>
                        )}
                        {sessionContext.usedTokens > 0 && (
                          <>
                            <span>·</span>
                            <span
                              className="inline-flex items-center gap-1.5 font-mono"
                              title={`Model: ${sessionContext.model ?? "unknown"}`}
                            >
                              <span className="text-zinc-400">
                                ctx {formatCompactTokens(sessionContext.usedTokens)} /{" "}
                                {formatCompactTokens(sessionContext.maxTokens)} (
                                {sessionContext.percent.toFixed(1)}%)
                              </span>
                              <span className="w-16 h-1.5 rounded-full bg-zinc-800 overflow-hidden inline-block">
                                <span
                                  className={`block h-full rounded-full ${
                                    sessionContext.percent > 85
                                      ? "bg-rose-400"
                                      : sessionContext.percent > 65
                                      ? "bg-amber-400"
                                      : "bg-zinc-300"
                                  }`}
                                  style={{
                                    width: `${Math.max(2, sessionContext.percent)}%`,
                                  }}
                                />
                              </span>
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {activeTab !== "graph" && (
                    <div className="flex items-center gap-1 bg-zinc-900 border border-white/[0.06] rounded-lg p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveTab("graph")}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-zinc-300 hover:bg-zinc-800 transition-colors"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>Graph</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("timeline")}
                        className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                          activeTab === "timeline"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        List
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("raw")}
                        className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                          activeTab === "raw"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        Raw
                      </button>
                    </div>
                  )}

                  <div
                    className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-900/80 border border-white/[0.06]"
                    title={userProfile.email || userProfile.name}
                  >
                    {userProfile.avatar_data_url && (
                      <img
                        src={userProfile.avatar_data_url}
                        alt={userProfile.name}
                        className="w-5 h-5 rounded-full object-cover"
                      />
                    )}
                    <div className="flex flex-col leading-none">
                      <span className="text-[11px] font-medium text-zinc-200">
                        {userProfile.name}
                      </span>
                      {userProfile.email && (
                        <span className="text-[10px] text-zinc-500">
                          {userProfile.email}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Detail Body */}
              {loadingDetail ? (
                <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
                  Loading conversation…
                </div>
              ) : activeTab === "graph" ? (
                <BrainGraph
                  steps={detail?.steps ?? []}
                  artifacts={detail?.artifacts ?? []}
                  rawLines={detail?.raw_lines ?? []}
                  userProfile={userProfile}
                  onSwitchToLinear={() => setActiveTab("timeline")}
                />
              ) : activeTab === "timeline" ? (
                <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 select-text">
                  {!detail || detail.steps.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-zinc-500">
                      No transcript steps found in this conversation.
                    </div>
                  ) : (
                    <div className="max-w-3xl mx-auto flex flex-col gap-4">
                      {detail.steps.map((step) => {
                        const isUser = step.step_type === "USER_INPUT";
                        const isPlanner = step.step_type === "PLANNER_RESPONSE";
                        const isToolResult = !isUser && !isPlanner;

                        const thinkingOpen = expandedThinking.has(step.step_index);
                        const genericOpen = expandedGeneric.has(step.step_index);
                        const isLong = step.content.length > 3500;
                        const contentOpen = expandedContent.has(step.step_index);
                        const shownContent =
                          isLong && !contentOpen
                            ? `${step.content.slice(0, 3500)}…`
                            : step.content;

                        if (isUser) {
                          return (
                            <div
                              key={step.step_index}
                              className="flex justify-end pt-2"
                            >
                              <div className="max-w-[85%] rounded-2xl bg-zinc-900/90 border border-white/[0.06] px-4 py-2.5 text-sm text-zinc-100 whitespace-pre-wrap leading-relaxed">
                                {step.content}
                              </div>
                            </div>
                          );
                        }

                        if (isToolResult) {
                          const firstLine =
                            step.content.split("\n").find((l) => l.trim()) ??
                            step.step_type;
                          return (
                            <div
                              key={step.step_index}
                              className="flex flex-col gap-1.5"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGeneric((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(step.step_index))
                                      next.delete(step.step_index);
                                    else next.add(step.step_index);
                                    return next;
                                  })
                                }
                                className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors self-start"
                              >
                                <Terminal className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate max-w-[420px]">
                                  {step.step_type}: {firstLine}
                                </span>
                                {genericOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </button>
                              {genericOpen && step.content && (
                                <pre className="ml-5 p-3 rounded-lg bg-zinc-900/60 border border-white/[0.06] text-xs font-mono text-zinc-400 whitespace-pre-wrap overflow-x-auto">
                                  {step.content}
                                </pre>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div
                            key={step.step_index}
                            className="flex flex-col gap-2.5"
                          >
                            {step.thinking && (
                              <div className="flex flex-col gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedThinking((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(step.step_index))
                                        next.delete(step.step_index);
                                      else next.add(step.step_index);
                                      return next;
                                    })
                                  }
                                  className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors self-start"
                                >
                                  <span>Thought</span>
                                  {thinkingOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                {thinkingOpen && (
                                  <div className="border-l-2 border-zinc-800 pl-3 text-xs text-zinc-400 whitespace-pre-wrap leading-relaxed">
                                    {step.thinking}
                                  </div>
                                )}
                              </div>
                            )}

                            {step.tool_calls.map((tc, tcIdx) => {
                              const key = `${step.step_index}:${tcIdx}`;
                              const isOpen = expandedTools.has(key);
                              return (
                                <div key={key} className="flex flex-col gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedTools((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(key)) next.delete(key);
                                        else next.add(key);
                                        return next;
                                      })
                                    }
                                    className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors self-start"
                                  >
                                    <Wrench className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                    <span className="font-mono">{tc.name}</span>
                                    {isOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
                                    )}
                                  </button>
                                  {isOpen && (
                                    <pre className="ml-5 p-3 rounded-lg bg-zinc-900/60 border border-white/[0.06] text-xs text-zinc-400 whitespace-pre-wrap font-mono overflow-x-auto">
                                      {tc.payload_pretty}
                                    </pre>
                                  )}
                                </div>
                              );
                            })}

                            {step.content && (
                              <div className="flex flex-col gap-1.5">
                                <MarkdownView content={shownContent} />
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedContent((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(step.step_index))
                                          next.delete(step.step_index);
                                        else next.add(step.step_index);
                                        return next;
                                      })
                                    }
                                    className="self-start text-xs text-zinc-400 hover:text-zinc-200 underline decoration-zinc-700"
                                  >
                                    {contentOpen ? "Show less" : "Show full content"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-1.5 select-text">
                  {!detail || detail.raw_lines.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
                      No raw log lines available.
                    </div>
                  ) : (
                    detail.raw_lines.map((line, i) => (
                      <div
                        key={i}
                        className="p-2.5 rounded-md bg-zinc-900/50 border border-white/[0.06] text-xs font-mono text-zinc-400 break-all"
                      >
                        <span className="text-zinc-600 mr-2">[{i + 1}]</span>
                        {line}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
