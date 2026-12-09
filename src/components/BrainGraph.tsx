import { useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Edge,
  Handle,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowDown,
  ArrowUp,
  Brain,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  ListTree,
  MessageSquare,
  Scan,
  Terminal,
  User,
  Wrench,
  X,
} from "lucide-react";
import { ArtifactFile, TimelineStep, UserProfile } from "../types";
import {
  formatCompactTokens,
  resolveMaxContextTokens,
  stepContextTokens,
} from "../utils/contextWindow";
import MarkdownView from "./MarkdownView";

type BrainNodeKind =
  | "user"
  | "thought"
  | "tool"
  | "tool_result"
  | "response"
  | "file"
  | "artifact";

interface BrainNodeData extends Record<string, unknown> {
  kind: BrainNodeKind;
  turnNumber: number;
  title: string;
  preview: string;
  fullContent: string;
  rawJson?: string;
  meta?: string;
  inTokens?: number;
  outTokens?: number;
  avatarUrl?: string | null;
  isJson?: boolean;
}

interface ParsedToolCall {
  name: string;
  subtitle: string;
  payload: string;
  touchedPath: string | null;
  resultContent: string | null;
  resultRaw: string | null;
}

interface TurnBucket {
  turnNumber: number;
  userPrompt: string;
  userTime: string;
  userRaw: string;
  thoughts: string[];
  tools: ParsedToolCall[];
  responses: string[];
  responseRaw: string[];
  model: string | null;
  totalInTokens: number;
  totalOutTokens: number;
  endContextTokens: number;
  maxContextTokens: number;
  contextPercent: number;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

function extractTouchedPath(prettyJson: string): string | null {
  try {
    const obj = JSON.parse(prettyJson);
    const args = obj?.arguments ?? obj?.args ?? obj;
    for (const key of [
      "Path",
      "path",
      "TargetFile",
      "target_file",
      "file_path",
      "AbsolutePath",
    ]) {
      if (typeof args?.[key] === "string" && args[key].trim()) {
        return args[key].trim();
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function extractToolSubtitle(prettyJson: string): string {
  try {
    const obj = JSON.parse(prettyJson);
    const args = obj?.arguments ?? obj?.args ?? obj;
    for (const key of [
      "Path",
      "path",
      "CommandLine",
      "query",
      "Title",
      "title",
      "toolSummary",
    ]) {
      if (typeof args?.[key] === "string" && args[key].trim()) {
        const val = args[key].trim();
        const short = val.split(/[\\/]/).pop() || val;
        return short.length > 36 ? `${short.slice(0, 35)}…` : short;
      }
    }
  } catch {
    // ignore
  }
  return "";
}

function groupStepsIntoTurns(
  steps: TimelineStep[],
  rawLines: string[]
): TurnBucket[] {
  const turns: TurnBucket[] = [];
  let current: TurnBucket | null = null;
  let pendingToolIndex = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const rawLine = rawLines[i] ?? JSON.stringify(step, null, 2);

    if (step.step_type === "USER_INPUT") {
      if (current) turns.push(current);
      current = {
        turnNumber: turns.length + 1,
        userPrompt: step.content || "(empty prompt)",
        userTime: step.created_at,
        userRaw: rawLine,
        thoughts: [],
        tools: [],
        responses: [],
        responseRaw: [],
        model: null,
        totalInTokens: 0,
        totalOutTokens: 0,
        endContextTokens: 0,
        maxContextTokens: 1_000_000,
        contextPercent: 0,
      };
      pendingToolIndex = 0;
      continue;
    }

    if (!current) {
      current = {
        turnNumber: 1,
        userPrompt: "(Session Start)",
        userTime: step.created_at,
        userRaw: rawLine,
        thoughts: [],
        tools: [],
        responses: [],
        responseRaw: [],
        model: null,
        totalInTokens: 0,
        totalOutTokens: 0,
        endContextTokens: 0,
        maxContextTokens: 1_000_000,
        contextPercent: 0,
      };
      pendingToolIndex = 0;
    }

    if (step.model) {
      current.model = step.model;
      current.maxContextTokens = resolveMaxContextTokens(step.model);
    }
    if (step.input_tokens) current.totalInTokens += step.input_tokens;
    if (step.output_tokens) current.totalOutTokens += step.output_tokens;
    const ctx = stepContextTokens(step);
    if (ctx > 0) {
      current.endContextTokens = ctx;
      current.contextPercent = Math.min(
        100,
        (ctx / current.maxContextTokens) * 100
      );
    }

    if (step.step_type === "PLANNER_RESPONSE") {
      if (step.thinking) {
        current.thoughts.push(step.thinking);
      }
      for (const tc of step.tool_calls) {
        current.tools.push({
          name: tc.name,
          subtitle: extractToolSubtitle(tc.payload_pretty),
          payload: tc.payload_pretty,
          touchedPath: extractTouchedPath(tc.payload_pretty),
          resultContent: null,
          resultRaw: null,
        });
      }
      if (step.content.trim()) {
        current.responses.push(step.content.trim());
        current.responseRaw.push(rawLine);
      }
    } else if (pendingToolIndex < current.tools.length) {
      current.tools[pendingToolIndex].resultContent =
        step.content || "(empty)";
      current.tools[pendingToolIndex].resultRaw = rawLine;
      pendingToolIndex++;
    }
  }

  if (current) turns.push(current);
  return turns;
}

function truncateText(text: string, maxLen: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen - 1)}…`;
}

function basenameOf(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() || path;
}

function TokenBadge({
  inTokens,
  outTokens,
}: {
  inTokens?: number;
  outTokens?: number;
}) {
  if (!inTokens && !outTokens) return null;
  return (
    <span className="inline-flex items-center gap-2 text-[10px] font-mono">
      {inTokens ? (
        <span className="inline-flex items-center gap-0.5 text-emerald-400">
          <ArrowDown className="w-2.5 h-2.5" />
          {formatTokens(inTokens)}
        </span>
      ) : null}
      {outTokens ? (
        <span className="inline-flex items-center gap-0.5 text-rose-400">
          <ArrowUp className="w-2.5 h-2.5" />
          {formatTokens(outTokens)}
        </span>
      ) : null}
    </span>
  );
}

function BrainNodeCard({ data, selected }: NodeProps<Node<BrainNodeData>>) {
  const Icon =
    data.kind === "user"
      ? User
      : data.kind === "thought"
      ? Brain
      : data.kind === "tool"
      ? Wrench
      : data.kind === "tool_result"
      ? Terminal
      : data.kind === "artifact"
      ? FileText
      : data.kind === "file"
      ? FileCode2
      : MessageSquare;

  const isCompact = data.kind === "file" || data.kind === "artifact";

  return (
    <div
      className={`${
        isCompact ? "w-[200px]" : "w-[236px]"
      } rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
        selected
          ? "bg-zinc-900 border-zinc-400/60"
          : "bg-zinc-950/95 border-white/[0.08] hover:border-white/[0.18]"
      }`}
    >
      <Handle
        id="left"
        type="target"
        position={Position.Left}
        className="!w-1.5 !h-1.5 !bg-zinc-600 !border-none"
      />

      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          {data.kind === "user" && data.avatarUrl ? (
            <img
              src={data.avatarUrl}
              alt={data.title}
              className="w-4 h-4 rounded-full object-cover shrink-0"
            />
          ) : (
            <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          )}
          <span className="text-[11px] font-medium text-zinc-300 truncate">
            {data.title}
          </span>
        </div>
        <TokenBadge inTokens={data.inTokens} outTokens={data.outTokens} />
      </div>

      {data.preview && (
        <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
          {data.preview}
        </p>
      )}

      {data.meta && (
        <div className="mt-1.5 text-[10px] text-zinc-500 truncate">
          {data.meta}
        </div>
      )}

      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="!w-1.5 !h-1.5 !bg-zinc-600 !border-none"
      />
    </div>
  );
}

const nodeTypes = { brainNode: BrainNodeCard };

interface BrainGraphInnerProps {
  steps: TimelineStep[];
  artifacts: ArtifactFile[];
  rawLines: string[];
  userProfile: UserProfile;
  onSwitchToLinear?: () => void;
}

function BrainGraphInner({
  steps,
  artifacts,
  rawLines,
  userProfile,
  onSwitchToLinear,
}: BrainGraphInnerProps) {
  const { fitView, setCenter } = useReactFlow();
  const turns = useMemo(
    () => groupStepsIntoTurns(steps, rawLines),
    [steps, rawLines]
  );

  const [selectedTurnNum, setSelectedTurnNum] = useState<number>(1);
  const [expandedRailResponses, setExpandedRailResponses] = useState<Set<number>>(
    new Set()
  );
  const [selectedNodeData, setSelectedNodeData] =
    useState<BrainNodeData | null>(null);
  const [drawerMode, setDrawerMode] = useState<"formatted" | "raw">("formatted");

  useEffect(() => {
    setSelectedTurnNum(turns[0]?.turnNumber ?? 1);
    setExpandedRailResponses(new Set());
    setSelectedNodeData(null);
    setDrawerMode("formatted");
  }, [turns]);

  const activeTurn = useMemo(
    () =>
      turns.find((t) => t.turnNumber === selectedTurnNum) ?? turns[0] ?? null,
    [turns, selectedTurnNum]
  );

  const { nodes, edges, promptCenterY } = useMemo(() => {
    if (!activeTurn) return { nodes: [], edges: [], promptCenterY: 80 };

    const builtNodes: Node<BrainNodeData>[] = [];
    const builtEdges: Edge[] = [];
    const edgeStyle = { stroke: "rgba(255,255,255,0.16)", strokeWidth: 1.25 };
    const fileEdgeStyle = {
      stroke: "rgba(255,255,255,0.20)",
      strokeWidth: 1.15,
      strokeDasharray: "4 4",
    };

    const hasThoughts = activeTurn.thoughts.length > 0;
    const hasTools = activeTurn.tools.length > 0;
    const hasResponse = activeTurn.responses.length > 0;

    const rowHeight = Math.max(130, activeTurn.tools.length * 88 + 24);
    const centerY = 36 + (rowHeight - 90) / 2;

    const userId = `turn-${activeTurn.turnNumber}-user`;
    builtNodes.push({
      id: userId,
      type: "brainNode",
      position: { x: 24, y: centerY },
      data: {
        kind: "user",
        turnNumber: activeTurn.turnNumber,
        title: `Turn #${activeTurn.turnNumber} · ${userProfile.name}`,
        preview: truncateText(activeTurn.userPrompt, 90),
        fullContent: activeTurn.userPrompt,
        rawJson: activeTurn.userRaw,
        avatarUrl: userProfile.avatar_data_url,
        meta: userProfile.email
          ? `${userProfile.email}${activeTurn.userTime ? ` · ${activeTurn.userTime}` : ""}`
          : activeTurn.userTime || undefined,
      },
    });

    let prevStageIds: string[] = [userId];
    let nextX = 300;

    if (hasThoughts) {
      const thoughtId = `turn-${activeTurn.turnNumber}-thought`;
      const combinedThought = activeTurn.thoughts.join("\n\n---\n\n");
      builtNodes.push({
        id: thoughtId,
        type: "brainNode",
        position: { x: nextX, y: centerY },
        data: {
          kind: "thought",
          turnNumber: activeTurn.turnNumber,
          title: `Thought (${activeTurn.thoughts.length})`,
          preview: truncateText(combinedThought, 90),
          fullContent: combinedThought,
        },
      });
      for (const src of prevStageIds) {
        builtEdges.push({
          id: `${src}->${thoughtId}`,
          source: src,
          sourceHandle: "right",
          target: thoughtId,
          targetHandle: "left",
          type: "smoothstep",
          style: edgeStyle,
        });
      }
      prevStageIds = [thoughtId];
      nextX += 280;
    }

    const touchedFiles = new Map<
      string,
      { id: string; label: string; path: string; isArtifact: boolean; content?: string; toolIds: string[] }
    >();

    if (hasTools) {
      const toolEndIds: string[] = [];
      const hasAnyResult = activeTurn.tools.some(
        (t) => t.resultContent !== null
      );

      activeTurn.tools.forEach((tool, idx) => {
        const toolId = `turn-${activeTurn.turnNumber}-tool-${idx}`;
        const toolY = 36 + idx * 88;
        builtNodes.push({
          id: toolId,
          type: "brainNode",
          position: { x: nextX, y: toolY },
          data: {
            kind: "tool",
            turnNumber: activeTurn.turnNumber,
            title: tool.name,
            preview: tool.subtitle || "Click to inspect arguments",
            fullContent: tool.payload,
            rawJson: tool.payload,
            isJson: true,
          },
        });

        for (const src of prevStageIds) {
          builtEdges.push({
            id: `${src}->${toolId}`,
            source: src,
            sourceHandle: "right",
            target: toolId,
            targetHandle: "left",
            type: "smoothstep",
            style: edgeStyle,
          });
        }

        let tailId = toolId;
        if (tool.resultContent !== null) {
          const resId = `turn-${activeTurn.turnNumber}-res-${idx}`;
          builtNodes.push({
            id: resId,
            type: "brainNode",
            position: { x: nextX + 280, y: toolY },
            data: {
              kind: "tool_result",
              turnNumber: activeTurn.turnNumber,
              title: "Output",
              preview: truncateText(tool.resultContent, 90),
              fullContent: tool.resultContent,
              rawJson: tool.resultRaw ?? undefined,
            },
          });
          builtEdges.push({
            id: `${toolId}->${resId}`,
            source: toolId,
            sourceHandle: "right",
            target: resId,
            targetHandle: "left",
            type: "smoothstep",
            style: edgeStyle,
          });
          tailId = resId;
        }

        if (tool.touchedPath) {
          const normKey = tool.touchedPath.toLowerCase();
          const base = basenameOf(tool.touchedPath);
          if (!touchedFiles.has(normKey)) {
            const matchingArt = artifacts.find(
              (a) => a.name.toLowerCase() === base.toLowerCase()
            );
            touchedFiles.set(normKey, {
              id: `file-${touchedFiles.size}`,
              label: base,
              path: tool.touchedPath,
              isArtifact: Boolean(matchingArt),
              content: matchingArt?.content,
              toolIds: [],
            });
          }
          touchedFiles.get(normKey)!.toolIds.push(toolId);
        }

        toolEndIds.push(tailId);
      });

      prevStageIds = toolEndIds;
      nextX += hasAnyResult ? 560 : 280;
    }

    if (hasResponse) {
      const respId = `turn-${activeTurn.turnNumber}-resp`;
      const combinedResp = activeTurn.responses.join("\n\n");
      builtNodes.push({
        id: respId,
        type: "brainNode",
        position: { x: nextX, y: centerY },
        data: {
          kind: "response",
          turnNumber: activeTurn.turnNumber,
          title: "Response",
          preview: truncateText(combinedResp, 90),
          fullContent: combinedResp,
          rawJson: activeTurn.responseRaw.join("\n"),
          meta: activeTurn.model ?? undefined,
          inTokens: activeTurn.totalInTokens || undefined,
          outTokens: activeTurn.totalOutTokens || undefined,
        },
      });
      for (const src of prevStageIds) {
        builtEdges.push({
          id: `${src}->${respId}`,
          source: src,
          sourceHandle: "right",
          target: respId,
          targetHandle: "left",
          type: "smoothstep",
          style: edgeStyle,
        });
      }
      nextX += 280;
    }

    // Place touched files & artifacts neatly at the right of this turn's flow
    let fileY = 36;
    for (const entry of touchedFiles.values()) {
      builtNodes.push({
        id: entry.id,
        type: "brainNode",
        position: { x: nextX, y: fileY },
        data: {
          kind: entry.isArtifact ? "artifact" : "file",
          turnNumber: activeTurn.turnNumber,
          title: entry.label,
          preview: entry.path,
          fullContent: entry.content ?? `File path:\n\`${entry.path}\``,
          meta: entry.isArtifact ? "Artifact" : "Workspace File",
        },
      });
      for (const tid of entry.toolIds) {
        builtEdges.push({
          id: `file-edge-${tid}->${entry.id}`,
          source: tid,
          sourceHandle: "right",
          target: entry.id,
          targetHandle: "left",
          type: "smoothstep",
          style: fileEdgeStyle,
        });
      }
      fileY += 90;
    }

    return { nodes: builtNodes, edges: builtEdges, promptCenterY: centerY + 45 };
  }, [activeTurn, artifacts, userProfile]);

  useEffect(() => {
    const t = setTimeout(() => {
      setCenter(230, promptCenterY, { zoom: 0.92, duration: 180 });
    }, 20);
    return () => clearTimeout(t);
  }, [activeTurn?.turnNumber, promptCenterY, setCenter]);

  if (turns.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        No turns found to visualize in this conversation.
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex w-full relative overflow-hidden">
      {/* Left/Middle: Turn Timeline Rail */}
      <div className="w-[310px] h-full border-r border-white/[0.06] flex flex-col bg-[#09090b] shrink-0">
        <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-400">
            Timeline ({turns.length} turns)
          </span>
          {artifacts.length > 0 && (
            <span className="text-[11px] text-zinc-500">
              {artifacts.length} artifacts
            </span>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1.5">
          {turns.map((turn) => {
            const isSelected = turn.turnNumber === activeTurn?.turnNumber;
            const fullResp = turn.responses.join("\n\n");
            const respExpanded = expandedRailResponses.has(turn.turnNumber);

            return (
              <div
                key={turn.turnNumber}
                onClick={() => {
                  setSelectedTurnNum(turn.turnNumber);
                  setSelectedNodeData(null);
                }}
                className={`flex flex-col gap-1.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-zinc-900 border-white/[0.14]"
                    : "bg-transparent border-transparent hover:bg-zinc-900/50 hover:border-white/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {userProfile.avatar_data_url && (
                      <img
                        src={userProfile.avatar_data_url}
                        alt={userProfile.name}
                        className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                      />
                    )}
                    <span className="text-[11px] font-semibold text-zinc-200 truncate">
                      Turn #{turn.turnNumber} · {userProfile.name}
                    </span>
                  </div>
                  <TokenBadge
                    inTokens={turn.totalInTokens}
                    outTokens={turn.totalOutTokens}
                  />
                </div>

                <p className="text-xs text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                  {turn.userPrompt}
                </p>

                {fullResp && (
                  <div className="border-t border-white/[0.05] pt-1.5 flex flex-col gap-1">
                    {respExpanded ? (
                      <div className="text-[11px]">
                        <MarkdownView content={fullResp} />
                      </div>
                    ) : (
                      <p className="text-[11px] text-zinc-500 line-clamp-2 leading-snug">
                        {truncateText(fullResp, 120)}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedRailResponses((prev) => {
                          const next = new Set(prev);
                          if (next.has(turn.turnNumber))
                            next.delete(turn.turnNumber);
                          else next.add(turn.turnNumber);
                          return next;
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200 self-start"
                    >
                      {respExpanded ? (
                        <>
                          <ChevronDown className="w-3 h-3" />
                          <span>Collapse response</span>
                        </>
                      ) : (
                        <>
                          <ChevronRight className="w-3 h-3" />
                          <span>Expand response</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                  <div className="flex items-center gap-2">
                    {turn.thoughts.length > 0 && (
                      <span>{turn.thoughts.length} thought</span>
                    )}
                    {turn.tools.length > 0 && (
                      <span>{turn.tools.length} tools</span>
                    )}
                  </div>
                  {turn.endContextTokens > 0 && (
                    <div className="flex items-center gap-1.5 font-mono">
                      <span>
                        ctx {formatCompactTokens(turn.endContextTokens)} (
                        {turn.contextPercent.toFixed(1)}%)
                      </span>
                      <span className="w-10 h-1 rounded-full bg-zinc-800 overflow-hidden inline-block">
                        <span
                          className={`block h-full rounded-full ${
                            turn.contextPercent > 85
                              ? "bg-rose-400"
                              : turn.contextPercent > 65
                              ? "bg-amber-400"
                              : "bg-zinc-400"
                          }`}
                          style={{
                            width: `${Math.max(2, turn.contextPercent)}%`,
                          }}
                        />
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Focused 1-Turn Graph */}
      <div className="flex-1 h-full relative">
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-zinc-900/90 border border-white/[0.08] rounded-lg p-1 backdrop-blur">
          <button
            type="button"
            onClick={() => fitView({ padding: 0.16, duration: 200 })}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors"
            title="Fit Turn Graph"
          >
            <Scan className="w-3 h-3" />
            <span>Fit</span>
          </button>
          {onSwitchToLinear && (
            <button
              type="button"
              onClick={onSwitchToLinear}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors border-l border-white/[0.06] ml-0.5 pl-2.5"
              title="Full Linear Transcript & Raw Logs"
            >
              <ListTree className="w-3 h-3" />
              <span>List</span>
            </button>
          )}
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => {
            setSelectedNodeData(node.data);
            setDrawerMode("formatted");
          }}
          fitView
          fitViewOptions={{ padding: 0.14, minZoom: 0.85, maxZoom: 1.0 }}
          minZoom={0.25}
          maxZoom={1.8}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1}
            color="rgba(255,255,255,0.06)"
          />
        </ReactFlow>
      </div>

      {/* Right-side Node Detail Drawer */}
      {selectedNodeData && (
        <aside className="w-[410px] h-full bg-[#09090b] border-l border-white/[0.06] flex flex-col shrink-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] gap-2">
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-zinc-100 truncate">
                {selectedNodeData.title}
              </span>
              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <span>Turn #{selectedNodeData.turnNumber}</span>
                <TokenBadge
                  inTokens={selectedNodeData.inTokens}
                  outTokens={selectedNodeData.outTokens}
                />
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {selectedNodeData.rawJson && (
                <div className="flex items-center bg-zinc-900 border border-white/[0.06] rounded-md p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDrawerMode("formatted")}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      drawerMode === "formatted"
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerMode("raw")}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      drawerMode === "raw"
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Raw
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectedNodeData(null)}
                className="p-1 rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
                title="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 select-text">
            {drawerMode === "raw" && selectedNodeData.rawJson ? (
              <pre className="text-xs font-mono text-zinc-400 whitespace-pre-wrap break-all leading-relaxed">
                {selectedNodeData.rawJson}
              </pre>
            ) : selectedNodeData.isJson ? (
              <pre className="text-xs font-mono text-zinc-300 whitespace-pre-wrap break-words leading-relaxed">
                {selectedNodeData.fullContent}
              </pre>
            ) : (
              <MarkdownView content={selectedNodeData.fullContent} />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

export default function BrainGraph({
  steps,
  artifacts,
  rawLines,
  userProfile,
  onSwitchToLinear,
}: {
  steps: TimelineStep[];
  artifacts: ArtifactFile[];
  rawLines: string[];
  userProfile: UserProfile;
  onSwitchToLinear?: () => void;
}) {
  return (
    <ReactFlowProvider>
      <BrainGraphInner
        steps={steps}
        artifacts={artifacts}
        rawLines={rawLines}
        userProfile={userProfile}
        onSwitchToLinear={onSwitchToLinear}
      />
    </ReactFlowProvider>
  );
}
