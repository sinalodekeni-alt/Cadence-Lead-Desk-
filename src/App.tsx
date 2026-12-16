import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Play, Square, X } from "lucide-react";
import LeadDeskView from "./components/LeadDeskView";
import RunHistoryView from "./components/RunHistoryView";
import WorkflowCanvasView from "./components/WorkflowCanvasView";
import { INITIAL_LEADS, INITIAL_WORKFLOWS } from "./data/presets";
import type {
  Lead,
  Workflow,
  WorkflowRun,
  WorkspaceSettings,
} from "./types/workflow";
import { executeWorkflowOnLead } from "./utils/workflowEngine";

type ActiveTab = "desk" | "studio" | "history";

const STORAGE_KEYS = {
  leads: "cadence_lead_desk_leads_v1",
  workflows: "cadence_lead_desk_workflows_v1",
  runs: "cadence_lead_desk_runs_v1",
  settings: "cadence_lead_desk_settings_v1",
};

const DEFAULT_SETTINGS: WorkspaceSettings = {
  companyName: "Cadence AI",
  productPitch:
    "AI workflow automation and inbound lead operations platform for B2B revenue teams.",
  idealCustomer:
    "Mid-market and enterprise operations, RevOps, or sales teams with 10+ seats handling recurring inbound inquiries.",
  defaultOwner: "Maya Chen",
  emailSignOff: "Best,\nMaya Chen",
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("desk");

  const [leads, setLeads] = useState<Lead[]>(() =>
    loadFromStorage(STORAGE_KEYS.leads, INITIAL_LEADS)
  );
  const [workflows, setWorkflows] = useState<Workflow[]>(() =>
    loadFromStorage(STORAGE_KEYS.workflows, INITIAL_WORKFLOWS)
  );
  const [runs, setRuns] = useState<WorkflowRun[]>(() =>
    loadFromStorage(STORAGE_KEYS.runs, [])
  );
  const [workspaceSettings, setWorkspaceSettings] =
    useState<WorkspaceSettings>(() =>
      loadFromStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
    );

  const [activeWorkflowId, setActiveWorkflowId] = useState<string>(
    () => workflows[0]?.id ?? INITIAL_WORKFLOWS[0].id
  );
  const [testLeadId, setTestLeadId] = useState<string>(
    () => leads[0]?.id ?? INITIAL_LEADS[0].id
  );

  const [isRunning, setIsRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<WorkflowRun | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.leads, JSON.stringify(leads));
    } catch {
      // Ignore storage quota errors
    }
  }, [leads]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.workflows, JSON.stringify(workflows));
    } catch {
      // Ignore storage quota errors
    }
  }, [workflows]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.runs, JSON.stringify(runs.slice(0, 40)));
    } catch {
      // Ignore storage quota errors
    }
  }, [runs]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.settings,
        JSON.stringify(workspaceSettings)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [workspaceSettings]);

  const handleAddLead = (leadInput: Omit<Lead, "id" | "createdAt">): Lead => {
    const created: Lead = {
      ...leadInput,
      id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setLeads((prev) => [created, ...prev]);
    return created;
  };

  const handleUpdateLead = (leadId: string, patch: Partial<Lead>) => {
    setLeads((prev) =>
      prev.map((lead) => (lead.id === leadId ? { ...lead, ...patch } : lead))
    );
  };

  const handleDeleteLead = (leadId: string) => {
    setLeads((prev) => prev.filter((l) => l.id !== leadId));
  };

  const handleUpdateWorkflow = (updated: Workflow) => {
    setWorkflows((prev) =>
      prev.map((wf) => (wf.id === updated.id ? updated : wf))
    );
  };

  const handleCreateWorkflow = (created: Workflow) => {
    setWorkflows((prev) => [created, ...prev]);
    setActiveWorkflowId(created.id);
  };

  const handleDeleteWorkflow = (id: string) => {
    setWorkflows((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (activeWorkflowId === id && next.length > 0) {
        setActiveWorkflowId(next[0].id);
      }
      return next;
    });
  };

  const handleRunWorkflowOnLeads = async (
    leadIds: string[],
    workflowId: string
  ) => {
    const workflow = workflows.find((w) => w.id === workflowId);
    if (!workflow || leadIds.length === 0 || isRunning) return;

    setRunError(null);
    setIsRunning(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      for (const leadId of leadIds) {
        if (controller.signal.aborted) break;
        const targetLead = leads.find((l) => l.id === leadId);
        if (!targetLead) continue;

        const completedRun = await executeWorkflowOnLead(workflow, targetLead, {
          signal: controller.signal,
          workspaceSettings,
          onRunUpdate: (updatedRun) => {
            setActiveRun(updatedRun);
          },
          onLeadPatch: (id, patch) => {
            handleUpdateLead(id, patch);
          },
        });

        setRuns((prev) => [
          completedRun,
          ...prev.filter((r) => r.id !== completedRun.id),
        ]);

        if (completedRun.status === "failed") {
          const errStep = Object.values(completedRun.steps).find(
            (s) => s.status === "error"
          );
          if (errStep?.error) {
            setRunError(errStep.error);
          }
          break;
        }
      }
    } catch (err: unknown) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopRun = () => {
    abortControllerRef.current?.abort();
    setIsRunning(false);
  };

  const handlePrimaryHeaderAction = () => {
    if (isRunning) {
      handleStopRun();
      return;
    }
    const targetLead =
      activeTab === "studio"
        ? leads.find((l) => l.id === testLeadId) ?? leads[0]
        : leads.find((l) => !l.lastRunAt) ?? leads[0];
    if (targetLead && activeWorkflowId) {
      handleRunWorkflowOnLeads([targetLead.id], activeWorkflowId);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="h-[57px] bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0 z-20">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab("desk")}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Cadence Lead Desk
        </button>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("desk")}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "desk"
                ? "border-blue-600 text-slate-900"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            Lead Desk
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("studio")}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "studio"
                ? "border-blue-600 text-slate-900"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            Workflow Studio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "history"
                ? "border-blue-600 text-slate-900"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            Run History
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={leads.length === 0}
            onClick={handlePrimaryHeaderAction}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              isRunning
                ? "bg-rose-600 hover:bg-rose-700 text-white"
                : "bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            }`}
          >
            {isRunning ? (
              <>
                <Square className="w-3.5 h-3.5" />
                Stop Run
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Run Next Lead
              </>
            )}
          </button>
        </div>
      </header>

      {/* Error Alert Banner if Gemini execution fails */}
      {runError && (
        <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{runError}</span>
          </div>
          <button
            onClick={() => setRunError(null)}
            className="text-rose-600 hover:text-rose-800 p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Tab View */}
      <main className="flex-1 min-h-0">
        {activeTab === "desk" && (
          <LeadDeskView
            leads={leads}
            workflows={workflows}
            activeWorkflowId={activeWorkflowId}
            onSelectWorkflow={setActiveWorkflowId}
            onRunWorkflowOnLeads={handleRunWorkflowOnLeads}
            isRunning={isRunning}
            activeRun={activeRun}
            onAddLead={handleAddLead}
            onUpdateLead={handleUpdateLead}
            onDeleteLead={handleDeleteLead}
            onOpenWorkflowStudio={(wfId, leadId) => {
              setActiveWorkflowId(wfId);
              if (leadId) setTestLeadId(leadId);
              setActiveTab("studio");
            }}
            workspaceSettings={workspaceSettings}
            onUpdateWorkspaceSettings={setWorkspaceSettings}
          />
        )}

        {activeTab === "studio" && (
          <WorkflowCanvasView
            workflows={workflows}
            activeWorkflowId={activeWorkflowId}
            onSelectWorkflow={setActiveWorkflowId}
            onUpdateWorkflow={handleUpdateWorkflow}
            onCreateWorkflow={handleCreateWorkflow}
            onDeleteWorkflow={handleDeleteWorkflow}
            leads={leads}
            testLeadId={testLeadId}
            onSelectTestLead={setTestLeadId}
            onRunWorkflow={(leadId, wfId) =>
              handleRunWorkflowOnLeads([leadId], wfId)
            }
            isRunning={isRunning}
            latestRun={activeRun ?? runs[0] ?? null}
          />
        )}

        {activeTab === "history" && (
          <RunHistoryView
            runs={runs}
            onClearHistory={() => {
              setRuns([]);
              setActiveRun(null);
            }}
          />
        )}
      </main>

      {isRunning && !activeRun && (
        <div className="fixed bottom-4 right-4 bg-white border border-slate-200 shadow-md rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          Starting workflow execution...
        </div>
      )}
    </div>
  );
}
