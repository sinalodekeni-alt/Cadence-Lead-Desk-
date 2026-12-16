export type LeadStage = "New" | "Qualified" | "Contacted" | "Nurture" | "Disqualified";

export interface GroundedSource {
  url: string;
  title?: string;
}

export interface Lead {
  id: string;
  name: string;
  email: string;
  company: string;
  domain: string;
  role: string;
  source: string;
  stage: LeadStage;
  owner: string;
  notes: string;
  createdAt: string;
  icpScore?: number;
  priorityTier?: "High" | "Medium" | "Low";
  aiSummary?: string;
  nextAction?: string;
  draftOutreach?: string;
  enrichedFacts?: Record<string, unknown>;
  sources?: GroundedSource[];
  lastWorkflowName?: string;
  lastRunAt?: string;
}

export type NodeType =
  | "input"
  | "llm"
  | "extract"
  | "condition"
  | "transform"
  | "output";

export type SchemaFieldType = "string" | "number" | "boolean" | "array";

export interface SchemaField {
  name: string;
  type: SchemaFieldType;
  description?: string;
}

export interface WorkflowNode {
  id: string;
  type: NodeType;
  label: string;
  x: number;
  y: number;
  model?: "gemini-4-hydrogen" | "gemini-3.5-flash-lite";
  thinkingLevel?: "low" | "medium" | "high";
  systemInstruction?: string;
  promptTemplate?: string;
  useGoogleSearch?: boolean;
  useUrlContext?: boolean;
  schemaFields?: SchemaField[];
  conditionMode?: "ai" | "rule";
  conditionCriteria?: string;
  ruleField?: string;
  ruleOperator?: "contains" | "equals" | "gte" | "lte";
  ruleValue?: string;
  transformTemplate?: string;
  targetStage?: LeadStage;
  outputTarget?: "draftOutreach" | "aiSummary" | "both";
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: "default" | "true" | "false";
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export type StepStatus = "idle" | "running" | "completed" | "skipped" | "error";

export interface StepExecutionResult {
  nodeId: string;
  nodeLabel: string;
  nodeType: NodeType;
  status: StepStatus;
  inputRendered: string;
  outputText: string;
  structuredOutput?: Record<string, unknown> | null;
  sources?: GroundedSource[];
  thoughtSummary?: string;
  durationMs?: number;
  modelUsed?: string;
  error?: string;
  branchTaken?: "true" | "false";
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  leadId: string;
  leadName: string;
  leadCompany: string;
  status: "running" | "completed" | "failed";
  startedAt: string;
  completedAt?: string;
  totalDurationMs?: number;
  steps: Record<string, StepExecutionResult>;
}

export interface WorkspaceSettings {
  companyName: string;
  productPitch: string;
  idealCustomer: string;
  defaultOwner: string;
  emailSignOff: string;
}

