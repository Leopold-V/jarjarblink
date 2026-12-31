export type Turn = { role: 'user' | 'assistant'; text: string };
export type ChatRequest = {
  language: 'en' | 'fr';
  turns: Turn[];
  files: { name: string; text: string }[];
  images: { label: string; dataUrl: string }[];
  senses: { camera: boolean; screen: boolean };
  /** What he noticed by himself lately */
  noticed: string[];
  /** His own computer, when it is on */
  computer: { job: string | null; doing: string | null; files: string[] } | null;
};
/** What every provider receives: the same prompt, whichever model answers. */
export type Prompt = {
  system: string;
  history: Turn[];
  message: string;
  images: { label: string; mediaType: string; base64: string }[];
  /** A short look, where speed matters more than depth */
  quick?: boolean;
};
/** Yields pieces of the reply as they are written. */
export type Provider = (prompt: Prompt, signal: AbortSignal) => AsyncIterable<string>;

export class ProviderError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
