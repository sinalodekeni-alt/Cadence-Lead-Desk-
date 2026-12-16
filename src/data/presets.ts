import type { Lead, Workflow } from "../types/workflow";

export const INITIAL_LEADS: Lead[] = [
  {
    id: "lead_1",
    name: "Elena Rostova",
    email: "elena@northstarrobotics.io",
    company: "Northstar Robotics",
    domain: "northstarrobotics.io",
    role: "VP of Operations",
    source: "Inbound Demo",
    stage: "New",
    owner: "Maya Chen",
    notes:
      "Looking to automate warehouse exception triage across 14 fulfillment sites. Currently evaluating AI workflow orchestration with human-in-the-loop signoff. Timeline: Q1 rollout.",
    createdAt: "2026-12-15T14:20:00Z",
  },
  {
    id: "lead_2",
    name: "Marcus Vance",
    email: "m.vance@stripe.com",
    company: "Stripe",
    domain: "stripe.com",
    role: "Head of Partner Enablement",
    source: "Pricing Inquiry",
    stage: "Qualified",
    owner: "David Okafor",
    notes:
      "Requested enterprise security overview and custom SLA pricing for a 45-person partner operations desk handling inbound co-sell referrals.",
    createdAt: "2026-12-14T18:05:00Z",
    icpScore: 91,
    priorityTier: "High",
    aiSummary:
      "Enterprise fintech leader seeking workflow routing for a 45-seat partner operations team. Strong enterprise intent signals and security review stage.",
    nextAction: "Send enterprise SLA sheet and book technical architecture call.",
    lastWorkflowName: "Inbound Lead Qualifier & Outreach",
    lastRunAt: "2026-12-14T18:12:00Z",
  },
  {
    id: "lead_3",
    name: "Clara Lindqvist",
    email: "clara@nordicfreight.se",
    company: "Nordic Freight Systems",
    domain: "nordicfreight.se",
    role: "Digital Transformation Lead",
    source: "Webinar",
    stage: "New",
    owner: "Maya Chen",
    notes:
      "Attended our RevOps automation session. Mentioned manual customs document routing takes 3 hours daily across Gothenburg and Oslo desks.",
    createdAt: "2026-12-15T09:40:00Z",
  },
  {
    id: "lead_4",
    name: "Devon Brooks",
    email: "devon@fieldnotecoffee.co",
    company: "Fieldnote Coffee Roasters",
    domain: "fieldnotecoffee.co",
    role: "Founder",
    source: "Contact Form",
    stage: "Nurture",
    owner: "Unassigned",
    notes:
      "Small 6-person specialty roaster asking if we have a free self-serve plan for managing wholesale cafe inquiries.",
    createdAt: "2026-12-13T11:15:00Z",
    icpScore: 38,
    priorityTier: "Low",
    aiSummary:
      "Small B2B/wholesale team below enterprise seat threshold; looking for free self-serve tier.",
    nextAction: "Enroll in self-serve product updates sequence.",
    lastWorkflowName: "Inbound Lead Qualifier & Outreach",
    lastRunAt: "2026-12-13T11:18:00Z",
  },
  {
    id: "lead_5",
    name: "Kenji Takahashi",
    email: "ktakahashi@vercel.com",
    company: "Vercel",
    domain: "vercel.com",
    role: "Director of Solutions Engineering",
    source: "Partner Referral",
    stage: "New",
    owner: "David Okafor",
    notes:
      "Referred by cloud partner team. Wants to test automated technical lead qualification and domain enrichment before routing to Solutions Engineers.",
    createdAt: "2026-12-16T01:30:00Z",
  },
];

