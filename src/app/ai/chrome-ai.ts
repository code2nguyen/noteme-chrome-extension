/**
 * The part of Chrome's built-in AI (Gemini Nano, on the device) that Noteme calls. TypeScript's DOM types do not have
 * it yet, and a browser may lack it altogether: read it through `chromeAi`, never as a global.
 */
export type AiAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** No `signal` here on purpose: aborting `create` may abort the model's download, which the person agreed to. */
interface CreateOptions {
  /** Told how far the model's download is, from 0 to 1 (`loaded`); also called, at once, when there is none to do. */
  monitor?: (monitor: EventTarget) => void;
}

export interface SummarizerOptions {
  type: 'key-points' | 'tldr' | 'teaser' | 'headline';
  format: 'markdown' | 'plain-text';
  length: 'short' | 'medium' | 'long';
  expectedInputLanguages: string[];
  outputLanguage: string;
}

export interface SummarizerSession {
  readonly inputQuota: number;
  measureInputUsage(text: string, options?: { signal?: AbortSignal }): Promise<number>;
  summarize(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}

export interface LanguageModelOptions {
  expectedInputs: { type: 'text'; languages: string[] }[];
  expectedOutputs: { type: 'text'; languages: string[] }[];
}

/** How full a session is. Chrome renamed these: an older one has only the names on the right, a newer one may drop them. */
export interface LanguageModelSession {
  readonly contextWindow?: number;
  readonly inputQuota?: number;
  readonly contextUsage?: number;
  readonly inputUsage?: number;
  measureContextUsage?(text: string, options?: { signal?: AbortSignal }): Promise<number>;
  measureInputUsage?(text: string, options?: { signal?: AbortSignal }): Promise<number>;
  prompt(text: string, options?: { signal?: AbortSignal; responseConstraint?: object }): Promise<string>;
  destroy(): void;
}

export interface ChromeAi {
  Summarizer: {
    availability(options: SummarizerOptions): Promise<AiAvailability>;
    create(options: SummarizerOptions & CreateOptions): Promise<SummarizerSession>;
  };
  LanguageModel: {
    availability(options: LanguageModelOptions): Promise<AiAvailability>;
    create(
      options: LanguageModelOptions & CreateOptions & { initialPrompts: { role: 'system'; content: string }[] },
    ): Promise<LanguageModelSession>;
  };
}

/** The tokens a session has left. */
export function roomLeft(session: LanguageModelSession): number {
  return (session.contextWindow ?? session.inputQuota ?? 0) - (session.contextUsage ?? session.inputUsage ?? 0);
}

/** The tokens a text would take in a session. */
export async function tokens(session: LanguageModelSession, text: string, signal: AbortSignal): Promise<number> {
  return (
    (await session.measureContextUsage?.(text, { signal })) ??
    (await session.measureInputUsage?.(text, { signal })) ??
    0
  );
}

/** Chrome's AI, or null in a browser without it. */
export function chromeAi(): ChromeAi | null {
  const scope = globalThis as unknown as Partial<ChromeAi>;
  return scope.Summarizer && scope.LanguageModel ? (scope as ChromeAi) : null;
}
