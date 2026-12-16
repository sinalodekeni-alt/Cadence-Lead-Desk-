import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  History,
  Loader2,
} from "lucide-react";
import type { WorkflowRun } from "../types/workflow";

interface RunHistoryViewProps {
  runs: WorkflowRun[];
  onClearHistory: () => void;
}

export default function RunHistoryView({
  runs,
  onClearHistory,
}: RunHistoryViewProps) {
  const [expandedRunId, setExpandedRunId] = useState<string | null>(
    runs[0]?.id ?? null
  );

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Workflow Execution History
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Audit trail of AI enrichment, qualification, and outreach runs across your Lead Desk.
          </p>
        </div>
        {runs.length > 0 && (
          <button
            onClick={onClearHistory}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md bg-white hover:bg-slate-50"
          >
            Clear History
          </button>
        )}
      </div>

      {runs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 mt-6 text-center">
          <History className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-slate-900">
            No workflow runs recorded yet
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Run a workflow on any lead from the Lead Desk or Workflow Studio to inspect step traces here.
          </p>
        </div>
      ) : (
        <div className="mt-6 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {runs.map((run) => {
            const isExpanded = expandedRunId === run.id;
            const steps = Object.values(run.steps);

            return (
              <div key={run.id}>
                <button
                  onClick={() =>
                    setExpandedRunId(isExpanded ? null : run.id)
                  }
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    {run.status === "completed" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : run.status === "running" ? (
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {run.workflowName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        Lead: {run.leadName} · {run.leadCompany}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 shrink-0 text-xs">
                    <span className="text-slate-500 font-mono tabular-nums">
                      {steps.filter((s) => s.status === "completed").length} /{" "}
                      {steps.length} steps
                    </span>
                    <span className="text-slate-600 font-mono tabular-nums">
                      {run.totalDurationMs
                        ? `${(run.totalDurationMs / 1000).toFixed(2)}s`
                        : "Running"}
                    </span>
                    <span className="text-slate-400 font-mono tabular-nums flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {new Date(run.startedAt).toLocaleTimeString()}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-5 pb-5 pt-2 bg-slate-50 border-t border-slate-200 space-y-3">
                    {steps.map((step) => (
                      <div
                        key={step.nodeId}
                        className="bg-white border border-slate-200 rounded-md p-3.5"
                      >
                        <div className="flex items-center justify-between text-xs mb-2">
                          <span className="font-semibold text-slate-900">
                            {step.nodeLabel}{" "}
                            <span className="font-normal text-slate-400">
                              · {step.status}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {step.modelUsed ? `${step.modelUsed} · ` : ""}
                            {step.durationMs !== undefined
                              ? `${step.durationMs}ms`
                              : ""}
                          </span>
                        </div>
                        {step.outputText && (
                          <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-48 overflow-y-auto">
                            {step.outputText}
                          </pre>
                        )}
                        {step.sources && step.sources.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap gap-3">
                            {step.sources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {src.title || src.url}
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
