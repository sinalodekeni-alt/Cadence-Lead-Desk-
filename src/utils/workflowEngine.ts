import type {
  GroundedSource,
  Lead,
  StepExecutionResult,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowRun,
  WorkspaceSettings,
} from "../types/workflow";

function getValueByPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function interpolateTemplate(
  template: string,
  lead: Lead,
  outputs: Record<string, StepExecutionResult>
): string {
  if (!template) return "";

  const context: Record<string, unknown> = {
    lead: {
      id: lead.id,
      name: lead.name,
      email: lead.email,
      company: lead.company,
      domain: lead.domain,
      role: lead.role,
      source: lead.source,
      stage: lead.stage,
      owner: lead.owner,
      notes: lead.notes,
    },
  };

  for (const [nodeId, step] of Object.entries(outputs)) {
    if (step.structuredOutput && typeof step.structuredOutput === "object") {
      context[nodeId] = {
        ...step.structuredOutput,
        output: step.outputText,
      };
    } else {
      context[nodeId] = step.outputText;
    }
  }

  return template.replace(/\{\{([^}]+)\}\}/g, (_match, rawKey) => {
    const key = String(rawKey).trim();
    if (key in outputs && typeof context[key] === "string") {
      return String(context[key]);
    }
    const val = getValueByPath(context, key);
    if (val === undefined || val === null) {
      if (key in outputs) {
        return outputs[key].outputText;
      }
      return "";
    }
    if (typeof val === "object") {
      return JSON.stringify(val, null, 2);
    }
    return String(val);
  });
}

function evaluateRuleCondition(
  node: WorkflowNode,
  lead: Lead,
  outputs: Record<string, StepExecutionResult>
): { decision: boolean; reason: string } {
  const fieldPath = (node.ruleField || "").trim();
  const op = node.ruleOperator || "contains";
  const targetVal = (node.ruleValue || "").trim();

  const rawResolved = fieldPath
    ? interpolateTemplate(`{{${fieldPath}}}`, lead, outputs)
    : "";

  if (op === "gte" || op === "lte") {
    const leftNum = Number(rawResolved);
    const rightNum = Number(targetVal);
    if (Number.isNaN(leftNum) || Number.isNaN(rightNum)) {
      return {
        decision: false,
        reason: `Numeric comparison failed (${rawResolved || "empty"} vs ${targetVal}).`,
      };
    }
    const decision = op === "gte" ? leftNum >= rightNum : leftNum <= rightNum;
    return {
      decision,
      reason: `${fieldPath} = ${leftNum} ${op === "gte" ? ">=" : "<="} ${rightNum}`,
    };
  }

  if (op === "equals") {
    const decision = rawResolved.trim().toLowerCase() === targetVal.toLowerCase();
    return {
      decision,
      reason: `${fieldPath} ("${rawResolved}") ${decision ? "equals" : "does not equal"} "${targetVal}"`,
    };
  }

  const decision = rawResolved.toLowerCase().includes(targetVal.toLowerCase());
  return {
    decision,
    reason: `${fieldPath} ${decision ? "contains" : "does not contain"} "${targetVal}"`,
  };
}

function buildTopologicalOrder(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
      adj.get(e.source)?.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const queue: WorkflowNode[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      queue.push(n);
    }
  }

  const ordered: WorkflowNode[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    ordered.push(current);
    for (const nextId of adj.get(current.id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) {
        const nextNode = nodeMap.get(nextId);
        if (nextNode) queue.push(nextNode);
      }
    }
  }

  // Fallback for any disconnected/cyclic remainder
  for (const n of nodes) {
    if (!ordered.some((o) => o.id === n.id)) {
      ordered.push(n);
    }
  }
  return ordered;
}

export interface RunWorkflowCallbacks {
  onRunUpdate: (run: WorkflowRun) => void;
  onLeadPatch: (leadId: string, patch: Partial<Lead>) => void;
  signal?: AbortSignal;
  workspaceSettings?: WorkspaceSettings;
}

