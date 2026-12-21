export type EffortLevel =
  | 'low'
  | 'medium'
  | 'high'
  | 'extra-high'
  | 'max'
  | 'ultra-max';

export interface EffortLevelConfig {
  id: EffortLevel;
  label: string;
  shortLabel: string;
  multiplier: number;
  multiplierLabel: string;
  description: string;
  maxOutputTokens: number;
  systemHint: string;
}

export const DEFAULT_EFFORT_LEVEL: EffortLevel = 'medium';

export const EFFORT_LEVEL_OPTIONS: EffortLevelConfig[] = [
  {
    id: 'low',
    label: 'Low',
    shortLabel: 'Low',
    multiplier: 0.5,
    multiplierLabel: '0.5x',
    description: 'Fastest · lowest credit use',
    maxOutputTokens: 1024,
    systemHint:
      'Keep your response brief, direct, and concise to minimize token usage while remaining accurate.',
  },
  {
    id: 'medium',
    label: 'Medium',
    shortLabel: 'Med',
    multiplier: 1,
    multiplierLabel: '1x',
    description: 'Balanced speed & credit use',
    maxOutputTokens: 2048,
    systemHint: 'Provide a clear, balanced, well-structured response.',
  },
  {
    id: 'high',
    label: 'High',
    shortLabel: 'High',
    multiplier: 2,
    multiplierLabel: '2x',
    description: 'Deeper reasoning & detail',
    maxOutputTokens: 4096,
    systemHint:
      'Provide a thorough, detailed response with clear reasoning and practical edge cases.',
  },
  {
    id: 'extra-high',
    label: 'Extra High',
    shortLabel: 'X-High',
    multiplier: 3.5,
    multiplierLabel: '3.5x',
    description: 'Extended multi-step analysis',
    maxOutputTokens: 6144,
    systemHint:
      'Perform deep multi-step reasoning. Cover architecture, trade-offs, concrete examples, and subtle pitfalls thoroughly.',
  },
  {
    id: 'max',
    label: 'Max',
    shortLabel: 'Max',
    multiplier: 5,
    multiplierLabel: '5x',
    description: 'Maximum reasoning depth',
    maxOutputTokens: 8192,
    systemHint:
      'Use maximum reasoning depth. Double-check assumptions, explore edge cases carefully, and deliver a complete, polished answer.',
  },
  {
    id: 'ultra-max',
    label: 'Ultra Max',
    shortLabel: 'Ultra',
    multiplier: 8,
    multiplierLabel: '8x',
    description: 'Highest power & full exhaustive depth',
    maxOutputTokens: 8192,
    systemHint:
      'Deliver an exhaustive, principal-level response with rigorous step-by-step verification, full production-ready detail, alternatives compared, and complete edge-case coverage.',
  },
];

const EFFORT_ID_SET: ReadonlySet<string> = new Set(EFFORT_LEVEL_OPTIONS.map((o) => o.id));

export function isValidEffortLevel(value: unknown): value is EffortLevel {
  return typeof value === 'string' && EFFORT_ID_SET.has(value);
}

export function getEffortConfig(level: EffortLevel | string | undefined): EffortLevelConfig {
  const match = EFFORT_LEVEL_OPTIONS.find((opt) => opt.id === level);
  return match ?? EFFORT_LEVEL_OPTIONS[1]; // default: medium
}

/**
 * Scales raw token usage into billed credit/token consumption according to the selected effort tier.
 * Low consumes 0.5x credits; Ultra Max consumes 8x credits.
 */
export function applyEffortCreditMultiplier(rawTokens: number, level: EffortLevel): number {
  if (!Number.isFinite(rawTokens) || rawTokens <= 0) return 0;
  const { multiplier } = getEffortConfig(level);
  return Math.max(1, Math.round(rawTokens * multiplier));
}

export function buildEffortSystemPrompt(
  basePrompt: string | undefined,
  level: EffortLevel | string | undefined
): string | undefined {
  if (!isValidEffortLevel(level)) return basePrompt;
  const { systemHint } = getEffortConfig(level);
  const trimmed = (basePrompt ?? '').trim();
  if (!trimmed) return systemHint;
  return `${trimmed}\n\n[Response depth directive: ${systemHint}]`;
}
