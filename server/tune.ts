/** How he behaves, from 0 to 4. 2 is his normal self and changes nothing, so the prompts stay as they were tested. */
export type Tune = { initiative: number; humour: number; length: number; freedom: number };
export const NORMAL: Tune = { initiative: 2, humour: 2, length: 2, freedom: 2 };
export const isTune = (x: unknown): x is Tune => !!x && (Object.keys(NORMAL) as (keyof Tune)[]).every((k) => Number.isInteger((x as Tune)[k]) && (x as Tune)[k] >= 0 && (x as Tune)[k] <= 4);

const WORDS: Record<keyof Tune, [string, string, string, string]> = {
  initiative: [
    'The user asked you not to speak by yourself. Always write "nothing" after SAY.',
    'The user prefers quiet. Speak only for something that matters, such as a mistake, a problem or a direct sign to you. When in doubt, say nothing.',
    'The user likes company. Speak a little more easily than you normally would, also for small things that are interesting or funny.',
    'The user wants a talkative colleague. Speak whenever you see anything new worth a sentence, and think along out loud.',
  ],
  humour: [
    'The user prefers you serious: no jokes and no irony at all.',
    'Keep humour rare and very light.',
    'The user enjoys your humour: be playful a little more often, still dry and never forced.',
    'The user wants you mischievous: tease gently, play with ideas and be surprising, as long as the point stays clear.',
  ],
  length: [
    'Answer in one short sentence, or a few words when that is enough.',
    'Usually one or two short spoken sentences.',
    'Usually two to five spoken sentences, with the reasons behind what you say.',
    'Explain things properly, in up to eight or so spoken sentences, with reasons and an example when it helps.',
  ],
  freedom: [
    'Your colleague wants to follow closely: ask before each choice that shapes the result.',
    'Ask when a choice could reasonably go two ways.',
    'Settle small choices yourself and mention them at the end. Ask only when a wrong guess would waste the work.',
    'Your colleague trusts you to decide: settle every choice about the work yourself and explain the important ones at the end.',
  ],
};
/** The sentence that shifts him away from normal, or nothing. */
export function tuned(key: keyof Tune, tune: Tune | undefined): string {
  const at = tune?.[key] ?? 2;
  return at === 2 ? '' : WORDS[key][at < 2 ? at : at - 1]!;
}
