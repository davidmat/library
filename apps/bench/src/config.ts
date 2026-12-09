/**
 * The `BENCH` variable (docs/test-bench.md): the judge, the voices that read transcribe cases
 * aloud, the budgets and how many cases run at once. Model names live here, never in code.
 */
import { z } from "zod";

const Price = z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() });
const Voice = z.object({ model: z.string().min(1), speaker: z.string().min(1) });

export const BenchConfig = z.object({
  /** The judge (decision 335); its price counts in the run's spend. */
  judge: z.object({ model: z.string().min(1), price: Price }),
  /** Text-to-speech per language; `price` is US dollars per million characters. */
  voices: z.object({ en: Voice, es: Voice, price: z.number().nonnegative() }),
  /** Euros (decision 336). */
  budget: z.object({ monthEur: z.number().positive(), runEur: z.number().positive() }),
  /** Cases run at once in one run. */
  parallel: z.number().int().min(1).max(10),
});
export type BenchConfig = z.infer<typeof BenchConfig>;

export function benchConfig(env: { BENCH: unknown }): BenchConfig {
  const raw = typeof env.BENCH === "string" ? JSON.parse(env.BENCH) : env.BENCH;
  return BenchConfig.parse(raw);
}

export const eurToMicro = (eur: number) => Math.round(eur * 1_000_000);
export const microToEur = (micro: number) => micro / 1_000_000;

/** The month a spend counts in: `YYYY-MM`, UTC. */
export const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);
