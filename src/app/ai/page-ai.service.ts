import { Injectable, signal } from '@angular/core';

import {
  AiAvailability,
  chromeAi,
  ChromeAi,
  LanguageModelOptions,
  roomLeft,
  SummarizerOptions,
  tokens,
} from './chrome-ai';
import {
  AI_LANGUAGES,
  fitText,
  mainLanguage,
  PageAiAction,
  suggestedTags,
  summaryPoints,
  TAGS_SCHEMA,
  TAGS_SYSTEM_PROMPT,
  tagsPrompt,
} from './page-ai';

/** Tokens kept free for the tags the model answers with. */
const ANSWER_ROOM = 256;

export interface AiRequest {
  /** Stops the answer, not the model's download. */
  signal: AbortSignal;
  /** How far the model's download is, from 0 to 1. */
  onDownload: (loaded: number) => void;
}

export interface AiAnswer {
  /** The summary's points, or the tags. */
  items: string[];
  /** The page was too long: only its start was read. */
  cut: boolean;
}

const summarizerOptions = (language: string): SummarizerOptions => ({
  type: 'key-points',
  format: 'markdown',
  length: 'medium',
  expectedInputLanguages: [language],
  outputLanguage: language,
});

const modelOptions = (language: string): LanguageModelOptions => ({
  // The instructions are in English, the page in its own language.
  expectedInputs: [{ type: 'text', languages: [...new Set(['en', language])] }],
  expectedOutputs: [{ type: 'text', languages: [language] }],
});

/**
 * Chrome's built-in AI, for a page: its key points, or tags for it. The model runs on the device and nothing of the
 * page leaves it. Chrome downloads the model the first time it is asked for (several GB, shared by every site and
 * extension) and may delete it later, so whether it is there is asked each time.
 */
@Injectable({ providedIn: 'root' })
export class PageAi {
  /** Whether this browser, on this computer, has a model to offer; undefined until `check` has asked. */
  readonly offered = signal<boolean | undefined>(undefined);

  /** Only once the person has switched AI on in Settings: until then Chrome is asked nothing. */
  async check(): Promise<void> {
    const available = await Promise.all([this.availability('summary', 'en'), this.availability('tags', 'en')]);
    this.offered.set(!available.includes('unavailable'));
  }

  async availability(action: PageAiAction, language: string): Promise<AiAvailability> {
    const ai = chromeAi();
    if (!ai || !AI_LANGUAGES.includes(language)) {
      return 'unavailable';
    }
    try {
      return await (action === 'summary'
        ? ai.Summarizer.availability(summarizerOptions(language))
        : ai.LanguageModel.availability(modelOptions(language)));
    } catch {
      return 'unavailable';
    }
  }

  /** The language of a text, detected by Chrome on the device; `fallback` when it cannot tell (or on the web build). */
  async language(text: string, fallback: string): Promise<string> {
    try {
      return mainLanguage(await chrome.i18n.detectLanguage(text), fallback);
    } catch {
      return fallback;
    }
  }

  /** The page's key points. Called from a click: Chrome downloads its model only then. */
  async summarize(text: string, language: string, request: AiRequest): Promise<AiAnswer> {
    const { signal } = request;
    const session = await this.ai().Summarizer.create({
      ...summarizerOptions(language),
      monitor: monitor(request),
    });
    try {
      signal.throwIfAborted();
      const page = await fitText(text, session.inputQuota, (part) => session.measureInputUsage(part, { signal }));
      return { items: summaryPoints(await session.summarize(page.text, { signal })), cut: page.cut };
    } finally {
      session.destroy();
    }
  }

  /** Tags for the page, other than those it has. Called from a click, as `summarize`. */
  async suggestTags(text: string, language: string, current: readonly string[], request: AiRequest): Promise<AiAnswer> {
    const { signal } = request;
    const session = await this.ai().LanguageModel.create({
      ...modelOptions(language),
      initialPrompts: [{ role: 'system', content: TAGS_SYSTEM_PROMPT }],
      monitor: monitor(request),
    });
    try {
      signal.throwIfAborted();
      const page = await fitText(text, roomLeft(session) - ANSWER_ROOM, (part) =>
        tokens(session, tagsPrompt(part, language), signal),
      );
      const answer = await session.prompt(tagsPrompt(page.text, language), {
        signal,
        responseConstraint: TAGS_SCHEMA,
      });
      return { items: suggestedTags(answer, current), cut: page.cut };
    } finally {
      session.destroy();
    }
  }

  private ai(): ChromeAi {
    const ai = chromeAi();
    if (!ai) {
      throw new Error('No built-in AI in this browser');
    }
    return ai;
  }
}

const monitor =
  ({ onDownload }: AiRequest) =>
  (target: EventTarget): void =>
    target.addEventListener('downloadprogress', (event) => onDownload((event as ProgressEvent).loaded));
