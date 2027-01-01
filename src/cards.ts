import type { JobEvent } from '../server/job.ts';

export type Needs = Extract<JobEvent, { kind: 'approve' | 'signin' | 'propose' }>;
type Proposed = Extract<Needs, { kind: 'propose' }>;
type Lang = 'en' | 'fr';

/** The words on a card. What it is about comes from the page itself, never from the AI. */
export function wording(e: Needs, lang: Lang): { title: string; text: string; say: string; yes: string; no: string } {
  const fr = lang === 'fr';
  if (e.kind === 'signin') {
    const { site, fields } = e.form, code = fields.some((f) => f.kind === 'code');
    return {
      title: fr ? `Connexion à ${site}` : `Sign in to ${site}`,
      text: fr ? `Ça va directement sur la page. Ni lui ni l'IA ne le voient. Vérifie l'adresse.` : 'It goes straight to the page. Neither he nor the AI sees it. Check the address.',
      say: code ? (fr ? `${site} veut un code. Tape-le sur la carte, je ne le verrai pas.` : `${site} wants a code. Type it on the card, I won't see it.`) : fields.every((f) => f.kind === 'password') ? (fr ? 'Il reste le mot de passe, sur la carte.' : 'Just the password now, on the card.') : fr ? `Il faut se connecter à ${site}. Fais-le sur la carte, je ne verrai rien.` : `I need you to sign in to ${site}. Do it on the card, I won't see any of it.`,
      yes: fr ? 'Se connecter' : 'Sign in', no: fr ? 'Pas maintenant' : 'Not now',
    };
  }
  if (e.kind === 'propose') {
    const { plan } = e.card, yes = fr ? "Oui, envoie" : 'Yes, send it', no = fr ? 'Non' : 'No';
    if (plan.kind === 'comment') return { title: fr ? `Commenter la pull request n° ${plan.pull} ?` : `Comment on pull request #${plan.pull}?`, text: withoutMark(plan.text), yes, no, say: fr ? "J'ai écrit une réponse pour GitHub. Je ne l'envoie pas sans ton accord." : "I wrote an answer for GitHub. It stays here until you say yes." };
    const flags = flagged(e, lang);
    return {
      title: fr ? (plan.was ? 'Ajouter ceci à sa pull request ?' : 'Ouvrir cette pull request ?') : plan.was ? 'Add this to his pull request?' : 'Open this pull request?',
      text: [plan.title, sizeOf(e, lang), checksOf(e, lang), ...(flags.length ? [`${fr ? 'À regarder' : 'Have a look at'}${fr ? ' :' : ':'} ${[...new Set(flags.map((f) => f.what))].join(', ')}`] : [])].join('\n'), yes, no,
      say: fr ? "C'est prêt pour GitHub. Regarde d'abord, je n'envoie rien sans ton accord." : "It's ready for GitHub. Have a look first, I won't send it without your yes.",
    };
  }
  const { kind, label, site, about } = e.gate, name = label === '?' ? (fr ? 'un bouton sans nom' : 'a button without a name') : fr ? `« ${label} »` : `“${label}”`;
  const yes = fr ? 'Oui, vas-y' : 'Yes, do it', no = fr ? 'Non' : 'No';
  if (kind === 'terminal') return {
    title: fr ? 'Utiliser un terminal ?' : 'Use a terminal?', yes, no,
    text: fr ? "Il peut y lancer des commandes que je ne peux pas vérifier une par une, avec les comptes ouverts sur son ordinateur. Vaut pour cette tâche seulement." : 'He can run commands there that cannot be checked one by one, with the accounts open on his computer. For this job only.',
    say: fr ? "J'aurais besoin d'un terminal pour ça. Tu es d'accord ?" : 'I would need a terminal for this. Is that all right with you?',
  };
  if (kind === 'dialog') return { title: fr ? `Répondre oui sur ${site} ?` : `Answer yes on ${site}?`, text: label, yes, no, say: fr ? 'La page demande une confirmation. À toi de décider.' : 'The page wants a confirmation. That one is yours to decide.' };
  const title = kind === 'enter' ? (fr ? `Envoyer ceci sur ${site} ?` : `Send this on ${site}?`) : fr ? `Cliquer sur ${name} sur ${site} ?` : `Press ${name} on ${site}?`;
  return { title, yes, no, text: about.join('\n'), say: fr ? "C'est prêt. Je n'y touche pas sans ton accord." : "It's ready. I won't touch it without your yes." };
}
const withoutMark = (t: string) => t.replace(/^\*Written by Jarjarblink, an AI colleague\.\*\n\n/, '');
/** Lines that come and go, counted in the changes themselves */
export function countLines(diff: string) {
  let plus = 0, minus = 0, inside = false;
  for (const l of diff.split('\n')) {
    if (/^(diff --|Only in between)/.test(l)) inside = false;
    else if (l.startsWith('@@')) inside = true;
    else if (inside && l[0] === '+') plus++;
    else if (inside && l[0] === '-') minus++;
  }
  return { plus, minus };
}
export function sizeOf(e: Proposed, lang: Lang) {
  const n = e.card.files.length, { plus, minus } = countLines(e.card.diff);
  return lang === 'fr' ? `${n} fichier${n > 1 ? 's' : ''}, ${plus} ligne${plus > 1 ? 's' : ''} en plus, ${minus} en moins` : `${n} ${n === 1 ? 'file' : 'files'}, ${plus} ${plus === 1 ? 'line' : 'lines'} added, ${minus} removed`;
}
/** What his checks said, and what follows from it. They ran on his side, so GitHub's own checks have the last word. */
export function checksOf(e: Proposed, lang: Lang) {
  const fr = lang === 'fr', { plan } = e.card, c = e.checked, draft = plan.kind !== 'comment' && plan.draft;
  if (plan.kind === 'request') return fr ? 'Une idée écrite, pas de code' : 'A written idea, no code';
  const count = c?.count ? ` (${c.count.passed}${c.count.failed ? (fr ? ` réussis, ${c.count.failed} ratés` : ` passed, ${c.count.failed} failed`) : ''})` : '';
  const said = !c ? (fr ? 'Ses tests n’ont pas tourné sur cette version' : 'His checks did not run on this version') : c.outcome === 'passed' ? (fr ? `Ses tests passent${count}` : `His checks pass${count}`) : c.outcome === 'failed' ? (fr ? `Ses tests échouent${count}` : `His checks fail${count}`) : fr ? 'Ses tests ont été arrêtés' : 'His checks were stopped';
  return draft ? `${said}${fr ? ', donc en brouillon' : ', so it goes out as a draft'}` : said;
}
const WHY = {
  en: { 'runs by itself': 'a file that runs by itself', packages: 'packages', git: 'settings of git', 'can be run': 'a program', instructions: 'instructions for an AI', reviewers: 'who reviews', mentions: 'it calls somebody by name', closes: 'it closes an issue', 'skips checks': 'it skips checks', email: 'an email address', 'phone number': 'a phone number', 'path with a name': 'a folder with a name in it', 'network address': 'a network address' },
  fr: { 'runs by itself': 'un fichier qui se lance tout seul', packages: 'les paquets', git: 'les réglages de git', 'can be run': 'un programme', instructions: 'des consignes pour une IA', reviewers: 'qui relit', mentions: "il interpelle quelqu'un", closes: 'il ferme une issue', 'skips checks': 'il saute les tests', email: 'une adresse e-mail', 'phone number': 'un numéro de téléphone', 'path with a name': 'un dossier avec un nom', 'network address': 'une adresse réseau' },
} as const;
/** What deserves a look before you agree: where it is, and why */
export const flagged = (e: Proposed, lang: Lang) => e.card.flags.map((f) => ({ where: f.path, what: WHY[lang][f.why], found: f.what ?? '' }));
/** A clear no, said or shown. A yes needs the button, because words can be misheard. */
export const isNo = (text: string) => /^\W*(non|no|nope|nan|surtout pas|annule|cancel|don'?t|stop|laisse tomber|pas maintenant|not now)(?!\p{L})/iu.test(text);
export const isYes = (text: string) => /^\W*(oui|ouais|ok|okay|vas-y|d.accord|bien s.r|yes|yeah|yep|sure|go ahead|do it)(?!\p{L})/iu.test(text);
