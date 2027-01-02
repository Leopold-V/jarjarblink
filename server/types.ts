import type { KeptGuide } from '../src/guide.ts';
import type { Tune } from './tune.ts';

export type Turn = { role: 'user' | 'assistant'; text: string };
export type ChatRequest = {
  language: 'en' | 'fr';
  turns: Turn[];
  files: { name: string; text: string }[];
  images: { label: string; dataUrl: string }[];
  senses: { camera: boolean; screen: boolean };
  /** He can go to a place on their screen and put his thread around it */
  canShow?: boolean;
  /** Where their mouse rested while they talked, from 0 to 1 of their screen. Comes with the picture "pointed". */
  pointing?: { x: number; y: number };
  /** He could, if they shared their whole screen: true in the desktop app */
  couldShow?: boolean;
  /** What he is guiding them to, step by step, and what he said so far */
  guide?: { goal: string; steps: string[]; /** It repeats one he kept. Its steps are left out when he must not rely on them. */ kept?: KeptGuide };
  /** The guides he kept, when he may keep any. keepable: there is one now that he could keep */
  guides?: { list: { name: string; goal: string }[]; keepable: boolean };
  /** He looks by himself between two steps of a guide */
  step?: boolean;
  /** The project on GitHub that he has an account for. Set by the server */
  project?: string | null;
  /** How he behaves. Without it, he is his normal self. */
  tune?: Tune;
  /** What he remembers from earlier days. Left out when remembering is switched off. */
  notes?: string[];
  /** What he promised to remind the user of */
  reminders?: { when: string; text: string }[];
  /** What he noticed by himself lately */
  noticed: string[];
  /** His own computer, when it is on */
  computer: { job: string | null; doing: string | null; files: string[]; /** It is still switching on for this job */ starting?: boolean; /** Jobs that wait their turn */ next?: string[]; /** A job a problem ended: he can still go on with it, even after another job has run */ unfinished?: string | null } | null;
};
/** What every provider receives: the same prompt, whichever model answers. */
export type Prompt = {
  system: string;
  history: Turn[];
  message: string;
  images: { label: string; mediaType: string; base64: string }[];
  /** A short look, where speed matters more than depth */
  quick?: boolean;
  /** How long the answer may be, in tokens, when it is not spoken */
  length?: number;
  /** Half an answer is worth nothing here: when it breaks off, that is an error */
  whole?: boolean;
  /** One of many steps with the same instructions: worth getting ready for the next one */
  series?: boolean;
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
