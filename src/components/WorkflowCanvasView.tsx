import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Braces,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  FileOutput,
  GitBranch,
  Globe,
  Link2,
  Loader2,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  Lead,
  LeadStage,
  NodeType,
  SchemaField,
  SchemaFieldType,
  StepExecutionResult,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowRun,
} from "../types/workflow";

interface WorkflowCanvasViewProps {
  workflows: Workflow[];
  activeWorkflowId: string;
  onSelectWorkflow: (id: string) => void;
  onUpdateWorkflow: (workflow: Workflow) => void;
  onCreateWorkflow: (workflow: Workflow) => void;
  onDeleteWorkflow: (id: string) => void;
  leads: Lead[];
  testLeadId: string;
  onSelectTestLead: (id: string) => void;
  onRunWorkflow: (leadId: string, workflowId: string) => Promise<void>;
  isRunning: boolean;
  latestRun: WorkflowRun | null;
}

const NODE_WIDTH = 248;
const NODE_HEIGHT = 104;

const NODE_CATALOG: Array<{
  type: NodeType;
  label: string;
  subtitle: string;
}> = [
  { type: "input", label: "Lead Trigger", subtitle: "Lead Desk payload" },
  { type: "llm", label: "AI Prompt", subtitle: "Gemini + Search / URL" },
  { type: "extract", label: "Structured Extract", subtitle: "Typed JSON schema" },
  { type: "condition", label: "Condition Router", subtitle: "True / False branch" },
  { type: "transform", label: "Format Template", subtitle: "Merge & format text" },
  { type: "output", label: "Lead Action", subtitle: "Save dossier & stage" },
];

function getNodeIcon(type: NodeType) {
  switch (type) {
    case "input":
      return <Database className="w-4 h-4 text-slate-600" />;
    case "llm":
      return <Cpu className="w-4 h-4 text-blue-600" />;
    case "extract":
      return <Braces className="w-4 h-4 text-emerald-600" />;
    case "condition":
      return <GitBranch className="w-4 h-4 text-amber-600" />;
    case "transform":
      return <SlidersHorizontal className="w-4 h-4 text-slate-600" />;
    case "output":
      return <FileOutput className="w-4 h-4 text-slate-900" />;
  }
}

function getNodeTypeTitle(type: NodeType): string {
  switch (type) {
    case "input":
      return "Trigger";
    case "llm":
      return "AI Prompt";
    case "extract":
      return "JSON Extract";
    case "condition":
      return "Router";
    case "transform":
      return "Template";
    case "output":
      return "Lead Output";
  }
}

function getPortPosition(
  node: WorkflowNode,
  port: "in" | "default" | "true" | "false"
): { x: number; y: number } {
  if (port === "in") {
    return { x: node.x, y: node.y + NODE_HEIGHT / 2 };
  }
  if (node.type === "condition" && port === "true") {
    return { x: node.x + NODE_WIDTH, y: node.y + NODE_HEIGHT * 0.34 };
  }
  if (node.type === "condition" && port === "false") {
    return { x: node.x + NODE_WIDTH, y: node.y + NODE_HEIGHT * 0.72 };
  }
  return { x: node.x + NODE_WIDTH, y: node.y + NODE_HEIGHT / 2 };
}

function buildBezierPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string {
  const dx = Math.max(60, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export default function WorkflowCanvasView({
  workflows,
  activeWorkflowId,
  onSelectWorkflow,
  onUpdateWorkflow,
  onCreateWorkflow,
  onDeleteWorkflow,
  leads,
  testLeadId,
  onSelectTestLead,
  onRunWorkflow,
  isRunning,
  latestRun,
}: WorkflowCanvasViewProps) {
  const workflow =
    workflows.find((w) => w.id === activeWorkflowId) ?? workflows[0];

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    workflow?.nodes[1]?.id ?? workflow?.nodes[0]?.id ?? null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"config" | "output">(
    "config"
  );
  const [studioViewMode, setStudioViewMode] = useState<"simple" | "canvas">(
    "simple"
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [aiGoal, setAiGoal] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    handle: "default" | "true" | "false";
    mouseX: number;
    mouseY: number;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    kind: "node" | "pan";
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const selectedNode = useMemo(
    () => workflow?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [workflow, selectedNodeId]
  );

  const selectedStepResult: StepExecutionResult | null = useMemo(() => {
    if (!latestRun || !selectedNodeId) return null;
    if (latestRun.workflowId !== workflow?.id) return null;
    return latestRun.steps[selectedNodeId] ?? null;
  }, [latestRun, selectedNodeId, workflow?.id]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== canvasRef.current && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }
    setSelectedEdgeId(null);
    dragStateRef.current = {
      kind: "pan",
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    node: WorkflowNode
  ) => {
    e.stopPropagation();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    dragStateRef.current = {
      kind: "node",
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (connectingFrom) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setConnectingFrom((prev) =>
        prev ? { ...prev, mouseX: pt.x, mouseY: pt.y } : null
      );
      return;
    }

    const drag = dragStateRef.current;
    if (!drag || !workflow) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.kind === "pan") {
      setPan({ x: drag.origX + dx, y: drag.origY + dy });
    } else if (drag.kind === "node" && drag.nodeId) {
      const nextX = Math.max(0, Math.round((drag.origX + dx / zoom) / 10) * 10);
      const nextY = Math.max(0, Math.round((drag.origY + dy / zoom) / 10) * 10);
      onUpdateWorkflow({
        ...workflow,
        nodes: workflow.nodes.map((n) =>
          n.id === drag.nodeId ? { ...n, x: nextX, y: nextY } : n
        ),
      });
    }
  };

  const handleCanvasPointerUp = () => {
    dragStateRef.current = null;
    if (connectingFrom) {
      setConnectingFrom(null);
    }
  };

  const startConnection = (
    e: React.PointerEvent,
    node: WorkflowNode,
    handle: "default" | "true" | "false"
  ) => {
    e.stopPropagation();
    const pt = getPortPosition(node, handle);
    setConnectingFrom({
      nodeId: node.id,
      handle,
      mouseX: pt.x,
      mouseY: pt.y,
    });
  };

  const completeConnection = (e: React.PointerEvent, targetNodeId: string) => {
    e.stopPropagation();
    if (!connectingFrom || !workflow) return;
    if (connectingFrom.nodeId === targetNodeId) {
      setConnectingFrom(null);
      return;
    }

    const exists = workflow.edges.some(
      (edge) =>
        edge.source === connectingFrom.nodeId &&
        edge.target === targetNodeId &&
        (edge.sourceHandle || "default") === connectingFrom.handle
    );
    if (!exists) {
      const newEdge: WorkflowEdge = {
        id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: connectingFrom.nodeId,
        target: targetNodeId,
        sourceHandle: connectingFrom.handle,
      };
      onUpdateWorkflow({
        ...workflow,
        updatedAt: new Date().toISOString(),
        edges: [...workflow.edges, newEdge],
      });
    }
    setConnectingFrom(null);
  };

  const updateSelectedNode = (patch: Partial<WorkflowNode>) => {
    if (!workflow || !selectedNodeId) return;
    onUpdateWorkflow({
      ...workflow,
      updatedAt: new Date().toISOString(),
      nodes: workflow.nodes.map((n) =>
        n.id === selectedNodeId ? { ...n, ...patch } : n
      ),
    });
  };

  const handleAddNode = (type: NodeType) => {
    if (!workflow) return;
    const baseId = `${type}_${Math.random().toString(36).slice(2, 6)}`;
    const maxX = workflow.nodes.reduce((m, n) => Math.max(m, n.x), 60);
    const newNode: WorkflowNode = {
      id: baseId,
      type,
      label:
        NODE_CATALOG.find((c) => c.type === type)?.label || "Workflow Step",
      x: Math.min(maxX + 290, 1400),
      y: 180 + (workflow.nodes.length % 3) * 30,
      ...(type === "llm"
        ? {
            model: "gemini-4-hydrogen" as const,
            thinkingLevel: "low" as const,
            systemInstruction: "You are a B2B sales operations assistant.",
            promptTemplate:
              "Analyze {{lead.name}} at {{lead.company}} ({{lead.domain}}).\nNotes: {{lead.notes}}",
            useGoogleSearch: false,
            useUrlContext: false,
          }
        : {}),
      ...(type === "extract"
        ? {
            model: "gemini-3.5-flash-lite" as const,
            promptTemplate: "Extract structured fields for {{lead.company}}:\n{{lead.notes}}",
            schemaFields: [
              { name: "icpScore", type: "number" as const, description: "0-100 score" },
              { name: "priorityTier", type: "string" as const, description: "High, Medium, Low" },
              { name: "summary", type: "string" as const, description: "Concise summary" },
            ],
          }
        : {}),
      ...(type === "condition"
        ? {
            conditionMode: "ai" as const,
            conditionCriteria: "Is this lead enterprise-ready and high priority?",
          }
        : {}),
      ...(type === "transform"
        ? {
            transformTemplate:
              "Lead: {{lead.name}} ({{lead.company}})\nNotes: {{lead.notes}}",
          }
        : {}),
      ...(type === "output"
        ? {
            targetStage: "Qualified" as LeadStage,
            outputTarget: "both" as const,
          }
        : {}),
    };

    const nextEdges = [...workflow.edges];
    const sourceNode = workflow.nodes.find((n) => n.id === selectedNodeId);
    if (sourceNode && sourceNode.type !== "output") {
      nextEdges.push({
        id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: sourceNode.id,
        target: newNode.id,
        sourceHandle: sourceNode.type === "condition" ? "true" : "default",
      });
    }

    onUpdateWorkflow({
      ...workflow,
      updatedAt: new Date().toISOString(),
      nodes: [...workflow.nodes, newNode],
      edges: nextEdges,
    });
    setSelectedNodeId(newNode.id);
    setInspectorTab("config");
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!workflow) return;
    onUpdateWorkflow({
      ...workflow,
      updatedAt: new Date().toISOString(),
      nodes: workflow.nodes.filter((n) => n.id !== nodeId),
      edges: workflow.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      ),
    });
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(null);
    }
  };

  const handleDeleteEdge = (edgeId: string) => {
    if (!workflow) return;
    onUpdateWorkflow({
      ...workflow,
      updatedAt: new Date().toISOString(),
      edges: workflow.edges.filter((e) => e.id !== edgeId),
    });
    setSelectedEdgeId(null);
  };

  const handleAutoLayout = () => {
    if (!workflow) return;
    const depth = new Map<string, number>();
    for (const n of workflow.nodes) depth.set(n.id, 0);

    for (let i = 0; i < workflow.nodes.length; i++) {
      for (const e of workflow.edges) {
        const dSrc = depth.get(e.source) ?? 0;
        const dTgt = depth.get(e.target) ?? 0;
        if (dTgt <= dSrc) {
          depth.set(e.target, dSrc + 1);
        }
      }
    }

    const byDepth = new Map<number, WorkflowNode[]>();
    for (const n of workflow.nodes) {
      const d = depth.get(n.id) ?? 0;
      const list = byDepth.get(d) ?? [];
      list.push(n);
      byDepth.set(d, list);
    }

    const laidOut: WorkflowNode[] = [];
    for (const [col, group] of byDepth.entries()) {
      group.forEach((node, idx) => {
        laidOut.push({
          ...node,
          x: 60 + col * 300,
          y: 80 + idx * 150,
        });
      });
    }

    onUpdateWorkflow({ ...workflow, nodes: laidOut });
    setPan({ x: 0, y: 0 });
  };

  const handleGenerateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiGoal.trim()) return;
    setIsGenerating(true);
    setGenError(null);
    try {
      const res = await fetch("/api/workflow/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: aiGoal }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate workflow.");
      }
      const rawWf = data.workflow;
      const created: Workflow = {
        id: `wf_${Date.now()}`,
        name: rawWf.name || "Generated Lead Workflow",
        description: rawWf.description || aiGoal,
        updatedAt: new Date().toISOString(),
        nodes: Array.isArray(rawWf.nodes) ? rawWf.nodes : [],
        edges: Array.isArray(rawWf.edges) ? rawWf.edges : [],
      };
      onCreateWorkflow(created);
      setAiGoal("");
      setSelectedNodeId(created.nodes[0]?.id ?? null);
    } catch (err: unknown) {
      setGenError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCreateBlankWorkflow = () => {
    const created: Workflow = {
      id: `wf_${Date.now()}`,
      name: "Custom Lead Workflow",
      description: "Custom AI workflow for Lead Desk operations.",
      updatedAt: new Date().toISOString(),
      nodes: [
        { id: "trigger", type: "input", label: "Lead Trigger", x: 80, y: 180 },
        {
          id: "ai_step",
          type: "llm",
          label: "AI Analysis",
          x: 390,
          y: 180,
          model: "gemini-4-hydrogen",
          thinkingLevel: "low",
          promptTemplate:
            "Research {{lead.company}} ({{lead.domain}}) and propose an outreach angle for {{lead.name}} ({{lead.role}}). Context: {{lead.notes}}",
        },
        {
          id: "save_out",
          type: "output",
          label: "Update Lead Dossier",
          x: 700,
          y: 180,
          targetStage: "Qualified",
          outputTarget: "both",
        },
      ],
      edges: [
        { id: "ec1", source: "trigger", target: "ai_step", sourceHandle: "default" },
        { id: "ec2", source: "ai_step", target: "save_out", sourceHandle: "default" },
      ],
    };
    onCreateWorkflow(created);
    setSelectedNodeId("ai_step");
  };

  const insertVariable = (token: string) => {
    if (!selectedNode) return;
    if (selectedNode.type === "transform") {
      updateSelectedNode({
        transformTemplate: `${selectedNode.transformTemplate || ""}${token}`,
      });
    } else {
      updateSelectedNode({
        promptTemplate: `${selectedNode.promptTemplate || ""}${token}`,
      });
    }
  };

  if (!workflow) return null;

  return (
    <div className="flex h-[calc(100vh-57px)] bg-slate-50 overflow-hidden">
      {/* Left Sidebar: Workflows, AI Generator & Node Palette */}
      <aside className="w-64 border-r border-slate-200 bg-white flex flex-col min-h-0 shrink-0">
        <div className="p-4 border-b border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-900">
              Saved Workflows
            </span>
            <button
              onClick={handleCreateBlankWorkflow}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {workflows.map((wf) => (
              <div
                key={wf.id}
                className={`group flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                  wf.id === workflow.id
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
                onClick={() => {
                  onSelectWorkflow(wf.id);
                  setSelectedNodeId(wf.nodes[0]?.id ?? null);
                }}
              >
                <span className="truncate">{wf.name}</span>
                {workflows.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteWorkflow(wf.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 p-0.5"
                    title="Delete workflow"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* AI Workflow Builder */}
        <form
          onSubmit={handleGenerateWorkflow}
          className="p-4 border-b border-slate-200 space-y-2.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Wand2 className="w-3.5 h-3.5 text-blue-600" />
            Generate Flow from Goal
          </div>
          <textarea
            rows={3}
            value={aiGoal}
            onChange={(e) => setAiGoal(e.target.value)}
            placeholder="e.g., Inspect prospect URL, check if fintech, draft executive outreach..."
            className="w-full text-xs border border-slate-200 rounded-md p-2 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
          />
          {genError && <p className="text-xs text-rose-600">{genError}</p>}
          <button
            type="submit"
            disabled={isGenerating || !aiGoal.trim()}
            className="w-full py-1.5 px-3 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            {isGenerating ? "Designing Graph..." : "Generate Workflow"}
          </button>
        </form>

        {/* Node Palette */}
        <div className="p-4 flex-1 overflow-y-auto">
          <span className="text-xs font-semibold text-slate-900 block mb-2.5">
            Add Step to Canvas
          </span>
          <div className="space-y-1.5">
            {NODE_CATALOG.map((item) => (
              <button
                key={item.type}
                onClick={() => handleAddNode(item.type)}
                className="w-full text-left px-3 py-2 border border-slate-200 rounded-lg hover:border-blue-600 hover:bg-blue-50/40 transition-colors flex items-center gap-2.5"
              >
                {getNodeIcon(item.type)}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Center: Interactive Node Graph Canvas */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {/* Canvas Toolbar */}
        <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-4 shrink-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <input
              type="text"
              value={workflow.name}
              onChange={(e) =>
                onUpdateWorkflow({
                  ...workflow,
                  name: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="text-sm font-semibold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-600 rounded px-2 py-1 focus:outline-none min-w-48"
            />
            <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
              {workflow.nodes.length} steps · {workflow.edges.length} links
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500 whitespace-nowrap">Test Lead:</span>
              <select
                value={testLeadId}
                onChange={(e) => onSelectTestLead(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-slate-800 max-w-44"
              >
                {leads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name} ({lead.company})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setStudioViewMode("simple")}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  studioViewMode === "simple"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Simple Steps
              </button>
              <button
                type="button"
                onClick={() => setStudioViewMode("canvas")}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  studioViewMode === "canvas"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Visual Graph
              </button>
            </div>

            {studioViewMode === "canvas" && (
              <>
                <button
                  onClick={handleAutoLayout}
                  className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  Auto-Layout
                </button>

                <div className="flex items-center border border-slate-200 rounded-md bg-white">
                  <button
                    onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(1)))}
                    className="p-1 text-slate-600 hover:text-slate-900"
                    title="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-mono tabular-nums text-slate-600">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(1)))}
                    className="p-1 text-slate-600 hover:text-slate-900"
                    title="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            <button
              disabled={isRunning || !testLeadId}
              onClick={() => {
                setInspectorTab("output");
                onRunWorkflow(testLeadId, workflow.id);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {isRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isRunning ? "Running..." : "Test Run"}
            </button>
          </div>
        </div>

        {/* Simple Steps View or Interactive Graph Surface */}
        {studioViewMode === "simple" ? (
          <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
            <div className="max-w-2xl mx-auto space-y-3">
              <div className="pb-2">
                <p className="text-xs text-slate-600">
                  {workflow.description ||
                    "Click any step below to customize its instructions or inspect its output."}
                </p>
              </div>
              {workflow.nodes.map((node, index) => {
                const isSelected = selectedNodeId === node.id;
                const stepState =
                  latestRun?.workflowId === workflow.id
                    ? latestRun.steps[node.id]
                    : undefined;
                const outgoing = workflow.edges.filter(
                  (e) => e.source === node.id
                );

                return (
                  <div key={node.id} className="space-y-2">
                    <div
                      onClick={() => {
                        setSelectedNodeId(node.id);
                        setSelectedEdgeId(null);
                      }}
                      className={`bg-white border rounded-lg p-4 cursor-pointer transition-colors ${
                        isSelected
                          ? "border-blue-600 ring-2 ring-blue-600/15"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="text-xs font-mono tabular-nums text-slate-400 pt-0.5 shrink-0">
                            {String(index + 1).padStart(2, "0")}.
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {getNodeIcon(node.type)}
                              <h4 className="text-sm font-semibold text-slate-900 truncate">
                                {node.label}
                              </h4>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              {getNodeTypeTitle(node.type)}
                              {node.model
                                ? ` · ${node.model.replace("gemini-", "")}`
                                : ""}
                              {node.useGoogleSearch ? " · Google Search" : ""}
                              {node.useUrlContext ? " · URL Context" : ""}
                              {outgoing.length > 0
                                ? ` · Connects to ${outgoing
                                    .map((e) => {
                                      const t = workflow.nodes.find(
                                        (n) => n.id === e.target
                                      );
                                      const prefix =
                                        e.sourceHandle === "true"
                                          ? "If True: "
                                          : e.sourceHandle === "false"
                                          ? "If False: "
                                          : "";
                                      return `${prefix}${t?.label || e.target}`;
                                    })
                                    .join(", ")}`
                                : ""}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-xs">
                          {stepState ? (
                            <span
                              className={`inline-flex items-center gap-1.5 font-medium ${
                                stepState.status === "completed"
                                  ? "text-emerald-700"
                                  : stepState.status === "running"
                                  ? "text-blue-600"
                                  : stepState.status === "error"
                                  ? "text-rose-600"
                                  : "text-slate-400"
                              }`}
                            >
                              {stepState.status === "running" && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              )}
                              {stepState.status === "completed" && (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              {stepState.status === "error" && (
                                <AlertCircle className="w-3.5 h-3.5" />
                              )}
                              {stepState.status === "skipped" && (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              {stepState.status === "completed"
                                ? "Done"
                                : stepState.status === "running"
                                ? "Running"
                                : stepState.status === "error"
                                ? "Failed"
                                : stepState.status === "skipped"
                                ? "Skipped"
                                : "Ready"}
                              {stepState.durationMs !== undefined && (
                                <span className="font-mono tabular-nums text-slate-400 ml-1">
                                  {stepState.durationMs}ms
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-400">Ready</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
        <div
          ref={canvasRef}
          data-canvas-bg="true"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          className="flex-1 workflow-grid relative overflow-hidden cursor-grab active:cursor-grabbing select-none"
        >
          <div
            data-canvas-bg="true"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "0 0",
            }}
            className="absolute inset-0"
          >
            {/* SVG Edges Layer */}
            <svg className="overflow-visible absolute inset-0 w-full h-full pointer-events-none">
              {workflow.edges.map((edge) => {
                const src = workflow.nodes.find((n) => n.id === edge.source);
                const tgt = workflow.nodes.find((n) => n.id === edge.target);
                if (!src || !tgt) return null;

                const p1 = getPortPosition(src, edge.sourceHandle || "default");
                const p2 = getPortPosition(tgt, "in");
                const pathD = buildBezierPath(p1.x, p1.y, p2.x, p2.y);
                const midX = (p1.x + p2.x) / 2;
                const midY = (p1.y + p2.y) / 2;
                const isSelected = selectedEdgeId === edge.id;

                const srcStep =
                  latestRun?.workflowId === workflow.id
                    ? latestRun.steps[src.id]
                    : undefined;
                const isBranchActive =
                  srcStep?.status === "completed" &&
                  (src.type !== "condition" ||
                    srcStep.branchTaken === (edge.sourceHandle || "default"));

                return (
                  <g key={edge.id} className="pointer-events-auto">
                    <path
                      d={pathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                      }}
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={
                        isSelected
                          ? "#2563EB"
                          : isBranchActive
                          ? "#16A34A"
                          : "#94A3B8"
                      }
                      strokeWidth={isSelected || isBranchActive ? 2.25 : 1.75}
                    />
                    {edge.sourceHandle === "true" || edge.sourceHandle === "false" ? (
                      <text
                        x={p1.x + 14}
                        y={p1.y - 6}
                        className="text-[10px] font-mono fill-slate-500"
                      >
                        {edge.sourceHandle === "true" ? "True" : "False"}
                      </text>
                    ) : null}
                    {isSelected && (
                      <g
                        transform={`translate(${midX}, ${midY})`}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteEdge(edge.id);
                        }}
                      >
                        <circle r={10} fill="#FFFFFF" stroke="#DC2626" strokeWidth={1.5} />
                        <text
                          textAnchor="middle"
                          dy="0.35em"
                          className="text-xs font-bold fill-rose-600"
                        >
                          ×
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {connectingFrom && (
                <path
                  d={buildBezierPath(
                    getPortPosition(
                      workflow.nodes.find((n) => n.id === connectingFrom.nodeId)!,
                      connectingFrom.handle
                    ).x,
                    getPortPosition(
                      workflow.nodes.find((n) => n.id === connectingFrom.nodeId)!,
                      connectingFrom.handle
                    ).y,
                    connectingFrom.mouseX,
                    connectingFrom.mouseY
                  )}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
            </svg>

            {/* Nodes Layer */}
            {workflow.nodes.map((node) => {
              const isSelected = selectedNodeId === node.id;
              const stepState =
                latestRun?.workflowId === workflow.id
                  ? latestRun.steps[node.id]
                  : undefined;

              return (
                <div
                  key={node.id}
                  onPointerDown={(e) => handleNodePointerDown(e, node)}
                  style={{
                    left: node.x,
                    top: node.y,
                    width: NODE_WIDTH,
                    height: NODE_HEIGHT,
                  }}
                  className={`absolute bg-white rounded-lg border transition-shadow cursor-move flex flex-col justify-between p-3.5 ${
                    isSelected
                      ? "border-blue-600 ring-2 ring-blue-600/15 shadow-sm"
                      : "border-slate-200 hover:border-slate-300 shadow-xs"
                  }`}
                >
                  {/* Input Port */}
                  {node.type !== "input" && (
                    <button
                      type="button"
                      title="Connect input"
                      onPointerUp={(e) => completeConnection(e, node.id)}
                      className="absolute -left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-slate-400 hover:border-blue-600 hover:scale-110 transition-transform"
                    />
                  )}

                  {/* Output Port(s) */}
                  {node.type === "condition" ? (
                    <>
                      <button
                        type="button"
                        title="Drag from True branch"
                        onPointerDown={(e) => startConnection(e, node, "true")}
                        className="absolute -right-2 top-[34%] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-emerald-600 hover:scale-110 transition-transform"
                      />
                      <button
                        type="button"
                        title="Drag from False branch"
                        onPointerDown={(e) => startConnection(e, node, "false")}
                        className="absolute -right-2 top-[72%] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-amber-600 hover:scale-110 transition-transform"
                      />
                    </>
                  ) : node.type !== "output" ? (
                    <button
                      type="button"
                      title="Drag to connect next step"
                      onPointerDown={(e) => startConnection(e, node, "default")}
                      className="absolute -right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-slate-400 hover:border-blue-600 hover:scale-110 transition-transform"
                    />
                  ) : null}

                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {getNodeIcon(node.type)}
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {node.label}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">
                      {node.id}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-500 truncate">
                    {getNodeTypeTitle(node.type)}
                    {node.model ? ` · ${node.model.replace("gemini-", "")}` : ""}
                    {node.useGoogleSearch ? " · Search" : ""}
                    {node.useUrlContext ? " · URL" : ""}
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                    {stepState ? (
                      <>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            stepState.status === "completed"
                              ? "text-emerald-700"
                              : stepState.status === "running"
                              ? "text-blue-600"
                              : stepState.status === "error"
                              ? "text-rose-600"
                              : "text-slate-400"
                          }`}
                        >
                          {stepState.status === "running" && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {stepState.status === "completed" && (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          {stepState.status === "error" && (
                            <AlertCircle className="w-3 h-3" />
                          )}
                          {stepState.status === "skipped" && (
                            <ChevronRight className="w-3 h-3" />
                          )}
                          {stepState.status === "completed"
                            ? "Completed"
                            : stepState.status === "running"
                            ? "Running"
                            : stepState.status === "error"
                            ? "Failed"
                            : stepState.status === "skipped"
                            ? "Skipped"
                            : "Ready"}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {stepState.durationMs !== undefined
                            ? `${stepState.durationMs}ms`
                            : ""}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-400">
                        {node.type === "condition"
                          ? "Branches: True / False"
                          : "Ready"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="absolute bottom-3 left-4 bg-white/90 border border-slate-200 rounded-md px-3 py-1.5 text-[11px] text-slate-500 pointer-events-none">
            Drag nodes to position · Drag right port to left port to connect · Click a link to delete
          </div>
        </div>
        )}
      </div>

      {/* Right Sidebar: Step Configurator & Output Inspector */}
      <aside className="w-[390px] border-l border-slate-200 bg-white flex flex-col min-h-0 shrink-0">
        {selectedNode ? (
          <>
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {getNodeIcon(selectedNode.type)}
                <h3 className="text-sm font-semibold text-slate-900 truncate">
                  {selectedNode.label}
                </h3>
              </div>
              {selectedNode.type !== "input" && (
                <button
                  onClick={() => handleDeleteNode(selectedNode.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100"
                  title="Delete step"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-4 shrink-0">
              <button
                onClick={() => setInspectorTab("config")}
                className={`pb-2.5 text-xs font-medium border-b-2 transition-colors ${
                  inspectorTab === "config"
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                Configure Step
              </button>
              <button
                onClick={() => setInspectorTab("output")}
                className={`pb-2.5 text-xs font-medium border-b-2 transition-colors ${
                  inspectorTab === "output"
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                Step Output
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {inspectorTab === "config" ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Step Name
                      </label>
                      <input
                        type="text"
                        value={selectedNode.label}
                        onChange={(e) =>
                          updateSelectedNode({ label: e.target.value })
                        }
                        className="w-full text-xs border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Step ID (Variable)
                      </label>
                      <input
                        type="text"
                        disabled
                        value={selectedNode.id}
                        className="w-full text-xs font-mono bg-slate-50 text-slate-500 border border-slate-200 rounded-md px-2.5 py-1.5"
                      />
                    </div>
                  </div>

                  {selectedNode.type === "input" && (
                    <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <p className="font-medium text-slate-900">
                        Lead Desk Trigger Payload
                      </p>
                      <p>
                        Automatically injects the selected lead&apos;s fields into downstream steps:
                      </p>
                      <div className="font-mono text-[11px] text-slate-700 space-y-1">
                        <div>{"{{lead.name}}"} · {"{{lead.role}}"}</div>
                        <div>{"{{lead.company}}"} · {"{{lead.domain}}"}</div>
                        <div>{"{{lead.email}}"} · {"{{lead.source}}"}</div>
                        <div>{"{{lead.notes}}"}</div>
                      </div>
                    </div>
                  )}

                  {(selectedNode.type === "llm" || selectedNode.type === "extract") && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Gemini Model
                          </label>
                          <select
                            value={selectedNode.model || "gemini-4-hydrogen"}
                            onChange={(e) =>
                              updateSelectedNode({
                                model: e.target.value as
                                  | "gemini-4-hydrogen"
                                  | "gemini-3.5-flash-lite",
                              })
                            }
                            className="w-full text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                          >
                            <option value="gemini-4-hydrogen">
                              gemini-4-hydrogen
                            </option>
                            <option value="gemini-3.5-flash-lite">
                              gemini-3.5-flash-lite
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Thinking Depth
                          </label>
                          <select
                            value={selectedNode.thinkingLevel || "low"}
                            onChange={(e) =>
                              updateSelectedNode({
                                thinkingLevel: e.target.value as
                                  | "low"
                                  | "medium"
                                  | "high",
                              })
                            }
                            className="w-full text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                          >
                            <option value="low">Low (Fastest)</option>
                            <option value="medium">Medium</option>
                            <option value="high">High (Deep)</option>
                          </select>
                        </div>
                      </div>

                      {selectedNode.type === "llm" && (
                        <div className="flex items-center gap-4 py-2 border-y border-slate-100">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedNode.useGoogleSearch)}
                              onChange={(e) =>
                                updateSelectedNode({
                                  useGoogleSearch: e.target.checked,
                                })
                              }
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <Search className="w-3.5 h-3.5 text-slate-500" />
                            Google Search
                          </label>
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedNode.useUrlContext)}
                              onChange={(e) =>
                                updateSelectedNode({
                                  useUrlContext: e.target.checked,
                                })
                              }
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <Globe className="w-3.5 h-3.5 text-slate-500" />
                            URL Context
                          </label>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          System Instruction
                        </label>
                        <textarea
                          rows={2}
                          value={selectedNode.systemInstruction || ""}
                          onChange={(e) =>
                            updateSelectedNode({
                              systemInstruction: e.target.value,
                            })
                          }
                          className="w-full text-xs border border-slate-200 rounded-md p-2 focus:outline-none focus:border-blue-600"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-600">
                            Prompt Template
                          </label>
                          <span className="text-[11px] text-slate-400">
                            Click variable to insert
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 mb-2">
                          {[
                            { label: "+ Lead Name", tok: "{{lead.name}}" },
                            { label: "+ Company", tok: "{{lead.company}}" },
                            { label: "+ Domain", tok: "{{lead.domain}}" },
                            { label: "+ Notes", tok: "{{lead.notes}}" },
                            ...workflow.nodes
                              .filter(
                                (n) =>
                                  n.id !== selectedNode.id && n.type !== "output"
                              )
                              .map((n) => ({
                                label: `+ ${n.label}`,
                                tok: `{{${n.id}}}`,
                              })),
                          ].map((item) => (
                            <button
                              key={item.tok}
                              type="button"
                              onClick={() => insertVariable(item.tok)}
                              className="px-2 py-0.5 text-[11px] bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded border border-slate-200"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={6}
                          value={selectedNode.promptTemplate || ""}
                          onChange={(e) =>
                            updateSelectedNode({
                              promptTemplate: e.target.value,
                            })
                          }
                          className="w-full text-xs font-mono border border-slate-200 rounded-md p-2.5 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </>
                  )}

                  {selectedNode.type === "extract" && (
                    <div className="border-t border-slate-200 pt-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-900">
                          JSON Schema Fields
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const fields: SchemaField[] = [
                              ...(selectedNode.schemaFields ?? []),
                              { name: "newField", type: "string", description: "" },
                            ];
                            updateSelectedNode({ schemaFields: fields });
                          }}
                          className="text-xs font-medium text-blue-600 hover:text-blue-700"
                        >
                          + Add Field
                        </button>
                      </div>
                      <div className="space-y-2">
                        {(selectedNode.schemaFields ?? []).map((field, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-[1fr_92px_24px] gap-1.5 items-center"
                          >
                            <input
                              type="text"
                              value={field.name}
                              onChange={(e) => {
                                const next = [...(selectedNode.schemaFields ?? [])];
                                next[idx] = { ...field, name: e.target.value };
                                updateSelectedNode({ schemaFields: next });
                              }}
                              placeholder="fieldName"
                              className="text-xs font-mono border border-slate-200 rounded px-2 py-1"
                            />
                            <select
                              value={field.type}
                              onChange={(e) => {
                                const next = [...(selectedNode.schemaFields ?? [])];
                                next[idx] = {
                                  ...field,
                                  type: e.target.value as SchemaFieldType,
                                };
                                updateSelectedNode({ schemaFields: next });
                              }}
                              className="text-xs border border-slate-200 rounded px-1.5 py-1 bg-white"
                            >
                              <option value="string">string</option>
                              <option value="number">number</option>
                              <option value="boolean">boolean</option>
                              <option value="array">array</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                const next = (selectedNode.schemaFields ?? []).filter(
                                  (_, i) => i !== idx
                                );
                                updateSelectedNode({ schemaFields: next });
                              }}
                              className="text-slate-400 hover:text-rose-600 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedNode.type === "condition" && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Evaluation Mode
                        </label>
                        <select
                          value={selectedNode.conditionMode || "ai"}
                          onChange={(e) =>
                            updateSelectedNode({
                              conditionMode: e.target.value as "ai" | "rule",
                            })
                          }
                          className="w-full text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
                        >
                          <option value="rule">Deterministic Field Rule</option>
                          <option value="ai">AI Decision Check</option>
                        </select>
                      </div>
                      {selectedNode.conditionMode === "rule" ? (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Variable Path (e.g. extract_icp.icpScore)
                            </label>
                            <input
                              type="text"
                              value={selectedNode.ruleField || ""}
                              onChange={(e) =>
                                updateSelectedNode({ ruleField: e.target.value })
                              }
                              className="w-full text-xs font-mono border border-slate-200 rounded-md px-2.5 py-1.5"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={selectedNode.ruleOperator || "gte"}
                              onChange={(e) =>
                                updateSelectedNode({
                                  ruleOperator: e.target.value as
                                    | "contains"
                                    | "equals"
                                    | "gte"
                                    | "lte",
                                })
                              }
                              className="text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                            >
                              <option value="gte">&gt;= (Number)</option>
                              <option value="lte">&lt;= (Number)</option>
                              <option value="contains">Contains</option>
                              <option value="equals">Equals</option>
                            </select>
                            <input
                              type="text"
                              value={selectedNode.ruleValue || ""}
                              onChange={(e) =>
                                updateSelectedNode({ ruleValue: e.target.value })
                              }
                              placeholder="Target value"
                              className="text-xs font-mono border border-slate-200 rounded-md px-2.5 py-1.5"
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            AI Routing Condition
                          </label>
                          <textarea
                            rows={3}
                            value={selectedNode.conditionCriteria || ""}
                            onChange={(e) =>
                              updateSelectedNode({
                                conditionCriteria: e.target.value,
                              })
                            }
                            className="w-full text-xs border border-slate-200 rounded-md p-2"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {selectedNode.type === "transform" && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Output Template
                      </label>
                      <textarea
                        rows={7}
                        value={selectedNode.transformTemplate || ""}
                        onChange={(e) =>
                          updateSelectedNode({
                            transformTemplate: e.target.value,
                          })
                        }
                        className="w-full text-xs font-mono border border-slate-200 rounded-md p-2.5"
                      />
                    </div>
                  )}

                  {selectedNode.type === "output" && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Update Lead Stage To
                        </label>
                        <select
                          value={selectedNode.targetStage || "Qualified"}
                          onChange={(e) =>
                            updateSelectedNode({
                              targetStage: e.target.value as LeadStage,
                            })
                          }
                          className="w-full text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
                        >
                          <option value="Qualified">Qualified</option>
                          <option value="Contacted">Contacted</option>
                          <option value="Nurture">Nurture</option>
                          <option value="New">New</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Save Upstream Text As
                        </label>
                        <select
                          value={selectedNode.outputTarget || "both"}
                          onChange={(e) =>
                            updateSelectedNode({
                              outputTarget: e.target.value as
                                | "draftOutreach"
                                | "aiSummary"
                                | "both",
                            })
                          }
                          className="w-full text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
                        >
                          <option value="both">Outreach Draft &amp; Summary</option>
                          <option value="draftOutreach">Outreach Draft Only</option>
                          <option value="aiSummary">AI Summary Only</option>
                        </select>
                      </div>
                    </div>
                  )}
                </>
              ) : selectedStepResult ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-200">
                    <span className="font-medium text-slate-900">
                      Status: {selectedStepResult.status}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {selectedStepResult.durationMs !== undefined
                        ? `${selectedStepResult.durationMs}ms`
                        : ""}
                    </span>
                  </div>

                  {selectedStepResult.inputRendered && (
                    <div>
                      <span className="text-xs font-medium text-slate-500 block mb-1">
                        Rendered Input
                      </span>
                      <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-md p-2.5 whitespace-pre-wrap max-h-40 overflow-y-auto text-slate-700">
                        {selectedStepResult.inputRendered}
                      </pre>
                    </div>
                  )}

                  <div>
                    <span className="text-xs font-medium text-slate-500 block mb-1">
                      Step Output
                    </span>
                    <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-md p-2.5 whitespace-pre-wrap max-h-64 overflow-y-auto text-slate-900">
                      {selectedStepResult.outputText || "No output yet."}
                    </pre>
                  </div>

                  {selectedStepResult.sources &&
                    selectedStepResult.sources.length > 0 && (
                      <div>
                        <span className="text-xs font-medium text-slate-500 block mb-1">
                          Grounded Citations
                        </span>
                        <ul className="space-y-1">
                          {selectedStepResult.sources.map((src) => (
                            <li key={src.url}>
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 truncate max-w-full"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                  {src.title || src.url}
                                </span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-6 text-center">
                  Click <span className="font-medium text-slate-900">Test Run</span>{" "}
                  above to execute this workflow on a lead and inspect live step output here.
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500 text-xs">
            <Link2 className="w-6 h-6 text-slate-300 mb-2" />
            Select a step on the canvas to configure its prompt, model, or schema, or inspect execution output.
          </div>
        )}
      </aside>
    </div>
  );
}
