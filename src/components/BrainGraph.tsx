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
  Maximize2,
  MessageSquare,
  Minimize2,
  Scan,
  User,
  Wrench,
  X,
} from "lucide-react";
import { TimelineStep } from "../types";
import MarkdownView from "./MarkdownView";

type BrainNodeKind = "user" | "thought" | "tool" | "response";

interface BrainNodeData extends Record<string, unknown> {
  kind: BrainNodeKind;
  turnNumber: number;
  title: string;
  preview: string;
  fullContent: string;
  meta?: string;
  isJson?: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  branchCount?: number;
  onToggleCollapse?: () => void;
}

interface TurnBucket {
  turnNumber: number;
  userPrompt: string;
  userTime: string;
  thoughts: string[];
  tools: { name: string; subtitle: string; payload: string }[];
  responses: string[];
  model: string | null;
  totalOutTokens: number;
}

function groupStepsIntoTurns(steps: TimelineStep[]): TurnBucket[] {
  const turns: TurnBucket[] = [];
  let current: TurnBucket | null = null;

  for (const step of steps) {
    if (step.step_type === "USER_INPUT") {
      if (current) turns.push(current);
      current = {
        turnNumber: turns.length + 1,
        userPrompt: step.content || "(empty prompt)",
        userTime: step.created_at,
        thoughts: [],
        tools: [],
        responses: [],
        model: null,
        totalOutTokens: 0,
      };
      continue;
    }

    if (!current) {
      current = {
        turnNumber: 1,
        userPrompt: "(Session Start)",
        userTime: step.created_at,
        thoughts: [],
        tools: [],
        responses: [],
        model: null,
        totalOutTokens: 0,
      };
    }

    if (step.model) current.model = step.model;
    if (step.output_tokens) current.totalOutTokens += step.output_tokens;

    if (step.thinking) {
      current.thoughts.push(step.thinking);
    }

    for (const tc of step.tool_calls) {
      const subtitle = extractToolSubtitle(tc.payload_pretty);
      current.tools.push({
        name: tc.name,
        subtitle,
        payload: tc.payload_pretty,
      });
    }

    if (step.step_type === "PLANNER_RESPONSE" && step.content.trim()) {
      current.responses.push(step.content.trim());
    }
  }

  if (current) turns.push(current);
  return turns;
}

function extractToolSubtitle(prettyJson: string): string {
  try {
    const obj = JSON.parse(prettyJson);
    const args = obj?.arguments ?? obj?.args ?? obj;
    for (const key of ["Path", "path", "CommandLine", "query", "Title", "title"]) {
      if (typeof args?.[key] === "string" && args[key].trim()) {
        const val = args[key].trim();
        const short = val.split(/[\\/]/).pop() || val;
        return short.length > 36 ? `${short.slice(0, 35)}…` : short;
      }
    }
  } catch {
    // ignore parse errors
  }
  return "";
}

function truncateText(text: string, maxLen: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen - 1)}…`;
}

function BrainNodeCard({ data, selected }: NodeProps<Node<BrainNodeData>>) {
  const Icon =
    data.kind === "user"
      ? User
      : data.kind === "thought"
      ? Brain
      : data.kind === "tool"
      ? Wrench
      : MessageSquare;

  return (
    <div
      className={`w-[240px] rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
        selected
          ? "bg-zinc-900 border-zinc-400/60"
          : "bg-zinc-950/95 border-white/[0.08] hover:border-white/[0.18]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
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
}