export async function executeWorkflowOnLead(
  workflow: Workflow,
  lead: Lead,
  callbacks: RunWorkflowCallbacks
): Promise<WorkflowRun> {
  const startedAt = new Date().toISOString();
  const t0 = performance.now();
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const steps: Record<string, StepExecutionResult> = {};
  for (const node of workflow.nodes) {
    steps[node.id] = {
      nodeId: node.id,
      nodeLabel: node.label,
      nodeType: node.type,
      status: "idle",
      inputRendered: "",
      outputText: "",
    };
  }

  const run: WorkflowRun = {
    id: runId,
    workflowId: workflow.id,
    workflowName: workflow.name,
    leadId: lead.id,
    leadName: lead.name,
    leadCompany: lead.company,
    status: "running",
    startedAt,
    steps,
  };

  callbacks.onRunUpdate({ ...run, steps: { ...steps } });

  const orderedNodes = buildTopologicalOrder(workflow.nodes, workflow.edges);
  const incomingEdgesMap = new Map<string, WorkflowEdge[]>();
  for (const e of workflow.edges) {
    const arr = incomingEdgesMap.get(e.target) ?? [];
    arr.push(e);
    incomingEdgesMap.set(e.target, arr);
  }

  const allSources = new Map<string, GroundedSource>();
  const leadPatch: Partial<Lead> = {
    lastWorkflowName: workflow.name,
    lastRunAt: new Date().toISOString(),
  };

  let hasFailed = false;

  for (const node of orderedNodes) {
    if (callbacks.signal?.aborted) {
      hasFailed = true;
      break;
    }

    // Check incoming edges to determine if this node is reachable or skipped by a condition branch
    const incoming = incomingEdgesMap.get(node.id) ?? [];
    if (incoming.length > 0) {
      const anyActiveParent = incoming.some((edge) => {
        const parentStep = steps[edge.source];
        if (!parentStep || parentStep.status !== "completed") return false;
        const parentNode = workflow.nodes.find((n) => n.id === edge.source);
        if (parentNode?.type === "condition") {
          const branch = parentStep.branchTaken ?? "false";
          const handle = edge.sourceHandle || "default";
          if (handle === "true" || handle === "false") {
            return handle === branch;
          }
        }
        return true;
      });

      if (!anyActiveParent) {
        steps[node.id] = {
          ...steps[node.id],
          status: "skipped",
          outputText: "Skipped because upstream condition routed to the alternate branch.",
        };
        callbacks.onRunUpdate({ ...run, steps: { ...steps } });
        continue;
      }
    }

    steps[node.id] = {
      ...steps[node.id],
      status: "running",
    };
    callbacks.onRunUpdate({ ...run, steps: { ...steps } });

    const stepStart = performance.now();

    try {
      if (node.type === "input") {
        const summary = [
          `Name: ${lead.name}`,
          `Role: ${lead.role}`,
          `Company: ${lead.company} (${lead.domain})`,
          `Email: ${lead.email}`,
          `Source: ${lead.source}`,
          `Stage: ${lead.stage}`,
          `Notes: ${lead.notes}`,
        ].join("\n");

        steps[node.id] = {
          ...steps[node.id],
          status: "completed",
          inputRendered: summary,
          outputText: summary,
          structuredOutput: { ...lead } as unknown as Record<string, unknown>,
          durationMs: Math.round(performance.now() - stepStart),
        };
      } else if (node.type === "transform") {
        const rendered = interpolateTemplate(
          node.transformTemplate || "",
          lead,
          steps
        );
        steps[node.id] = {
          ...steps[node.id],
          status: "completed",
          inputRendered: node.transformTemplate || "",
          outputText: rendered,
          durationMs: Math.round(performance.now() - stepStart),
        };
      } else if (node.type === "condition" && node.conditionMode === "rule") {
        const { decision, reason } = evaluateRuleCondition(node, lead, steps);
        steps[node.id] = {
          ...steps[node.id],
          status: "completed",
          inputRendered: `${node.ruleField || ""} ${node.ruleOperator || "contains"} ${node.ruleValue || ""}`,
          outputText: `${decision ? "TRUE" : "FALSE"} — ${reason}`,
          structuredOutput: { decision, reason },
          branchTaken: decision ? "true" : "false",
          durationMs: Math.round(performance.now() - stepStart),
        };
      } else if (node.type === "output") {
        // Gather the latest completed upstream LLM or Transform text for draft outreach / summary
        const upstreamCompleted = incoming
          .map((e) => steps[e.source])
          .filter((s) => s && s.status === "completed");

        const latestText =
          upstreamCompleted[upstreamCompleted.length - 1]?.outputText || "";

        if (node.outputTarget === "draftOutreach" || node.outputTarget === "both" || !node.outputTarget) {
          if (latestText) leadPatch.draftOutreach = latestText;
        }
        if (node.outputTarget === "aiSummary" || node.outputTarget === "both") {
          if (!leadPatch.aiSummary && latestText) {
            leadPatch.aiSummary = latestText;
          }
        }
        if (node.targetStage) {
          // Respect low priority nurture routing if extract produced Low priority
          if (leadPatch.priorityTier === "Low" && node.targetStage === "Qualified") {
            leadPatch.stage = "Nurture";
          } else {
            leadPatch.stage = node.targetStage;
          }
        }

        const outSummary = `Lead dossier updated${leadPatch.stage ? ` · Stage -> ${leadPatch.stage}` : ""}${leadPatch.draftOutreach ? " · Outreach draft saved" : ""}`;
        steps[node.id] = {
          ...steps[node.id],
          status: "completed",
          inputRendered: latestText,
          outputText: outSummary,
          durationMs: Math.round(performance.now() - stepStart),
        };
      } else {
        // AI Step: llm, extract, or AI condition
        const defaultPrompt =
          upstreamTextFallback(incoming, steps, lead);
        const renderedPrompt = node.promptTemplate?.trim()
          ? interpolateTemplate(node.promptTemplate, lead, steps)
          : defaultPrompt;

        const wsContext = callbacks.workspaceSettings
          ? `\n\nSender Workspace Context:\n- Company: ${callbacks.workspaceSettings.companyName}\n- Product/Offer: ${callbacks.workspaceSettings.productPitch}\n- Ideal Customer Profile: ${callbacks.workspaceSettings.idealCustomer}\n- Sign-off for emails: ${callbacks.workspaceSettings.emailSignOff}`
          : "";
        const mergedSystemInstruction = `${node.systemInstruction || ""}${wsContext}`.trim();

        const response = await fetch("/api/workflow/execute-step", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: callbacks.signal,
          body: JSON.stringify({
            nodeType: node.type,
            model: node.model || "gemini-4-hydrogen",
            thinkingLevel: node.thinkingLevel,
            systemInstruction: mergedSystemInstruction,
            prompt: renderedPrompt,
            useGoogleSearch: Boolean(node.useGoogleSearch),
            useUrlContext: Boolean(node.useUrlContext),
            schemaFields: node.schemaFields,
            conditionCriteria: node.conditionCriteria,
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || `Step failed (${response.status})`);
        }

        const sources: GroundedSource[] = Array.isArray(data.sources) ? data.sources : [];
        for (const src of sources) {
          allSources.set(src.url, src);
        }

        const structured = data.structuredOutput ?? null;
        let branchTaken: "true" | "false" | undefined;

        if (node.type === "condition" && structured && typeof structured.decision === "boolean") {
          branchTaken = structured.decision ? "true" : "false";
        }

        if (node.type === "extract" && structured && typeof structured === "object") {
          leadPatch.enrichedFacts = {
            ...(leadPatch.enrichedFacts ?? lead.enrichedFacts ?? {}),
            ...structured,
          };
          if (typeof structured.icpScore === "number") {
            leadPatch.icpScore = Math.max(0, Math.min(100, Math.round(structured.icpScore)));
          }
          if (
            structured.priorityTier === "High" ||
            structured.priorityTier === "Medium" ||
            structured.priorityTier === "Low"
          ) {
            leadPatch.priorityTier = structured.priorityTier;
          }
          if (typeof structured.summary === "string" && structured.summary.trim()) {
            leadPatch.aiSummary = structured.summary.trim();
          }
          if (typeof structured.nextAction === "string" && structured.nextAction.trim()) {
            leadPatch.nextAction = structured.nextAction.trim();
          }
        }

        steps[node.id] = {
          ...steps[node.id],
          status: "completed",
          inputRendered: renderedPrompt,
          outputText: data.outputText || "",
          structuredOutput: structured,
          sources,
          thoughtSummary: data.thoughtSummary || "",
          durationMs: data.durationMs ?? Math.round(performance.now() - stepStart),
          modelUsed: data.modelUsed,
          branchTaken,
        };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      steps[node.id] = {
        ...steps[node.id],
        status: "error",
        error: msg,
        outputText: msg,
        durationMs: Math.round(performance.now() - stepStart),
      };
      hasFailed = true;
      callbacks.onRunUpdate({ ...run, steps: { ...steps } });
      break;
    }

    callbacks.onRunUpdate({ ...run, steps: { ...steps } });
  }

  if (allSources.size > 0) {
    leadPatch.sources = Array.from(allSources.values());
  }

  if (!hasFailed) {
    callbacks.onLeadPatch(lead.id, leadPatch);
  }

  const finalRun: WorkflowRun = {
    ...run,
    status: hasFailed ? "failed" : "completed",
    completedAt: new Date().toISOString(),
    totalDurationMs: Math.round(performance.now() - t0),
    steps: { ...steps },
  };
  callbacks.onRunUpdate(finalRun);
  return finalRun;
}

function upstreamTextFallback(
  incoming: WorkflowEdge[],
  steps: Record<string, StepExecutionResult>,
  lead: Lead
): string {
  const parts = incoming
    .map((e) => steps[e.source])
    .filter((s) => s && s.status === "completed" && s.outputText)
    .map((s) => `[${s.nodeLabel}]\n${s.outputText}`);

  if (parts.length > 0) {
    return parts.join("\n\n");
  }

  return `Lead: ${lead.name} (${lead.role}) at ${lead.company} (${lead.domain})\nNotes: ${lead.notes}`;
}
