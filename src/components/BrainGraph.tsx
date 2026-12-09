import { useCallback, useEffect, useMemo, useState } from "react";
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
  Brain,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  ListTree,
  Maximize2,
  MessageSquare,
  Minimize2,
  Scan,
  Terminal,
  User,
  Wrench,
  X,
} from "lucide-react";
import { ArtifactFile, TimelineStep } from "../types";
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
  isJson?: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  branchCount?: number;
  onToggleCollapse?: () => void;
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
  totalOutTokens: number;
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
        totalOutTokens: 0,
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
        totalOutTokens: 0,
      };
      pendingToolIndex = 0;
    }

    if (step.model) current.model = step.model;
    if (step.output_tokens) current.totalOutTokens += step.output_tokens;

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
    } else {
      // Tool result / GENERIC / RUN_COMMAND output: attach to next pending tool in this turn
      if (pendingToolIndex < current.tools.length) {
        current.tools[pendingToolIndex].resultContent = step.content || "(empty)";
        current.tools[pendingToolIndex].resultRaw = rawLine;
        pendingToolIndex++;
      }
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
        isCompact ? "w-[210px]" : "w-[236px]"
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
      <Handle
        id="top"
        type="target"
        position={Position.Top}
        className="!w-1.5 !h-1.5 !bg-zinc-600 !border-none"
      />

      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="text-[11px] font-medium text-zinc-300 truncate">
            {data.title}
          </span>
        </div>

        {data.collapsible && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse?.();
            }}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 border border-white/[0.06] text-[10px] text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 shrink-0"
            title={data.collapsed ? "Expand turn" : "Collapse turn"}
          >
            {data.collapsed && data.branchCount ? (
              <span>+{data.branchCount}</span>
            ) : null}
            {data.collapsed ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        )}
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
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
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
  onSwitchToLinear?: () => void;
}

const INITIAL_VIEWPORT = { x: 24, y: 24, zoom: 0.85 };