function BrainGraphInner({ steps }: BrainGraphInnerProps) {
  const { fitView } = useReactFlow();
  const turns = useMemo(() => groupStepsIntoTurns(steps), [steps]);

  const [collapsedTurns, setCollapsedTurns] = useState<Set<number>>(() => {
    const initial = new Set<number>();
    if (turns.length > 6) {
      for (let i = 0; i < turns.length - 3; i++) {
        initial.add(turns[i].turnNumber);
      }
    }
    return initial;
  });

  const [selectedNodeData, setSelectedNodeData] = useState<BrainNodeData | null>(null);

  useEffect(() => {
    const initial = new Set<number>();
    if (turns.length > 6) {
      for (let i = 0; i < turns.length - 3; i++) {
        initial.add(turns[i].turnNumber);
      }
    }
    setCollapsedTurns(initial);
    setSelectedNodeData(null);
  }, [turns]);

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

    let cursorY = 40;
    const edgeStyle = { stroke: "rgba(255,255,255,0.16)", strokeWidth: 1.25 };

    for (const turn of turns) {
      const isCollapsed = collapsedTurns.has(turn.turnNumber);
      const hasThoughts = turn.thoughts.length > 0;
      const hasTools = turn.tools.length > 0;
      const hasResponse = turn.responses.length > 0;
      const branchCount =
        (hasThoughts ? 1 : 0) + turn.tools.length;

      const userId = `turn-${turn.turnNumber}-user`;
      const rowHeight = isCollapsed
        ? 110
        : Math.max(120, turn.tools.length * 84 + 32);
      const centerY = cursorY + (rowHeight - 90) / 2;

      builtNodes.push({
        id: userId,
        type: "brainNode",
        position: { x: 40, y: centerY },
        data: {
          kind: "user",
          turnNumber: turn.turnNumber,
          title: `Turn #${turn.turnNumber} · Prompt`,
          preview: truncateText(turn.userPrompt, 95),
          fullContent: turn.userPrompt,
          meta: turn.userTime || undefined,
          collapsible: branchCount > 0,
          collapsed: isCollapsed,
          branchCount,
          onToggleCollapse: () => toggleTurn(turn.turnNumber),
        },
      });

      let prevStageIds: string[] = [userId];
      let nextX = 340;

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
            preview: truncateText(combinedThought, 95),
            fullContent: combinedThought,
          },
        });
        for (const src of prevStageIds) {
          builtEdges.push({
            id: `${src}->${thoughtId}`,
            source: src,
            target: thoughtId,
            type: "smoothstep",
            style: edgeStyle,
          });
        }
        prevStageIds = [thoughtId];
        nextX += 300;
      }

      if (!isCollapsed && hasTools) {
        const toolIds: string[] = [];
        turn.tools.forEach((tool, idx) => {
          const toolId = `turn-${turn.turnNumber}-tool-${idx}`;
          const toolY = cursorY + idx * 84;
          builtNodes.push({
            id: toolId,
            type: "brainNode",
            position: { x: nextX, y: toolY },
            data: {
              kind: "tool",
              turnNumber: turn.turnNumber,
              title: tool.name,
              preview: tool.subtitle || "Click to inspect payload",
              fullContent: tool.payload,
              isJson: true,
            },
          });
          for (const src of prevStageIds) {
            builtEdges.push({
              id: `${src}->${toolId}`,
              source: src,
              target: toolId,
              type: "smoothstep",
              style: edgeStyle,
            });
          }
          toolIds.push(toolId);
        });
        prevStageIds = toolIds;
        nextX += 300;
      }

      if (hasResponse) {
        const respId = `turn-${turn.turnNumber}-resp`;
        const combinedResp = turn.responses.join("\n\n");
        builtNodes.push({
          id: respId,
          type: "brainNode",
          position: { x: isCollapsed ? 340 : nextX, y: centerY },
          data: {
            kind: "response",
            turnNumber: turn.turnNumber,
            title: "Response",
            preview: truncateText(combinedResp, 95),
            fullContent: combinedResp,
            meta: turn.model
              ? `${turn.model}${turn.totalOutTokens ? ` · ${turn.totalOutTokens} tok` : ""}`
              : undefined,
          },
        });
        for (const src of prevStageIds) {
          builtEdges.push({
            id: `${src}->${respId}`,
            source: src,
            target: respId,
            type: "smoothstep",
            style: edgeStyle,
          });
        }
      }

      cursorY += rowHeight + 28;
    }

    return { nodes: builtNodes, edges: builtEdges };
  }, [turns, collapsedTurns, toggleTurn]);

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
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5 bg-zinc-900/90 border border-white/[0.08] rounded-lg p-1 backdrop-blur">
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
            title="Fit View"
          >
            <Scan className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => setSelectedNodeData(node.data)}
          fitView
          fitViewOptions={{ padding: 0.15 }}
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

      {/* Right-side Node Detail Drawer */}
      {selectedNodeData && (
        <aside className="w-[420px] h-full bg-[#09090b] border-l border-white/[0.06] flex flex-col shrink-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-zinc-100 truncate">
                {selectedNodeData.title}
              </span>
              <span className="text-[11px] text-zinc-500">
                Turn #{selectedNodeData.turnNumber}
                {selectedNodeData.meta ? ` · ${selectedNodeData.meta}` : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedNodeData(null)}
              className="p-1 rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
              title="Close drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 select-text">
            {selectedNodeData.isJson ? (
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

export default function BrainGraph({ steps }: { steps: TimelineStep[] }) {
  return (
    <ReactFlowProvider>
      <BrainGraphInner steps={steps} />
    </ReactFlowProvider>
  );
}
