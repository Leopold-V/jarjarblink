import type { JobEvent } from '../server/job.ts';

export type Needs = Extract<JobEvent, { kind: 'approve' | 'signin' }>;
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
/** A clear no, said or shown. A yes needs the button, because words can be misheard. */
export const isNo = (text: string) => /^\W*(non|no|nope|nan|surtout pas|annule|cancel|don'?t|stop|laisse tomber|pas maintenant|not now)(?!\p{L})/iu.test(text);
export const isYes = (text: string) => /^\W*(oui|ouais|ok|okay|vas-y|d.accord|bien s.r|yes|yeah|yep|sure|go ahead|do it)(?!\p{L})/iu.test(text);