function BrainGraphInner({
  steps,
  artifacts,
  rawLines,
  onSwitchToLinear,
}: BrainGraphInnerProps) {
  const { fitView, setViewport } = useReactFlow();
  const turns = useMemo(
    () => groupStepsIntoTurns(steps, rawLines),
    [steps, rawLines]
  );

  const [collapsedTurns, setCollapsedTurns] = useState<Set<number>>(() => {
    const initial = new Set<number>();
    if (turns.length > 6) {
      for (let i = 3; i < turns.length; i++) {
        initial.add(turns[i].turnNumber);
      }
    }
    return initial;
  });

  const [selectedNodeData, setSelectedNodeData] = useState<BrainNodeData | null>(
    null
  );
  const [drawerMode, setDrawerMode] = useState<"formatted" | "raw">("formatted");

  useEffect(() => {
    const initial = new Set<number>();
    if (turns.length > 6) {
      for (let i = 3; i < turns.length; i++) {
        initial.add(turns[i].turnNumber);
      }
    }
    setCollapsedTurns(initial);
    setSelectedNodeData(null);
    setDrawerMode("formatted");
    setViewport(INITIAL_VIEWPORT, { duration: 0 });
  }, [turns, setViewport]);

  const toggleTurn = useCallback((turnNumber: number) => {
    setCollapsedTurns((prev) => {
      const next = new Set(prev);
      if (next.has(turnNumber)) next.delete(turnNumber);
      else next.add(turnNumber);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => setCollapsedTurns(new Set()), []);
  const collapseAll = useCallback(
    () => setCollapsedTurns(new Set(turns.map((t) => t.turnNumber))),
    [turns]
  );

  const { nodes, edges } = useMemo(() => {
    const builtNodes: Node<BrainNodeData>[] = [];
    const builtEdges: Edge[] = [];
    const fileNodeMap = new Map<string, { id: string; label: string; path: string; isArtifact: boolean; content?: string }>();

    let cursorY = 30;
    const edgeStyle = { stroke: "rgba(255,255,255,0.16)", strokeWidth: 1.25 };
    const spineEdgeStyle = { stroke: "rgba(255,255,255,0.22)", strokeWidth: 1.5 };
    const fileEdgeStyle = {
      stroke: "rgba(255,255,255,0.18)",
      strokeWidth: 1.15,
      strokeDasharray: "4 4",
    };

    let prevUserNodeId: string | null = null;

    // Pre-register session artifacts
    for (const art of artifacts) {
      fileNodeMap.set(art.name, {
        id: `artifact-${art.name}`,
        label: art.name,
        path: art.relative_path,
        isArtifact: true,
        content: art.content,
      });
    }

    for (const turn of turns) {
      const isCollapsed = collapsedTurns.has(turn.turnNumber);
      const hasThoughts = turn.thoughts.length > 0;
      const hasTools = turn.tools.length > 0;
      const hasResponse = turn.responses.length > 0;
      const branchCount = (hasThoughts ? 1 : 0) + turn.tools.length;

      const userId = `turn-${turn.turnNumber}-user`;
      const rowHeight = isCollapsed
        ? 110
        : Math.max(120, turn.tools.length * 88 + 32);
      const centerY = cursorY + (rowHeight - 90) / 2;

      builtNodes.push({
        id: userId,
        type: "brainNode",
        position: { x: 40, y: centerY },
        data: {
          kind: "user",
          turnNumber: turn.turnNumber,
          title: `Turn #${turn.turnNumber} · Prompt`,
          preview: truncateText(turn.userPrompt, 90),
          fullContent: turn.userPrompt,
          rawJson: turn.userRaw,
          meta: turn.userTime || undefined,
          collapsible: branchCount > 0,
          collapsed: isCollapsed,
          branchCount,
          onToggleCollapse: () => toggleTurn(turn.turnNumber),
        },
      });

      // Dimension 1: Vertical Turn-to-Turn Spine
      if (prevUserNodeId) {
        builtEdges.push({
          id: `spine-${prevUserNodeId}->${userId}`,
          source: prevUserNodeId,
          sourceHandle: "bottom",
          target: userId,
          targetHandle: "top",
          type: "smoothstep",
          style: spineEdgeStyle,
        });
      }
      prevUserNodeId = userId;

      // Dimension 2: In-Turn Execution Flow
      let prevStageIds: string[] = [userId];
      let nextX = 330;

      if (!isCollapsed && hasThoughts) {
        const thoughtId = `turn-${turn.turnNumber}-thought`;
        const combinedThought = turn.thoughts.join("\n\n---\n\n");
        builtNodes.push({
          id: thoughtId,
          type: "brainNode",
          position: { x: nextX, y: centerY },
          data: {
            kind: "thought",
            turnNumber: turn.turnNumber,
            title: `Thought (${turn.thoughts.length})`,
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
        nextX += 290;
      }

      if (!isCollapsed && hasTools) {
        const toolEndIds: string[] = [];
        const hasAnyResult = turn.tools.some((t) => t.resultContent !== null);

        turn.tools.forEach((tool, idx) => {
          const toolId = `turn-${turn.turnNumber}-tool-${idx}`;
          const toolY = cursorY + idx * 88;
          builtNodes.push({
            id: toolId,
            type: "brainNode",
            position: { x: nextX, y: toolY },
            data: {
              kind: "tool",
              turnNumber: turn.turnNumber,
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
            const resId = `turn-${turn.turnNumber}-res-${idx}`;
            builtNodes.push({
              id: resId,
              type: "brainNode",
              position: { x: nextX + 290, y: toolY },
              data: {
                kind: "tool_result",
                turnNumber: turn.turnNumber,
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

          // Dimension 3: Tool -> Touched File / Artifact Node
          if (tool.touchedPath) {
            const normKey = tool.touchedPath.toLowerCase();
            const base = basenameOf(tool.touchedPath);
            if (!fileNodeMap.has(normKey)) {
              // Check if matches a known artifact
              const matchingArt = artifacts.find(
                (a) => a.name.toLowerCase() === base.toLowerCase()
              );
              fileNodeMap.set(normKey, {
                id: `file-${fileNodeMap.size}`,
                label: base,
                path: tool.touchedPath,
                isArtifact: Boolean(matchingArt),
                content: matchingArt?.content,
              });
            }
            const fileEntry = fileNodeMap.get(normKey)!;
            builtEdges.push({
              id: `file-edge-${toolId}->${fileEntry.id}`,
              source: toolId,
              sourceHandle: "right",
              target: fileEntry.id,
              targetHandle: "left",
              type: "smoothstep",
              style: fileEdgeStyle,
            });
          }

          toolEndIds.push(tailId);
        });

        prevStageIds = toolEndIds;
        nextX += hasAnyResult ? 580 : 290;
      }

      if (hasResponse) {
        const respId = `turn-${turn.turnNumber}-resp`;
        const combinedResp = turn.responses.join("\n\n");
        builtNodes.push({
          id: respId,
          type: "brainNode",
          position: { x: isCollapsed ? 330 : nextX, y: centerY },
          data: {
            kind: "response",
            turnNumber: turn.turnNumber,
            title: "Response",
            preview: truncateText(combinedResp, 90),
            fullContent: combinedResp,
            rawJson: turn.responseRaw.join("\n"),
            meta: turn.model
              ? `${turn.model}${turn.totalOutTokens ? ` · ${turn.totalOutTokens} tok` : ""}`
              : undefined,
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
      }

      cursorY += rowHeight + 32;
    }

    // Place deduplicated File & Artifact nodes in a clean right-hand column
    const fileX = 1480;
    let fileY = 30;
    for (const entry of fileNodeMap.values()) {
      builtNodes.push({
        id: entry.id,
        type: "brainNode",
        position: { x: fileX, y: fileY },
        data: {
          kind: entry.isArtifact ? "artifact" : "file",
          turnNumber: 0,
          title: entry.label,
          preview: entry.path,
          fullContent: entry.content ?? `File path:\n\`${entry.path}\``,
          meta: entry.isArtifact ? "Artifact" : "Workspace File",
        },
      });
      fileY += 96;
    }

    return { nodes: builtNodes, edges: builtEdges };
  }, [turns, artifacts, collapsedTurns, toggleTurn]);

  if (turns.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        No turns found to visualize in this conversation.
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex w-full relative overflow-hidden">
      <div className="flex-1 h-full relative">
        {/* Top-right floating controls */}
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-zinc-900/90 border border-white/[0.08] rounded-lg p-1 backdrop-blur">
          <button
            type="button"
            onClick={expandAll}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors"
            title="Expand all turns"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Expand</span>
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors"
            title="Collapse all turns"
          >
            <Minimize2 className="w-3 h-3" />
            <span>Collapse</span>
          </button>
          <button
            type="button"
            onClick={() => fitView({ padding: 0.15, duration: 250 })}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors"
            title="Fit entire graph"
          >
            <Scan className="w-3 h-3" />
            <span>Fit</span>
          </button>
          {onSwitchToLinear && (
            <button
              type="button"
              onClick={onSwitchToLinear}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors border-l border-white/[0.06] ml-0.5 pl-2.5"
              title="Linear Timeline & Raw Logs"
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
          defaultViewport={INITIAL_VIEWPORT}
          onNodeClick={(_, node) => {
            setSelectedNodeData(node.data);
            setDrawerMode("formatted");
          }}
          minZoom={0.2}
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

      {/* Right-side Node Detail Drawer with Formatted / Raw Log toggle */}
      {selectedNodeData && (
        <aside className="w-[430px] h-full bg-[#09090b] border-l border-white/[0.06] flex flex-col shrink-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] gap-2">
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-zinc-100 truncate">
                {selectedNodeData.title}
              </span>
              <span className="text-[11px] text-zinc-500">
                {selectedNodeData.turnNumber > 0
                  ? `Turn #${selectedNodeData.turnNumber}`
                  : "Session Resource"}
                {selectedNodeData.meta ? ` · ${selectedNodeData.meta}` : ""}
              </span>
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
  onSwitchToLinear,
}: {
  steps: TimelineStep[];
  artifacts: ArtifactFile[];
  rawLines: string[];
  onSwitchToLinear?: () => void;
}) {
  return (
    <ReactFlowProvider>
      <BrainGraphInner
        steps={steps}
        artifacts={artifacts}
        rawLines={rawLines}
        onSwitchToLinear={onSwitchToLinear}
      />
    </ReactFlowProvider>
  );
}
