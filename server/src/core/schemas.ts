// Every structured thing the factory reads or an agent returns is validated here.
// The same zod schemas become JSON Schema for the SDK's structured output (M2).
import { z } from "zod";

const PhaseLimits = z.object({
  maxTurns: z.number().int().positive(),
  maxBudgetUsd: z.number().positive(),
});

export const ProfileSchema = z.object({
  name: z.string().min(1),
  version: z.number().int().positive(),
  description: z.string().default(""),
  models: z.object({
    foreman: z.string(),
    builder: z.string(),
    repairer: z.string(),
    reviewer: z.string(),
    summarizer: z.string(),
    foremanFallback: z.string().optional(),
  }),
  limits: z.object({
    repairAttempts: z.number().int().min(0).max(10),
    questionRounds: z.number().int().min(0).max(10),
    runBudgetUsd: z.number().positive(),
    phases: z.object({
      foreman: PhaseLimits,
      builder: PhaseLimits,
      repairer: PhaseLimits,
      reviewer: PhaseLimits,
      summarizer: PhaseLimits,
    }),
  }),
  checks: z
    .array(
      z.object({
        name: z.string().min(1),
        cmd: z.string().min(1),
        timeoutSec: z.number().int().positive().default(300),
      }),
    )
    .min(1),
  // Extra environment for checks only (e.g. PYTHONDONTWRITEBYTECODE=1 so a fast edit can
  // never be masked by stale bytecode). Names matching secret patterns are refused.
  checkEnv: z
    .record(z.string().regex(/^[A-Z][A-Z0-9_]*$/), z.string())
    .refine((env) => !Object.keys(env).some((k) => /TOKEN|SECRET|PASSWORD|CREDENTIAL|API_?KEY/i.test(k)), {
      message: "checkEnv must not carry secrets",
    })
    .default({}),
  diffGuard: z
    .object({
      lockedPaths: z.array(z.string()).default([]),
      testPaths: z.array(z.string()).default([]),
      forbiddenAddedPatterns: z.array(z.string()).default([]),
    })
    .default({ lockedPaths: [], testPaths: [], forbiddenAddedPatterns: [] }),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const PlanSchema = z.object({
  title: z.string().min(3).max(120),
  summary: z.string(),
  acceptanceCriteria: z.array(z.string().min(3)).min(1).max(12),
  filesLikelyTouched: z.array(z.string()).default([]),
  outOfScope: z.array(z.string()).default([]),
});
export type Plan = z.infer<typeof PlanSchema>;

export const ForemanOutputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("questions"), questions: z.array(z.string().min(3)).min(1).max(5) }),
  z.object({ kind: z.literal("plan"), plan: PlanSchema }),
]);
export type ForemanOutput = z.infer<typeof ForemanOutputSchema>;

export const ReviewSchema = z.object({
  verdict: z.enum(["pass", "block"]),
  findings: z
    .array(
      z.object({
        criterion: z.number().int().min(0).describe("0-based index into acceptanceCriteria"),
        severity: z.enum(["blocking", "note"]),
        detail: z.string(),
      }),
    )
    .default([]),
});
export type Review = z.infer<typeof ReviewSchema>;
