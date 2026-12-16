import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  MailCheck,
  Play,
  Plus,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Workflow as WorkflowIcon,
  X,
  XCircle,
} from "lucide-react";
import type {
  Lead,
  LeadStage,
  Workflow,
  WorkflowRun,
  WorkspaceSettings,
} from "../types/workflow";

interface LeadDeskViewProps {
  leads: Lead[];
  workflows: Workflow[];
  activeWorkflowId: string;
  onSelectWorkflow: (id: string) => void;
  onRunWorkflowOnLeads: (leadIds: string[], workflowId: string) => Promise<void>;
  isRunning: boolean;
  activeRun: WorkflowRun | null;
  onAddLead: (lead: Omit<Lead, "id" | "createdAt">) => Lead;
  onUpdateLead: (leadId: string, patch: Partial<Lead>) => void;
  onDeleteLead: (leadId: string) => void;
  onOpenWorkflowStudio: (workflowId: string, testLeadId?: string) => void;
  workspaceSettings: WorkspaceSettings;
  onUpdateWorkspaceSettings: (settings: WorkspaceSettings) => void;
}

const STAGES: Array<LeadStage | "All"> = [
  "All",
  "New",
  "Qualified",
  "Contacted",
  "Nurture",
];

function StageLabel({ stage }: { stage: LeadStage }) {
  switch (stage) {
    case "Qualified":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          Qualified
        </span>
      );
    case "Contacted":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
          <MailCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          Contacted
        </span>
      );
    case "Nurture":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Layers className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          Nurture
        </span>
      );
    case "Disqualified":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          Disqualified
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          New
        </span>
      );
  }
}

