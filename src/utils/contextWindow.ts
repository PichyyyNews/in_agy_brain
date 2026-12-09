import { getContextWindow } from "tokenlens";
import { TimelineStep } from "../types";

export function resolveMaxContextTokens(model: string | null | undefined): number {
  if (!model) return 1_000_000;

  const normalized = model.trim().toLowerCase();
  const candidates = [
    model.trim(),
    normalized,
    `google/${normalized}`,
    `anthropic/${normalized}`,
    `openai/${normalized}`,
  ];

  for (const id of candidates) {
    try {
      const cw = getContextWindow(id);
      const max = cw?.totalMax ?? cw?.combinedMax;
      if (typeof max === "number" && max > 0) {
        return max;
      }
    } catch {
      // ignore unknown model id
    }
  }

  // Family fallback for internal / newest model aliases (e.g. gemini-4-hydrogen-medium)
  if (normalized.includes("gemini")) return 1_000_000;
  if (normalized.includes("claude")) return 200_000;
  if (normalized.startsWith("o1") || normalized.startsWith("o3") || normalized.startsWith("o4")) {
    return 200_000;
  }
  if (normalized.includes("gpt-4") || normalized.includes("gpt-5")) return 128_000;

  return 1_000_000;
}

export function stepContextTokens(step: TimelineStep): number {
  const input = step.input_tokens ?? 0;
  const cache = step.cache_read_tokens ?? 0;
  const output = step.output_tokens ?? 0;
  if (input === 0 && cache === 0) return 0;
  return input + cache + output;
}

export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

export interface SessionContextSummary {
  usedTokens: number;
  maxTokens: number;
  percent: number;
  model: string | null;
}

export function computeSessionContext(steps: TimelineStep[]): SessionContextSummary {
  let usedTokens = 0;
  let model: string | null = null;

  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.model && !model) {
      model = step.model;
    }
    const ctx = stepContextTokens(step);
    if (ctx > 0) {
      usedTokens = ctx;
      if (step.model) model = step.model;
      break;
    }
  }

  const maxTokens = resolveMaxContextTokens(model);
  const percent = maxTokens > 0 ? Math.min(100, (usedTokens / maxTokens) * 100) : 0;

  return { usedTokens, maxTokens, percent, model };
}
