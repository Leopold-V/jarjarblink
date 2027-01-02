/**
 * What happened on his pull requests, as plain data. Nothing written on GitHub is kept here:
 * only who wrote, never what. So the news can never carry an order, and it starts nothing.
 */

/** One comment or review. mine: he wrote it himself, so it is never news. how: a review's verdict, as GitHub names it. */
export type Said = { id: string; by: string; mine: boolean; how?: string };
export type Checks = 'none' | 'running' | 'passed' | 'failed';
/** One of his pull requests, as last seen or as GitHub says now. toldFailed: the head whose failed checks were already told (or were there at the first look). */
export type SeenPull = {
  number: number;
  title: string;
  open: boolean;
  merged: boolean;
  head: string;
  checks: Checks;
  toldFailed?: string;
  comments: Said[];
  reviews: Said[];
};
export type PullNews = { id: string; kind: 'review' | 'comment' | 'checks' | 'merged' | 'closed'; number: number; by?: string; how?: string; link: string };

const FAILED = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);
/** The outcome of GitHub's checks on one head. Still running is not news, also when another check has already failed: that failure is. */
export function outcomeOf(runs: readonly { status?: unknown; conclusion?: unknown }[]): Checks {
  if (!runs.length) return 'none';
  if (runs.some((r) => r.status === 'completed' && FAILED.has(String(r.conclusion)))) return 'failed';
  if (runs.some((r) => r.status !== 'completed')) return 'running';
  return 'passed';
}

/**
 * The news between what was remembered and what GitHub says now, and what to remember next.
 * A pull request seen for the first time is only remembered: what was already on it is not news.
 * That is also the first look after connecting. Closed ones are told once, then forgotten.
 */
export function compare(seen: readonly SeenPull[], fresh: readonly SeenPull[], repository: string): { news: PullNews[]; next: SeenPull[] } {
  const news: PullNews[] = [], next: SeenPull[] = [];
  for (const pull of fresh) {
    const old = seen.find((p) => p.number === pull.number), link = `https://github.com/${repository}/pull/${pull.number}`;
    if (!old) {
      if (pull.open) next.push(pull.checks === 'failed' ? { ...pull, toldFailed: pull.head } : pull);
      continue;
    }
    if (old.open && !pull.open) news.push({ id: `${pull.number}:${pull.merged ? 'merged' : 'closed'}`, kind: pull.merged ? 'merged' : 'closed', number: pull.number, link });
    for (const [kind, now, before] of [['review', pull.reviews, old.reviews], ['comment', pull.comments, old.comments]] as const)
      for (const said of now)
        if (!said.mine && !before.some((x) => x.id === said.id)) news.push({ id: `${pull.number}:${kind}:${said.id}`, kind, number: pull.number, by: said.by, ...(said.how ? { how: said.how } : {}), link });
    const told = pull.checks === 'failed' && old.toldFailed !== pull.head;
    if (told) news.push({ id: `${pull.number}:checks:${pull.head}`, kind: 'checks', number: pull.number, link });
    if (pull.open) {
      const { toldFailed: _gone, ...rest } = pull;
      next.push(told || (pull.checks === 'failed' && old.toldFailed === pull.head) ? { ...rest, toldFailed: pull.head } : rest);
    }
  }
  return { news, next };
}

/** Several pieces of news become one message, a sentence per pull request, with its link. */
export function sayPulls(news: readonly PullNews[], lang: 'en' | 'fr'): string {
  const fr = lang === 'fr', byPull = new Map<number, PullNews[]>();
  for (const n of news) byPull.set(n.number, [...(byPull.get(n.number) ?? []), n]);
  const times = (count: number) => (count === 1 ? '' : fr ? ` ${count} fois` : ` ${count} times`);
  return [...byPull.values()].map((all) => {
    const parts: string[] = [], grouped = new Map<string, PullNews[]>();
    for (const n of all) grouped.set(`${n.kind}:${n.by ?? ''}:${n.how ?? ''}`, [...(grouped.get(`${n.kind}:${n.by ?? ''}:${n.how ?? ''}`) ?? []), n]);
    for (const group of grouped.values()) {
      const n = group[0]!, who = n.by ?? (fr ? 'quelqu’un' : 'somebody');
      if (n.kind === 'merged') parts.push(fr ? 'elle a été mergée' : 'it was merged');
      else if (n.kind === 'closed') parts.push(fr ? 'elle a été fermée sans être mergée' : 'it was closed without merging');
      else if (n.kind === 'checks') parts.push(fr ? 'les checks ont échoué' : 'the checks failed');
      else if (n.kind === 'comment') parts.push(fr ? `${who} a commenté${times(group.length)}` : `${who} commented${times(group.length)}`);
      else if (n.how === 'APPROVED') parts.push(fr ? `${who} l’a approuvée` : `${who} approved it`);
      else if (n.how === 'CHANGES_REQUESTED') parts.push(fr ? `${who} demande des changements` : `${who} asked for changes`);
      else parts.push(fr ? `${who} l’a relue${times(group.length)}` : `${who} reviewed it${times(group.length)}`);
    }
    return `Pull request #${all[0]!.number}${fr ? ' :' : ':'} ${parts.join(', ')}. ${all[0]!.link}`;
  }).join(' ');
}