export default function LeadDeskView({
  leads,
  workflows,
  activeWorkflowId,
  onSelectWorkflow,
  onRunWorkflowOnLeads,
  isRunning,
  activeRun,
  onAddLead,
  onUpdateLead,
  onDeleteLead,
  onOpenWorkflowStudio,
  workspaceSettings,
  onUpdateWorkspaceSettings,
}: LeadDeskViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<LeadStage | "All">("All");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedLeadId, setFocusedLeadId] = useState<string | null>(
    leads[0]?.id ?? null
  );
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem("cadence_hide_guide_v1") !== "true";
    } catch {
      return true;
    }
  });
  const [addMode, setAddMode] = useState<"parse" | "manual">("parse");
  const [rawInquiry, setRawInquiry] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const [settingsDraft, setSettingsDraft] = useState<WorkspaceSettings>(
    workspaceSettings
  );

  const [formState, setFormState] = useState({
    name: "",
    email: "",
    company: "",
    domain: "",
    role: "",
    source: "Inbound Demo",
    owner: workspaceSettings.defaultOwner || "Maya Chen",
    notes: "",
  });

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (stageFilter !== "All" && lead.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.company.toLowerCase().includes(q) ||
        lead.role.toLowerCase().includes(q) ||
        lead.domain.toLowerCase().includes(q) ||
        lead.notes.toLowerCase().includes(q)
      );
    });
  }, [leads, searchQuery, stageFilter]);

  const focusedLead = useMemo(
    () => leads.find((l) => l.id === focusedLeadId) ?? null,
    [leads, focusedLeadId]
  );

  const stats = useMemo(() => {
    const total = leads.length;
    const qualified = leads.filter((l) => l.stage === "Qualified").length;
    const awaitingEnrichment = leads.filter((l) => !l.lastRunAt).length;
    const scoredLeads = leads.filter((l) => typeof l.icpScore === "number");
    const avgScore =
      scoredLeads.length > 0
        ? Math.round(
            scoredLeads.reduce((sum, l) => sum + (l.icpScore ?? 0), 0) /
              scoredLeads.length
          )
        : 0;
    return { total, qualified, awaitingEnrichment, avgScore };
  }, [leads]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredLeads.length && filteredLeads.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredLeads.map((l) => l.id));
    }
  };

  const handleParseRawInquiry = async () => {
    if (!rawInquiry.trim()) return;
    setIsParsing(true);
    setParseError(null);
    try {
      const res = await fetch("/api/leads/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: rawInquiry }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to parse inquiry.");
      }
      const parsed = data.lead || {};
      setFormState((prev) => ({
        ...prev,
        name: parsed.name || prev.name,
        email: parsed.email || prev.email,
        company: parsed.company || prev.company,
        domain: parsed.domain || prev.domain,
        role: parsed.role || prev.role,
        source: parsed.source || prev.source,
        notes: parsed.notes || rawInquiry,
      }));
      setAddMode("manual");
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsParsing(false);
    }
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim() || !formState.company.trim()) return;
    const created = onAddLead({
      name: formState.name.trim(),
      email: formState.email.trim(),
      company: formState.company.trim(),
      domain: formState.domain.trim(),
      role: formState.role.trim() || "Stakeholder",
      source: formState.source.trim() || "Manual",
      stage: "New",
      owner: formState.owner.trim() || "Maya Chen",
      notes: formState.notes.trim(),
    });
    setFocusedLeadId(created.id);
    setShowAddModal(false);
    setRawInquiry("");
    setFormState({
      name: "",
      email: "",
      company: "",
      domain: "",
      role: "",
      source: "Inbound Demo",
      owner: "Maya Chen",
      notes: "",
    });
  };

  const handleCopyDraft = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  };

  const toggleGuide = (next: boolean) => {
    setShowGuide(next);
    try {
      localStorage.setItem("cadence_hide_guide_v1", next ? "false" : "true");
    } catch {
      // Ignore storage error
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Name",
      "Email",
      "Company",
      "Domain",
      "Role",
      "Stage",
      "ICP Score",
      "Priority Tier",
      "Owner",
      "Source",
      "Summary",
      "Next Action",
    ];
    const escapeCell = (val: unknown) => {
      const str = String(val ?? "").replace(/"/g, '""');
      return `"${str}"`;
    };
    const rows = leads.map((l) =>
      [
        l.name,
        l.email,
        l.company,
        l.domain,
        l.role,
        l.stage,
        l.icpScore ?? "",
        l.priorityTier ?? "",
        l.owner,
        l.source,
        l.aiSummary ?? "",
        l.nextAction ?? "",
      ]
        .map(escapeCell)
        .join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cadence-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activeWorkflow = workflows.find((w) => w.id === activeWorkflowId) ?? workflows[0];
  const sampleNextLead = leads.find((l) => !l.lastRunAt) ?? leads[0];

  return (
    <div className="flex flex-col h-[calc(100vh-57px)] bg-slate-50">
      {/* Summary Metric Strip */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 shrink-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="flex flex-col">
            <span className="text-xs font-medium text-slate-500">Total Leads in Desk</span>
            <span className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {stats.total}
            </span>
          </div>
          <div className="flex flex-col border-l border-slate-200 pl-6">
            <span className="text-xs font-medium text-slate-500">Qualified Pipeline</span>
            <span className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {stats.qualified}
            </span>
          </div>
          <div className="flex flex-col lg:border-l border-slate-200 lg:pl-6">
            <span className="text-xs font-medium text-slate-500">Awaiting AI Enrichment</span>
            <span className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {stats.awaitingEnrichment}
            </span>
          </div>
          <div className="flex flex-col border-l border-slate-200 pl-6">
            <span className="text-xs font-medium text-slate-500">Average ICP Fit Score</span>
            <span className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {stats.avgScore > 0 ? `${stats.avgScore} / 100` : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible 3-Step Quick-Start Walkthrough */}
      {showGuide && (
        <div className="bg-blue-50/70 border-b border-blue-200/80 px-6 py-3.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1">
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900">
                  1. Capture or select a lead
                </span>
                <p className="text-slate-600 mt-0.5">
                  Click any lead row below, or click <span className="font-medium text-slate-900">Add Lead</span> to paste an email and auto-extract fields.
                </p>
              </div>
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900">
                  2. Run an AI workflow
                </span>
                <p className="text-slate-600 mt-0.5">
                  Click <span className="font-medium text-slate-900">Run Flow</span> on any row to research the company, score fit, and draft a tailored reply.
                </p>
              </div>
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900">
                  3. Review &amp; send outreach
                </span>
                <p className="text-slate-600 mt-0.5">
                  Read the qualification brief on the right, copy the drafted email, or customize your pitch in <span className="font-medium text-slate-900">Pitch Setup</span>.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {sampleNextLead && activeWorkflow && (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setFocusedLeadId(sampleNextLead.id);
                    onRunWorkflowOnLeads([sampleNextLead.id], activeWorkflow.id);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  Try on {sampleNextLead.name}
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleGuide(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Desk Toolbar */}
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search leads, companies, notes..."
              className="pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white w-64"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {STAGES.map((stage) => (
              <button
                key={stage}
                onClick={() => setStageFilter(stage)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  stageFilter === stage
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {stage}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="desk-workflow-select" className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Active Workflow:
            </label>
            <select
              id="desk-workflow-select"
              value={activeWorkflow?.id ?? ""}
              onChange={(e) => onSelectWorkflow(e.target.value)}
              className="text-xs font-medium bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-blue-600 max-w-56"
            >
              {workflows.map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name}
                </option>
              ))}
            </select>
            {activeWorkflow && (
              <button
                onClick={() =>
                  onOpenWorkflowStudio(activeWorkflow.id, focusedLead?.id)
                }
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title="Edit this workflow in Studio"
              >
                <WorkflowIcon className="w-3.5 h-3.5" />
                Edit Flow
              </button>
            )}
          </div>

          {selectedIds.length > 0 && (
            <button
              disabled={isRunning || !activeWorkflow}
              onClick={() =>
                activeWorkflow &&
                onRunWorkflowOnLeads(selectedIds, activeWorkflow.id)
              }
              className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Run on {selectedIds.length} Selected
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSettingsDraft(workspaceSettings);
              setShowSetupModal(true);
            }}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            Pitch Setup
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Download leads as CSV"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>

          {!showGuide && (
            <button
              type="button"
              onClick={() => toggleGuide(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Guide
            </button>
          )}

          <button
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Main Split Viewport: Lead Table + Dossier */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: High-Density Lead Queue */}
        <div className="flex-1 overflow-auto bg-white">
          {filteredLeads.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-12 text-center">
              <UserPlus className="w-8 h-8 text-slate-300 mb-3" />
              <h3 className="text-sm font-semibold text-slate-900">
                No matching leads in queue
              </h3>
              <p className="text-sm text-slate-500 mt-1 max-w-sm">
                Adjust your search filter or capture a new inbound inquiry to run AI enrichment and outreach drafting.
              </p>
              <button
                onClick={() => setShowAddModal(true)}
                className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors"
              >
                Add First Lead
              </button>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                <tr className="text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-6 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all leads"
                      checked={
                        filteredLeads.length > 0 &&
                        selectedIds.length === filteredLeads.length
                      }
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                  </th>
                  <th className="py-2.5 px-3">Contact &amp; Company</th>
                  <th className="py-2.5 px-3">Stage</th>
                  <th className="py-2.5 px-3 text-right">ICP Fit</th>
                  <th className="py-2.5 px-3">Owner &amp; Source</th>
                  <th className="py-2.5 px-3">Last Workflow</th>
                  <th className="py-2.5 pl-3 pr-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredLeads.map((lead) => {
                  const isFocused = focusedLead?.id === lead.id;
                  const isChecked = selectedIds.includes(lead.id);
                  const isLeadRunning =
                    isRunning && activeRun?.leadId === lead.id;

                  return (
                    <tr
                      key={lead.id}
                      onClick={() => setFocusedLeadId(lead.id)}
                      className={`cursor-pointer transition-colors ${
                        isFocused
                          ? "bg-blue-50/60"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <td
                        className="py-3 pl-6 pr-2 align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${lead.name}`}
                          checked={isChecked}
                          onChange={() => toggleSelect(lead.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="font-medium text-slate-900">
                          {lead.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate max-w-xs">
                          {lead.role} · {lead.company}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <StageLabel stage={lead.stage} />
                      </td>
                      <td className="py-3 px-3 align-middle text-right font-mono tabular-nums text-xs">
                        {typeof lead.icpScore === "number" ? (
                          <span
                            className={`font-semibold ${
                              lead.icpScore >= 75
                                ? "text-emerald-700"
                                : lead.icpScore >= 50
                                ? "text-amber-700"
                                : "text-slate-600"
                            }`}
                          >
                            {lead.icpScore}
                            {lead.priorityTier ? ` · ${lead.priorityTier}` : ""}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-middle text-xs text-slate-600">
                        <div className="text-slate-800 font-medium">{lead.owner}</div>
                        <div className="text-slate-500">{lead.source}</div>
                      </td>
                      <td className="py-3 px-3 align-middle text-xs text-slate-500">
                        {lead.lastWorkflowName ? (
                          <div>
                            <div className="text-slate-700 truncate max-w-44">
                              {lead.lastWorkflowName}
                            </div>
                            <div className="font-mono tabular-nums text-slate-400">
                              {new Date(lead.lastRunAt || "").toLocaleDateString()}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not processed</span>
                        )}
                      </td>
                      <td
                        className="py-3 pl-3 pr-6 align-middle text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          disabled={isRunning || !activeWorkflow}
                          onClick={() =>
                            activeWorkflow &&
                            onRunWorkflowOnLeads([lead.id], activeWorkflow.id)
                          }
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md disabled:opacity-50 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          {isLeadRunning ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Running
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3" />
                              Run Flow
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Right: Lead Dossier Inspector */}
        {focusedLead && (
          <aside className="w-[460px] xl:w-[500px] border-l border-slate-200 bg-white flex flex-col min-h-0 shrink-0">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>{focusedLead.company}</span>
                  <span aria-hidden="true">·</span>
                  <span>{focusedLead.domain || "No domain"}</span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900 mt-0.5 truncate">
                  {focusedLead.name}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {focusedLead.role} · {focusedLead.email || "No email"}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    onDeleteLead(focusedLead.id);
                    setFocusedLeadId(null);
                  }}
                  title="Delete lead"
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setFocusedLeadId(null)}
                  title="Close dossier"
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Stage & Owner Controls */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Pipeline Stage
                  </label>
                  <select
                    value={focusedLead.stage}
                    onChange={(e) =>
                      onUpdateLead(focusedLead.id, {
                        stage: e.target.value as LeadStage,
                      })
                    }
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-2.5 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                  >
                    <option value="New">New</option>
                    <option value="Qualified">Qualified</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Nurture">Nurture</option>
                    <option value="Disqualified">Disqualified</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Assigned Owner
                  </label>
                  <input
                    type="text"
                    value={focusedLead.owner}
                    onChange={(e) =>
                      onUpdateLead(focusedLead.id, { owner: e.target.value })
                    }
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-2.5 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              {/* Live Workflow Progress if running on this lead */}
              {activeRun && activeRun.leadId === focusedLead.id && (
                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-slate-900">
                      Workflow Execution: {activeRun.workflowName}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {activeRun.totalDurationMs
                        ? `${(activeRun.totalDurationMs / 1000).toFixed(1)}s`
                        : "Running..."}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {Object.values(activeRun.steps).map((step) => (
                      <div
                        key={step.nodeId}
                        className="flex items-center justify-between text-xs py-1 border-b border-slate-200/70 last:border-b-0"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {step.status === "running" && (
                            <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                          )}
                          {step.status === "completed" && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                          {step.status === "error" && (
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          )}
                          {step.status === "skipped" && (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          {step.status === "idle" && (
                            <Clock className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          )}
                          <span
                            className={`truncate ${
                              step.status === "skipped"
                                ? "text-slate-400 line-through"
                                : "text-slate-800 font-medium"
                            }`}
                          >
                            {step.nodeLabel}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0 ml-2">
                          {step.status === "running"
                            ? "Running"
                            : step.status === "skipped"
                            ? "Skipped"
                            : step.status === "error"
                            ? "Failed"
                            : step.durationMs !== undefined
                            ? `${step.durationMs}ms`
                            : "Queued"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Inbound Context */}
              <div>
                <h3 className="text-xs font-semibold text-slate-900 mb-1.5">
                  Inbound Inquiry &amp; Notes
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  {focusedLead.notes || "No inquiry notes captured."}
                </p>
              </div>

              {/* AI Qualification & Intelligence */}
              <div className="border-t border-slate-200 pt-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-slate-900">
                    AI Qualification Dossier
                  </h3>
                  {activeWorkflow && (
                    <button
                      disabled={isRunning}
                      onClick={() =>
                        onRunWorkflowOnLeads([focusedLead.id], activeWorkflow.id)
                      }
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      {focusedLead.lastRunAt ? "Re-run Workflow" : "Run Qualification"}
                    </button>
                  )}
                </div>

                {focusedLead.aiSummary || typeof focusedLead.icpScore === "number" ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4 py-3 border-y border-slate-200">
                      <div>
                        <span className="text-xs text-slate-500">ICP Fit Score</span>
                        <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                          {typeof focusedLead.icpScore === "number"
                            ? `${focusedLead.icpScore} / 100`
                            : "—"}
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500">Priority Tier</span>
                        <div className="text-lg font-semibold text-slate-900 mt-0.5">
                          {focusedLead.priorityTier || "—"}
                        </div>
                      </div>
                    </div>

                    {focusedLead.aiSummary && (
                      <div>
                        <span className="text-xs font-medium text-slate-500">
                          Intelligence Summary
                        </span>
                        <p className="text-sm text-slate-800 leading-relaxed mt-1 whitespace-pre-wrap">
                          {focusedLead.aiSummary}
                        </p>
                      </div>
                    )}

                    {focusedLead.nextAction && (
                      <div>
                        <span className="text-xs font-medium text-slate-500">
                          Recommended Next Action
                        </span>
                        <p className="text-sm font-medium text-slate-900 mt-1">
                          {focusedLead.nextAction}
                        </p>
                      </div>
                    )}

                    {focusedLead.sources && focusedLead.sources.length > 0 && (
                      <div>
                        <span className="text-xs font-medium text-slate-500 block mb-1.5">
                          Grounded Research Sources
                        </span>
                        <ul className="space-y-1">
                          {focusedLead.sources.slice(0, 6).map((src) => (
                            <li key={src.url}>
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 max-w-full truncate"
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
                  <div className="text-sm text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-4">
                    This lead has not been processed by a workflow yet. Click{" "}
                    <span className="font-medium text-slate-800">Run Flow</span>{" "}
                    to enrich the company, score ICP fit, and draft outreach.
                  </div>
                )}
              </div>

              {/* Drafted Outreach Email */}
              {focusedLead.draftOutreach && (
                <div className="border-t border-slate-200 pt-5">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Drafted Outreach
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          handleCopyDraft(focusedLead.draftOutreach || "")
                        }
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                      >
                        {copiedEmail ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                      {focusedLead.stage !== "Contacted" && (
                        <button
                          onClick={() =>
                            onUpdateLead(focusedLead.id, { stage: "Contacted" })
                          }
                          className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                        >
                          Mark Contacted
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                    {focusedLead.draftOutreach}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Capture New Lead
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pt-4">
              <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setAddMode("parse")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    addMode === "parse"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Parse Raw Inquiry (AI)
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode("manual")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    addMode === "manual"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Structured Fields
                </button>
              </div>
            </div>

            {addMode === "parse" ? (
              <div className="p-6 space-y-4">
                <p className="text-xs text-slate-600">
                  Paste an inbound email, LinkedIn DM, or contact form submission. Gemini will extract the contact, company, domain, role, and summary notes.
                </p>
                <textarea
                  rows={6}
                  value={rawInquiry}
                  onChange={(e) => setRawInquiry(e.target.value)}
                  placeholder="Example: Hi team, I'm Jordan Patel, Director of RevOps at Latticework (jordan@latticework.ai). We want to automate inbound lead qualification across 12 reps before January..."
                  className="w-full text-sm border border-slate-200 rounded-lg p-3 focus:outline-none focus:border-blue-600"
                />
                {parseError && (
                  <p className="text-xs text-rose-600">{parseError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isParsing || !rawInquiry.trim()}
                    onClick={handleParseRawInquiry}
                    className="px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    {isParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Extract Lead Fields
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateLead} className="p-6 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      required
                      type="text"
                      value={formState.name}
                      onChange={(e) =>
                        setFormState({ ...formState, name: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Work Email
                    </label>
                    <input
                      type="email"
                      value={formState.email}
                      onChange={(e) =>
                        setFormState({ ...formState, email: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Company *
                    </label>
                    <input
                      required
                      type="text"
                      value={formState.company}
                      onChange={(e) =>
                        setFormState({ ...formState, company: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Company Domain
                    </label>
                    <input
                      type="text"
                      placeholder="company.com"
                      value={formState.domain}
                      onChange={(e) =>
                        setFormState({ ...formState, domain: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Role / Title
                    </label>
                    <input
                      type="text"
                      value={formState.role}
                      onChange={(e) =>
                        setFormState({ ...formState, role: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Source
                    </label>
                    <input
                      type="text"
                      value={formState.source}
                      onChange={(e) =>
                        setFormState({ ...formState, source: e.target.value })
                      }
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Inbound Notes
                  </label>
                  <textarea
                    rows={3}
                    value={formState.notes}
                    onChange={(e) =>
                      setFormState({ ...formState, notes: e.target.value })
                    }
                    className="w-full text-sm border border-slate-200 rounded-md p-2.5 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                  >
                    Save to Lead Desk
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Workspace Pitch & Team Setup Modal */}
      {showSetupModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Workspace Pitch &amp; Team Setup
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every AI workflow automatically uses this context when qualifying leads and writing outreach.
                </p>
              </div>
              <button
                onClick={() => setShowSetupModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateWorkspaceSettings(settingsDraft);
                setShowSetupModal(false);
              }}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Your Company Name
                </label>
                <input
                  type="text"
                  value={settingsDraft.companyName}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      companyName: e.target.value,
                    })
                  }
                  className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  What You Sell (1–2 sentences)
                </label>
                <textarea
                  rows={2}
                  value={settingsDraft.productPitch}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      productPitch: e.target.value,
                    })
                  }
                  className="w-full text-sm border border-slate-200 rounded-md p-2.5 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ideal Customer Profile (Who qualifies?)
                </label>
                <textarea
                  rows={2}
                  value={settingsDraft.idealCustomer}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      idealCustomer: e.target.value,
                    })
                  }
                  className="w-full text-sm border border-slate-200 rounded-md p-2.5 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Default Lead Owner
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.defaultOwner}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultOwner: e.target.value,
                      })
                    }
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email Sign-Off
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.emailSignOff}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        emailSignOff: e.target.value,
                      })
                    }
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSetupModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                >
                  Save Workspace Setup
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
