import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Check your Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

type AllowedModel = "gemini-4-hydrogen" | "gemini-3.5-flash-lite";

function resolveModel(requested?: string): AllowedModel {
  if (requested === "gemini-3.5-flash-lite") {
    return "gemini-3.5-flash-lite";
  }
  return "gemini-4-hydrogen";
}

function resolveThinkingLevel(
  model: AllowedModel,
  requested?: string
): "low" | "medium" | "high" | undefined {
  if (!requested) return undefined;
  if (requested === "low" || requested === "medium" || requested === "high") {
    return requested;
  }
  if (requested === "minimal" && model === "gemini-3.5-flash-lite") {
    return "low";
  }
  return undefined;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("ECONNRESET");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastError;
}

interface SourceCitation {
  url: string;
  title?: string;
}

function extractCitationsAndThoughts(interaction: {
  steps?: Array<Record<string, unknown>>;
}): { sources: SourceCitation[]; thoughtSummary: string } {
  const sourcesMap = new Map<string, SourceCitation>();
  const thoughtParts: string[] = [];

  for (const step of interaction.steps ?? []) {
    if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block.type === "text" && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann.type === "url_citation" && typeof ann.url === "string") {
              sourcesMap.set(ann.url, {
                url: ann.url,
                title: typeof ann.title === "string" ? ann.title : undefined,
              });
            }
          }
        }
      }
    } else if (step.type === "thought" && Array.isArray(step.summary)) {
      const text = (step.summary as Array<Record<string, unknown>>)
        .filter((c) => c.type === "text" && typeof c.text === "string")
        .map((c) => String(c.text))
        .join("");
      if (text.trim()) {
        thoughtParts.push(text.trim());
      }
    }
  }

  return {
    sources: Array.from(sourcesMap.values()),
    thoughtSummary: thoughtParts.join("\n\n"),
  };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("GEMINI_API_KEY")) {
    return { status: 400, message: raw };
  }
  if (raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message:
        "Gemini API key was rejected or lacks permission. Please verify your key in Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message:
        "Rate limit reached on the Gemini API. Wait a moment and retry, or check quota in Settings > Secrets.",
    };
  }
  return { status: 500, message: raw || "Unexpected Gemini API error." };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post("/api/workflow/execute-step", async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const {
        nodeType,
        model: requestedModel,
        prompt,
        systemInstruction,
        thinkingLevel: requestedThinking,
        useGoogleSearch,
        useUrlContext,
        schemaFields,
        conditionCriteria,
      } = req.body ?? {};

      if (typeof prompt !== "string" || !prompt.trim()) {
        res.status(400).json({ error: "Step prompt is required." });
        return;
      }

      const ai = getAiClient();
      const model = resolveModel(requestedModel);
      const thinkingLevel = resolveThinkingLevel(model, requestedThinking);

      if (nodeType === "extract") {
        const fields: Array<{
          name: string;
          type: "string" | "number" | "boolean" | "array";
          description?: string;
        }> = Array.isArray(schemaFields) && schemaFields.length > 0
          ? schemaFields
          : [
              { name: "icpScore", type: "number", description: "Fit score 1 to 100" },
              { name: "priorityTier", type: "string", description: "High, Medium, or Low" },
              { name: "summary", type: "string", description: "Concise qualification summary" },
              { name: "nextAction", type: "string", description: "Recommended next step" },
            ];

        const properties: Record<string, Record<string, unknown>> = {};
        const required: string[] = [];

        for (const field of fields) {
          const cleanName = String(field.name || "").trim();
          if (!cleanName) continue;
          required.push(cleanName);
          if (field.type === "array") {
            properties[cleanName] = {
              type: "array",
              items: { type: "string" },
              description: field.description || cleanName,
            };
          } else {
            properties[cleanName] = {
              type: field.type === "number" || field.type === "boolean" ? field.type : "string",
              description: field.description || cleanName,
            };
          }
        }

        if (Object.keys(properties).length === 0) {
          properties.summary = { type: "string", description: "Extracted summary" };
          required.push("summary");
        }

        const interaction = await withRetry(() =>
          ai.interactions.create({
            model,
            input: prompt,
            system_instruction:
              typeof systemInstruction === "string" && systemInstruction.trim()
                ? systemInstruction
                : "Extract accurate structured fields from the provided lead context. Return valid JSON only.",
            ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties,
                required,
              },
            },
            store: false,
          })
        );

        const rawJson = interaction.output_text?.trim() || "{}";
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          parsed = { raw: rawJson };
        }

        const { sources, thoughtSummary } = extractCitationsAndThoughts(
          interaction as unknown as { steps?: Array<Record<string, unknown>> }
        );

        res.json({
          outputText: JSON.stringify(parsed, null, 2),
          structuredOutput: parsed,
          sources,
          thoughtSummary,
          durationMs: Date.now() - startedAt,
          modelUsed: model,
        });
        return;
      }

      if (nodeType === "condition") {
        const criteria =
          typeof conditionCriteria === "string" && conditionCriteria.trim()
            ? conditionCriteria
            : "Is this lead qualified as high priority?";

        const interaction = await withRetry(() =>
          ai.interactions.create({
            model: requestedModel ? model : "gemini-3.5-flash-lite",
            input: `Evaluate the following condition against the lead data.\n\nCondition: ${criteria}\n\nData:\n${prompt}`,
            system_instruction:
              "You are a deterministic workflow router. Decide whether the condition is true or false and give a concise one-sentence reason.",
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  decision: {
                    type: "boolean",
                    description: "True if condition is met, false otherwise.",
                  },
                  reason: {
                    type: "string",
                    description: "Brief explanation of the routing decision.",
                  },
                },
                required: ["decision", "reason"],
              },
            },
            store: false,
          })
        );

        const rawJson = interaction.output_text?.trim() || '{"decision":false,"reason":"No response"}';
        let parsed: { decision: boolean; reason: string } = {
          decision: false,
          reason: "Could not parse decision.",
        };
        try {
          const obj = JSON.parse(rawJson);
          parsed = {
            decision: Boolean(obj.decision),
            reason: typeof obj.reason === "string" ? obj.reason : String(obj.decision),
          };
        } catch {
          parsed = { decision: false, reason: rawJson };
        }

        res.json({
          outputText: `${parsed.decision ? "TRUE" : "FALSE"} — ${parsed.reason}`,
          structuredOutput: parsed,
          sources: [],
          thoughtSummary: "",
          durationMs: Date.now() - startedAt,
          modelUsed: requestedModel ? model : "gemini-3.5-flash-lite",
        });
        return;
      }

      // Default: "llm" prompt/research node
      const tools: Array<{ type: "google_search" } | { type: "url_context" }> = [];
      if (useGoogleSearch) {
        tools.push({ type: "google_search" });
      }
      if (useUrlContext) {
        tools.push({ type: "url_context" });
      }

      const interaction = await withRetry(() =>
        ai.interactions.create({
          model,
          input: prompt,
          ...(typeof systemInstruction === "string" && systemInstruction.trim()
            ? { system_instruction: systemInstruction }
            : {}),
          ...(tools.length > 0 ? { tools } : {}),
          ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
          store: false,
        })
      );

      const { sources, thoughtSummary } = extractCitationsAndThoughts(
        interaction as unknown as { steps?: Array<Record<string, unknown>> }
      );

      res.json({
        outputText: interaction.output_text ?? "",
        structuredOutput: null,
        sources,
        thoughtSummary,
        durationMs: Date.now() - startedAt,
        modelUsed: model,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/workflow/generate", async (req: Request, res: Response) => {
    try {
      const { goal } = req.body ?? {};
      if (typeof goal !== "string" || !goal.trim()) {
        res.status(400).json({ error: "Workflow goal description is required." });
        return;
      }

      const ai = getAiClient();

      const systemPrompt = `You design Lead Desk AI workflows as directed acyclic graphs.
Available node types:
- "input": Lead Trigger node (always 1 at the start, id "trigger"). Outputs lead context variables {{lead.name}}, {{lead.company}}, {{lead.domain}}, {{lead.role}}, {{lead.email}}, {{lead.source}}, {{lead.notes}}.
- "llm": AI Research or Writing node. Can enable useGoogleSearch or useUrlContext. Reference upstream steps with {{node_id}}.
- "extract": Structured JSON extraction node. Define schemaFields (name, type: "string"|"number"|"boolean"|"array", description).
- "condition": Routing node with conditionMode "ai" and conditionCriteria. Outgoing edges MUST use sourceHandle "true" or "false".
- "output": Final Lead Action / Artifact node that saves drafted copy & updates lead dossier.

Layout nodes left-to-right cleanly on a canvas (x starting at 80, stepping +320 per column; y around 160, or 60 / 280 for condition branches). Keep 4 to 6 nodes total. Ensure every edge connects valid node IDs.`;

      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: `Create a practical Lead Desk AI workflow for this goal:\n${goal}`,
          system_instruction: systemPrompt,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                name: { type: "string", description: "Short workflow title" },
                description: { type: "string", description: "One-line workflow summary" },
                nodes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      type: { type: "string" },
                      label: { type: "string" },
                      x: { type: "number" },
                      y: { type: "number" },
                      model: { type: "string" },
                      systemInstruction: { type: "string" },
                      promptTemplate: { type: "string" },
                      useGoogleSearch: { type: "boolean" },
                      useUrlContext: { type: "boolean" },
                      conditionCriteria: { type: "string" },
                      schemaFields: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            name: { type: "string" },
                            type: { type: "string" },
                            description: { type: "string" },
                          },
                          required: ["name", "type"],
                        },
                      },
                    },
                    required: ["id", "type", "label", "x", "y"],
                  },
                },
                edges: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      source: { type: "string" },
                      target: { type: "string" },
                      sourceHandle: { type: "string" },
                    },
                    required: ["id", "source", "target"],
                  },
                },
              },
              required: ["name", "description", "nodes", "edges"],
            },
          },
          store: false,
        })
      );

      const raw = interaction.output_text?.trim() || "{}";
      const workflow = JSON.parse(raw);
      res.json({ workflow });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/leads/parse", async (req: Request, res: Response) => {
    try {
      const { rawText } = req.body ?? {};
      if (typeof rawText !== "string" || !rawText.trim()) {
        res.status(400).json({ error: "Raw inquiry text is required." });
        return;
      }

      const ai = getAiClient();
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: "gemini-3.5-flash-lite",
          input: `Extract structured B2B sales lead details from the following inbound message or note:\n\n${rawText}`,
          system_instruction:
            "Parse the contact's name, email, company, domain, role/title, source channel, and clean summary notes. Infer domain from email if missing. Return empty string if unknown.",
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                name: { type: "string" },
                email: { type: "string" },
                company: { type: "string" },
                domain: { type: "string" },
                role: { type: "string" },
                source: { type: "string" },
                notes: { type: "string" },
              },
              required: ["name", "email", "company", "domain", "role", "source", "notes"],
            },
          },
          store: false,
        })
      );

      const parsed = JSON.parse(interaction.output_text?.trim() || "{}");
      res.json({ lead: parsed });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Cadence Lead Desk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
