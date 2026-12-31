/** Decides what to do with words heard while he is busy: yours may cut him off, his own voice from the speakers may not. */
export type Heard = 'talk' | 'stop' | 'ignore' | 'echo';

const words = (t: string) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Little sounds of someone who listens, in both languages */
const NODS = new Set(['m', 'mm', 'mmm', 'mhm', 'hm', 'hmm', 'hum', 'uh', 'um', 'euh', 'ah', 'oh', 'eh', 'ok', 'okay', 'oui', 'ouais', 'yes', 'yeah', 'yep', 'right', 'sure', 'd', 'accord', 'je', 'vois', 'i', 'see', 'huh']);
const STOP = /^(non |no |ok |okay |oh )?(stop|arrete|attends|attend|une seconde|tais toi|chut|silence|c est bon|ca suffit|wait|hold on|one second|hush|quiet|be quiet|enough|that s enough|shut up)( (stop|arrete|attends|wait|jarjar|jarjarblink|jarjar blink|une seconde|one second|a second|merci|thanks))*$/;

/**
 * said: what he is saying, or has just said.
 * when: he is thinking, speaking, or has just finished, when the end of his own voice may still arrive.
 */
export function judge(text: string, said: string, when: 'thinking' | 'speaking' | 'after'): Heard {
  const heard = words(text);
  if (!heard.length) return 'ignore';
  if (when !== 'after' && STOP.test(heard.join(' '))) return 'stop';
  // A short answer often repeats a word of his question, so only longer echoes count once he is silent.
  if (when === 'speaking' || (when === 'after' && heard.length >= 3)) {
    const his = new Set(words(said));
    if (heard.filter((w) => his.has(w)).length / heard.length >= .6) return 'echo';
  }
  if (when === 'after') return 'talk';
  const asks = when === 'speaking' && /\?\W*$/.test(said);
  // A lone letter is a sound that was not a word.
  if (heard.join('').length < 2) return 'ignore';
  // "Yes" to the question he is just finishing is an answer. Anywhere else it only means "go on".
  if (heard.every((w) => NODS.has(w))) return asks && !/^[hmu]+$/.test(heard.join('')) ? 'talk' : 'ignore';
  // Very short words are often misheard. Said over him, they mean "wait" far more than a new request: he stops and listens.
  return when === 'speaking' && !asks && heard.length <= 3 ? 'stop' : 'talk';
}