export const INITIAL_WORKFLOWS: Workflow[] = [
  {
    id: "wf_qualifier",
    name: "Inbound Lead Qualifier & Outreach",
    description:
      "Researches the lead's company via Google Search, extracts structured ICP fit fields, routes priority, and drafts a tailored outreach email.",
    updatedAt: "2026-12-16T00:00:00Z",
    nodes: [
      {
        id: "trigger",
        type: "input",
        label: "Lead Trigger",
        x: 60,
        y: 190,
      },
      {
        id: "research",
        type: "llm",
        label: "Company Research",
        x: 340,
        y: 190,
        model: "gemini-4-hydrogen",
        thinkingLevel: "low",
        useGoogleSearch: true,
        useUrlContext: false,
        systemInstruction:
          "You are a B2B revenue intelligence analyst. Research the prospect's company concisely and accurately.",
        promptTemplate:
          "Research {{lead.company}} ({{lead.domain}}). Summarize what they do, approximate company scale, recent product or hiring news, and how {{lead.role}} ({{lead.name}}) likely evaluates workflow automation given this inquiry:\n\n{{lead.notes}}",
      },
      {
        id: "extract_icp",
        type: "extract",
        label: "ICP Score & Extract",
        x: 640,
        y: 190,
        model: "gemini-3.5-flash-lite",
        systemInstruction:
          "Evaluate B2B ICP fit for an AI workflow and lead operations platform. Be realistic and objective.",
        promptTemplate:
          "Lead: {{lead.name}}, {{lead.role}} at {{lead.company}} ({{lead.domain}})\nSource: {{lead.source}}\nInquiry: {{lead.notes}}\n\nCompany Research:\n{{research}}",
        schemaFields: [
          { name: "icpScore", type: "number", description: "Fit score from 0 to 100" },
          { name: "priorityTier", type: "string", description: "High, Medium, or Low" },
          { name: "summary", type: "string", description: "Two-sentence qualification brief" },
          { name: "nextAction", type: "string", description: "Specific next step for the rep" },
        ],
      },
      {
        id: "route_priority",
        type: "condition",
        label: "High Fit Router",
        x: 940,
        y: 190,
        conditionMode: "rule",
        ruleField: "extract_icp.icpScore",
        ruleOperator: "gte",
        ruleValue: "70",
        conditionCriteria: "Is the lead's ICP score 70 or higher with clear enterprise intent?",
      },
      {
        id: "draft_exec",
        type: "llm",
        label: "Executive Follow-Up",
        x: 1240,
        y: 70,
        model: "gemini-4-hydrogen",
        thinkingLevel: "low",
        systemInstruction:
          "Write crisp, consultative B2B outbound emails under 140 words. Zero fluff or generic hype.",
        promptTemplate:
          "Draft a personalized follow-up email to {{lead.name}} ({{lead.role}} at {{lead.company}}).\n\nReference their specific note: {{lead.notes}}\nUse this company context: {{research}}\nQualification summary: {{extract_icp.summary}}\n\nInclude a clear subject line and propose a 20-minute working session.",
      },
      {
        id: "draft_nurture",
        type: "llm",
        label: "Self-Serve Nurture",
        x: 1240,
        y: 320,
        model: "gemini-3.5-flash-lite",
        systemInstruction:
          "Write helpful, warm, concise replies directing smaller teams to self-serve resources.",
        promptTemplate:
          "Draft a polite, helpful reply to {{lead.name}} at {{lead.company}} thanking them for reaching out ({{lead.notes}}), sharing a quick-start guide, and keeping the door open if team volume grows.",
      },
      {
        id: "save_dossier",
        type: "output",
        label: "Update Lead Dossier",
        x: 1550,
        y: 190,
        targetStage: "Qualified",
        outputTarget: "both",
      },
    ],
    edges: [
      { id: "e1", source: "trigger", target: "research", sourceHandle: "default" },
      { id: "e2", source: "research", target: "extract_icp", sourceHandle: "default" },
      { id: "e3", source: "extract_icp", target: "route_priority", sourceHandle: "default" },
      { id: "e4", source: "route_priority", target: "draft_exec", sourceHandle: "true" },
      { id: "e5", source: "route_priority", target: "draft_nurture", sourceHandle: "false" },
      { id: "e6", source: "draft_exec", target: "save_dossier", sourceHandle: "default" },
      { id: "e7", source: "draft_nurture", target: "save_dossier", sourceHandle: "default" },
    ],
  },
  {
    id: "wf_battlecard",
    name: "Account Intelligence Brief",
    description:
      "Inspects the prospect's domain using URL Context and Google Search to assemble a pre-call briefing for the account executive.",
    updatedAt: "2026-12-16T00:00:00Z",
    nodes: [
      {
        id: "trigger",
        type: "input",
        label: "Lead Trigger",
        x: 80,
        y: 180,
      },
      {
        id: "site_scan",
        type: "llm",
        label: "Read Company Domain",
        x: 390,
        y: 180,
        model: "gemini-4-hydrogen",
        thinkingLevel: "low",
        useUrlContext: true,
        useGoogleSearch: true,
        systemInstruction:
          "Analyze the target company website and search results to brief an enterprise account executive.",
        promptTemplate:
          "Inspect https://{{lead.domain}} and search recent updates for {{lead.company}}. Extract core products, target buyers, operational bottlenecks relevant to {{lead.role}}, and 3 sharp discovery questions tailored to: {{lead.notes}}",
      },
      {
        id: "brief_extract",
        type: "extract",
        label: "Extract Account Signals",
        x: 710,
        y: 180,
        model: "gemini-3.5-flash-lite",
        promptTemplate:
          "Summarize the account intelligence for {{lead.company}} into structured fields:\n\n{{site_scan}}",
        schemaFields: [
          { name: "icpScore", type: "number", description: "Account readiness 0-100" },
          { name: "priorityTier", type: "string", description: "High, Medium, or Low" },
          { name: "summary", type: "string", description: "Executive pre-call summary" },
          { name: "nextAction", type: "string", description: "Top discovery angle for the call" },
        ],
      },
      {
        id: "format_brief",
        type: "transform",
        label: "Format Call Sheet",
        x: 1020,
        y: 180,
        transformTemplate:
          "PRE-CALL BRIEF: {{lead.company}} ({{lead.name}}, {{lead.role}})\n\nPriority: {{brief_extract.priorityTier}} (Score: {{brief_extract.icpScore}})\nNext Angle: {{brief_extract.nextAction}}\n\nIntelligence:\n{{site_scan}}",
      },
      {
        id: "output",
        type: "output",
        label: "Save to Lead",
        x: 1320,
        y: 180,
        targetStage: "Qualified",
        outputTarget: "aiSummary",
      },
    ],
    edges: [
      { id: "eb1", source: "trigger", target: "site_scan", sourceHandle: "default" },
      { id: "eb2", source: "site_scan", target: "brief_extract", sourceHandle: "default" },
      { id: "eb3", source: "brief_extract", target: "format_brief", sourceHandle: "default" },
      { id: "eb4", source: "format_brief", target: "output", sourceHandle: "default" },
    ],
  },
  {
    id: "wf_fast_triage",
    name: "Fast Inbound Triage",
    description:
      "Low-latency classification of incoming inquiries using Gemini Flash Lite to assign urgency and draft an immediate acknowledgment.",
    updatedAt: "2026-12-16T00:00:00Z",
    nodes: [
      {
        id: "trigger",
        type: "input",
        label: "Lead Trigger",
        x: 80,
        y: 180,
      },
      {
        id: "classify",
        type: "extract",
        label: "Classify Urgency",
        x: 410,
        y: 180,
        model: "gemini-3.5-flash-lite",
        promptTemplate:
          "Classify this inbound lead:\nName: {{lead.name}} ({{lead.role}})\nCompany: {{lead.company}}\nChannel: {{lead.source}}\nNotes: {{lead.notes}}",
        schemaFields: [
          { name: "icpScore", type: "number", description: "Urgency & fit 0-100" },
          { name: "priorityTier", type: "string", description: "High, Medium, or Low" },
          { name: "summary", type: "string", description: "One-sentence triage verdict" },
          { name: "nextAction", type: "string", description: "Immediate routing action" },
        ],
      },
      {
        id: "quick_reply",
        type: "llm",
        label: "Draft Quick Reply",
        x: 740,
        y: 180,
        model: "gemini-3.5-flash-lite",
        systemInstruction: "Write a crisp 4-sentence acknowledgment email.",
        promptTemplate:
          "Write a concise reply to {{lead.name}} at {{lead.company}} acknowledging their inquiry ({{lead.notes}}) and suggesting next steps based on: {{classify.nextAction}}",
      },
      {
        id: "save",
        type: "output",
        label: "Save Triage",
        x: 1060,
        y: 180,
        targetStage: "Contacted",
        outputTarget: "both",
      },
    ],
    edges: [
      { id: "et1", source: "trigger", target: "classify", sourceHandle: "default" },
      { id: "et2", source: "classify", target: "quick_reply", sourceHandle: "default" },
      { id: "et3", source: "quick_reply", target: "save", sourceHandle: "default" },
    ],
  },
];
