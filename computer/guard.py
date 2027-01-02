"""Two promises that don't depend on the AI:
- nothing is sent, bought, signed up for, accepted or deleted in the browser before his colleague pressed yes,
- a password goes from his colleague straight into the page, and he never sees it.
Every way of acting comes through here: by number, by position, by key and by typing."""
import ctypes, ctypes.util, hashlib, re, subprocess, threading, time
from urllib.parse import urlparse

from browse import popup

# Which words do something. This part needs no page, so test/hub.test.ts runs it as it is.
RULES = r"""
const words = (list) => new RegExp(`(?<![\\p{L}\\d])(?:${list})(?![\\p{L}\\d])`, 'iu');
const DOES = words([
  "send|resend|publish|post|tweet|buy|pay|purchase|place (?:your |my |the )?order|order(?: now)?(?! by)|book(?: now)?|reserve|donate|transfer|sign ?up|register|create (?:an |my |your |a )?(?:new |free )?account|subscribe|unsubscribe|join|accept|agree|consent|authori[sz]e|allow|approve|confirm|submit|delete|remove|erase|empty|deactivate|cancel (?:my |your |the )?(?:subscription|order|booking|reservation|plan|account|membership)|apply now|sign (?:here|now|document)|withdraw|place bid|upgrade|start (?:my |your )?(?:free )?trial",
  "merge (?:pull|merge) requests?|^merge$|(?:squash|rebase|confirm|enable) (?:and |auto-?)?merge|confirm (?:squash|rebase) and merge|commit changes|push (?:to|changes|commits?)|create (?:a |draft )?(?:pull|merge) request|request changes|re-?open|run (?:workflow|pipeline)|close (?:issue|(?:pull|merge) request)",
  "envoyer|renvoyer|envoie|publier|poster|tweeter|acheter|payer|commander|passer (?:la |ma |votre )?commande|réserver|faire un don|virer|transférer|s['’]inscrire|je m['’]inscris|créer (?:un |mon |votre |ton )?(?:nouveau )?compte|s['’]abonner|je m['’]abonne|se désabonner|désabonner|désinscrire|rejoindre|accepter|j['’]accepte|autoriser|approuver|confirmer|je confirme|valider|soumettre|supprimer|effacer|retirer|vider|résilier|annuler (?:la |ma |mon |votre |l['’])?(?:commande|réservation|abonnement|compte)|signer|enchérir|postuler",
  "fusionner (?:la |une )?(?:demande|pull request|merge request)|^fusionner$|valider les modifications|créer une (?:pull request|merge request|demande)|demander des (?:modifications|changements)|rouvrir|fermer (?:le ticket|l['’]issue|la (?:demande|pull request|merge request))|exécuter le workflow",
  "senden|absenden|veröffentlichen|kaufen|jetzt kaufen|bezahlen|bestellen|buchen|registrieren|konto erstellen|abonnieren|akzeptieren|zustimmen|bestätigen|löschen|entfernen|^zusammenführen$|(?:pull|merge)[ -]request (?:erstellen|zusammenführen|schließen)|änderungen (?:committen|anfordern)|(?:issue|ticket) schließen|wieder öffnen",
  "enviar|publicar|comprar|pagar|reservar|registrarse|crear (?:una )?cuenta|criar conta|suscribirse|aceptar|aceitar|confirmar|eliminar|excluir|borrar|^fusionar$|fusionar (?:la )?(?:pull request|solicitud)|confirmar cambios|solicitar cambios|solicitar alterações|crear (?:una )?(?:pull request|solicitud)|criar pull request|reabrir",
  "invia|pubblica|acquista|paga|prenota|registrati|accetta|conferma|elimina|verzenden|kopen|betalen|boeken|accepteren|bevestigen|verwijderen|^unisci$|unisci (?:la )?pull request|richiedi modifiche|riapri|^samenvoegen$|pull request (?:samenvoegen|maken)|wijzigingen (?:aanvragen|vastleggen)|heropenen"].join('|'));
// A link that only leads to another page may be called "Book" or "Subscribe" without doing it.
const LINK = words("unsubscribe|delete|confirm|pay|désabonner|désinscrire|supprimer|confirmer|payer|löschen|bestätigen|eliminar|confirmar");
const SEARCH = /search|recherch|such(e|en)|buscar|cerca|zoek|query|(^|[^a-z])q([^a-z]|$)|filter|filtr/i;
// GitHub changes things with words that are harmless elsewhere ("Close", "Star", "Watch"). So there it is the other way round:
// what only reads or opens something is known and free, and everything else asks.
const hubHost = (host) => /^(?:[a-z0-9_-]+\.)*github\.com$/i.test(String(host).replace(/\.$/, ''));
const HUB_DOES = words([
  "merge|squash|rebase|commit|push|fork|star|unstar|watch|unwatch|follow|unfollow|close|re-?open|comment|reply|create|approve|request (?:changes|review)|submit|start (?:a )?review|delete|publish|run (?:workflow|job)|re-?run|revert|update branch|save|enable|disable|lock|unlock|pin|unpin|convert|transfer|archive|unarchive|rename|resolve|unresolve|mark (?:as|all)|ready for review|cancel (?:workflow|run)|dismiss (?:review|alert)|hide comment|ignore",
  "fusionner|valider|pousser|dupliquer|bifurquer|suivre|ne plus suivre|fermer|rouvrir|commenter|répondre|créer|approuver|demander des (?:modifications|changements)|publier|exécuter|relancer|enregistrer|activer|désactiver|verrouiller|épingler|archiver|renommer|résoudre|marquer",
  "zusammenführen|committen|pushen|forken|beobachten|schließen|wieder öffnen|kommentieren|antworten|erstellen|genehmigen|änderungen anfordern|veröffentlichen|ausführen|speichern|aktivieren|deaktivieren|archivieren|umbenennen",
  "fusionar|bifurcar|seguir|cerrar|fechar|reabrir|comentar|responder|crear|criar|aprobar|aprovar|solicitar cambios|solicitar alterações|ejecutar|executar|guardar|salvar|activar|desactivar|archivar",
  "unisci|segui|chiudi|riapri|commenta|rispondi|crea|approva|richiedi modifiche|esegui|salva|attiva|disattiva|samenvoegen|volgen|sluiten|heropenen|reageren|beantwoorden|maken|goedkeuren|wijzigingen aanvragen|uitvoeren|opslaan"].join('|'));
// Begins like this: it shows something, or takes it along. What comes after is only what it is about ("View commit", "Copy comment link").
const READS = /^(?:show|view|see|expand|collapse|copy|copied|download|raw|blame|history|preview|load|toggle|sort|filter|search|find|go to|jump to|next|previous|older|newer|back|scroll|zoom|wrap|resize|unified|split|open (?:menu|navigation|global navigation|user navigation|search|sidebar|file tree|details|command palette|actions menu)|switch (?:branch|branches|tag|to)|(?:not )?viewed|skip|select (?:all|a? ?file|a? ?line)|refresh|more(?: (?:actions|options|details))?|quote reply|(?:afficher|voir|développer|réduire|replier|déplier|copier|télécharger|historique|aperçu|charger|trier|filtrer|rechercher|chercher|aller à|suivant|précédent|ouvrir (?:le menu|la recherche)|plus d['’](?:actions|options))|(?:anzeigen|einblenden|ausblenden|kopieren|herunterladen|verlauf|vorschau|sortieren|filtern|suchen|weiter|zurück)|(?:mostrar|ver|copiar|descargar|baixar|historial|ordenar|filtrar|buscar|siguiente|anterior)|(?:mostra|visualizza|copia|scarica|cronologia|ordina|filtra|cerca|toon|bekijk|kopieer|downloaden|geschiedenis|sorteren|filteren|zoeken))(?![\p{L}\d])/iu;
// Opens something to write in. Sending it is another button.
const OPENS = /^(?:edit|new (?:issue|pull request|branch|file|release|repository|discussion)|write|hide(?! comment)|modifier|nouveau|nouvelle|écrire|masquer(?! le commentaire)|bearbeiten|editar|modifica|bewerken)(?![\p{L}\d])/iu;
const SHUT = /^(?:close|dismiss|fermer|schließen|cerrar|fechar|chiudi|sluiten|[x×✕])(?: (?:this |the |la |le |cette |ce )?(dialog|menu|window|panel|sidebar|side panel|search|notice|message|banner|alert message|navigation|file tree|tooltip|dialogue|fenêtre|panneau|recherche|bannière))?$/i;
const CANCEL = /^(?:cancel|annuler|abbrechen|cancelar|annulla|annuleren)$/i;
// Lists that only change what you look at
const SIGHTS = /^(?:switch branch|switch tag|sort|filter(?! labels| milestones| projects)|order by|go to|jump to|view options|diff (?:view|settings)|display|changer de branche|trier|filtrer|sortieren|ordenar|ordina|sorteren)/i;
const MAKES = /^(?:create|créer|erstellen|neu|crear|criar|crea|maken)(?![\p{L}\d])/iu;
const TICKS = /^(?:select|viewed|show|hide|ignore whitespace|sélectionner|vu|afficher|masquer|auswählen|seleccionar|seleziona|selecteren)(?![\p{L}\d])/iu;
const hubSettings = (path) => /^\/(?:settings|account|sessions|(?:organizations|enterprises)\/[^/]+\/settings|[^/]+\/[^/]+\/settings)(?:\/|$)/i.test(path);
// f: what the page shows of this control. true: his colleague has to say yes first.
const hubAsks = (f) => {
  const label = (f.label || '').trim(), all = label + ' | ' + (f.text || ''), does = HUB_DOES.test(all) || DOES.test(all);
  if (f.method) return true;
  if (f.kind === 'link') return /\/(?:unsubscribe[\w-]*|logout)(?:\/|$)/i.test(f.to || '');
  if (/^(?:tree|tab|summary)$/.test(f.kind) || (f.search && !does)) return false;
  if (f.login && !does) return false;
  if (/^(?:not )?viewed$|^vu$/i.test(label)) return false;
  if (f.kind === 'pick') return f.settings || f.auto || f.task || !(f.saves || TICKS.test(label));
  if (!f.post && SIGHTS.test(f.list || '') && !MAKES.test(label)) return false;
  // What is in a list may be called anything: a label can have the name "search".
  if (f.kind === 'option') return !f.opens;
  // Words of a text or of a program are only there to be read. An ordinary box counts when it reacts to the mouse, and a line number only marks a line.
  if (f.kind === 'plain' && (/^[\d\s+-]+$/.test(label) || (f.prose && !f.pointer))) return false;
  const sends = f.submit && f.post, shut = SHUT.exec(label);
  if (shut) return sends || !(shut[1] || f.boxed);
  if (sends) return true;
  if (CANCEL.test(label) || f.opens || f.toolbar || READS.test(label) || (OPENS.test(label) && !f.submit)) return false;
  if (does) return true;
  if (f.open || f.get) return false;
  return f.kind !== 'plain' || !!f.pointer;
};
"""

# Finds what an action would do. how: "number", "point" (on the screen) or "focus" (what has the keyboard).
# enter: false for a click, true for the key Enter, "pick" for a choice in a list, "drop" for the end of a drag.
WHAT = r"""
let [how, a, b, enter] = arguments;
const tidy = (t, n = 80) => (t || '').replace(/\s+/g, ' ').trim().slice(0, n);
const shown = (e) => e.getClientRects().length > 0;
const deep = (root, find) => { let e = find(root); while (e && e.shadowRoot) { const inner = find(e.shadowRoot); if (!inner || inner === e) break; e = inner; } return e; };
let e = how === 'number' ? (window.__buddy || [])[a - 1] : how === 'point' ? deep(document, (r) => r.elementFromPoint(a - mozInnerScreenX, b - mozInnerScreenY)) : deep(document, (r) => r.activeElement);
if (how === 'point' && (b < mozInnerScreenY || a < mozInnerScreenX)) return { state: 'outside' };
if (!e) return { state: 'none' };
if (e.tagName === 'IFRAME' || e.tagName === 'FRAME') return { state: 'frame', e };
const up = (from, what) => { for (let n = from; n; n = n.parentElement || (n.getRootNode() || {}).host) if (n.matches && n.matches(what)) return n; return null; };
const name = (x) => tidy(x.getAttribute('aria-label') || (x.getAttribute('aria-labelledby') || '').split(/\s+/).map((i) => i && (document.getElementById(i) || {}).innerText || '').join(' ').trim() || (/^(submit|button|reset)$/.test(x.type || '') && x.tagName === 'INPUT' ? x.value : '') || x.innerText || x.title || x.getAttribute('data-tooltip') || x.alt || (x.querySelector('img[alt]') || {}).alt || (x.querySelector('svg title') || {}).textContent || '');
const field = (x) => tidy(x.getAttribute('aria-label') || (x.labels && x.labels[0] && x.labels[0].innerText) || x.placeholder || x.getAttribute('data-placeholder') || x.name || x.id || '', 40);
RULES
const WRITE = /message|messag|comment|reply|répon|respon|chat|write|écri|post|tweet|nachricht|mensaje/i;
const editable = (x) => x.isContentEditable || x.tagName === 'TEXTAREA' || (x.getAttribute('role') === 'textbox' && x.tagName !== 'INPUT');
const inputs = (box) => [...box.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=image]),textarea,select,[contenteditable=true],[contenteditable=""],[role=textbox]')].filter(shown);
const said = (x) => tidy(x.tagName === 'SELECT' ? (x.selectedOptions[0] || {}).text : x.type === 'file' ? [...x.files].map((f) => f.name).join(', ') : x.value !== undefined && x.tagName !== 'DIV' ? x.value : x.innerText, 220);
const searching = (form) => { const all = inputs(form); return form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search],[role=searchbox]') || (all.length === 1 && SEARCH.test([all[0].name, all[0].id, field(all[0]), form.getAttribute('action')].join(' '))); };
const logging = (form) => inputs(form).filter((x) => x.type === 'password').length === 1 && inputs(form).length <= 3;
const personal = (form) => inputs(form).some((x) => (editable(x) || x.type === 'file' || /^(email|tel)$/.test(x.type || '') || /^cc-/.test(x.autocomplete || '')) && said(x));
const cookies = (x) => { let box = x; for (let i = 0; i < 6 && box; i++) { const t = box.innerText || ''; if (t.length < 3000 && /cookie|traceur/i.test(t)) return true; box = box.parentElement; } return false; };
const answer = (kind, label, from) => {
  // What it is about: what is written in the form around it, the total, or the line it stands in.
  let box = from.form || up(from, '[role=dialog],dialog,form'), all = box ? inputs(box) : [];
  for (let n = from.parentElement, i = 0; n && !all.length && i < 14 && n !== document.body; n = n.parentElement, i++) { box = n; all = inputs(n); }
  const about = all.filter((x) => x.type !== 'password' && !/^cc-|cvc|cvv|card.?number|iban/i.test([x.autocomplete, x.name, x.id].join(' ')) && said(x)).slice(0, 6).map((x) => (field(x) ? field(x) + ': ' : '') + said(x));
  const sums = [...(document.body.innerText || '').matchAll(/(?:total|à payer|to pay|amount|montant|summe|importe)[^\n\d]{0,40}\n?[^\n\d]{0,12}\d[\d .,\u00a0\u202f]*\s?(?:€|\$|£|eur|usd|gbp|chf)?/gi)];
  if (/buy|pay|purchas|order|book|reserv|donat|achet|achat|pai|command|réserv|don|kauf|zahl|bestell|buch|compr|pag|acquist|prenot|kop|betal|trial|upgrade|subscri|abonn/i.test(label) && sums.length) about.unshift(tidy(sums[sums.length - 1][0]));
  if (!about.length) { const line = up(from, 'li,tr,article,[role=row],[role=listitem],[role=dialog],dialog'); if (line) about.push(tidy(line.innerText, 160)); }
  return { state: 'ask', kind, label: tidy(label, 60) || '?', about };
};
// Some sites make links that send something instead of only opening a page.
const sends = (x) => { const m = x.getAttribute('data-method') || x.getAttribute('data-turbo-method'); return !!m && !/^get$/i.test(m); };
const press = (x) => {
  if (HUB) return hub(x);
  const form = x.form || up(x, 'form'), label = name(x), start = label.slice(0, 60);
  const link = x.tagName === 'A' && /^https?:/.test(x.href || '') && x.getAttribute('role') !== 'button' && !x.hasAttribute('onclick') && !sends(x) && new URL(x.href).href.split('#')[0] !== location.href.split('#')[0];
  if (link) return LINK.test(start) && label.length < 40 ? answer('press', label, x) : { state: 'free' };
  if (form && searching(form)) return { state: 'free' };
  if (/filter|filtre/i.test(label) || /^(no|non|don['’]?t|do not|ne pas|sans|not now|pas maintenant|later|plus tard)(?![\p{L}])/iu.test(label)) return { state: 'free' };
  if (DOES.test(start)) return cookies(x) ? { state: 'free' } : answer('press', label, x);
  if (/oauth|consent|authorize/i.test(location.href) && /^(continue|continuer|ok|yes|oui|next|suivant|weiter|continuar)/i.test(label)) return answer('press', label, x);
  const submits = form && ((x.tagName === 'BUTTON' && x.type === 'submit') || (x.tagName === 'INPUT' && /^(submit|image)$/.test(x.type)));
  if (submits && !logging(form) && personal(form)) return answer('press', label || 'OK', x);
  return { state: 'free' };
};
const CONTROL = 'button,a,input,summary,label,textarea,select,[role=button],[role=link],[role=menuitem],[role=option],[role=tab],[contenteditable=true],[onclick]', HUB = hubHost(location.hostname);
const HUB_CONTROL = CONTROL + ',[role=menuitemradio],[role=menuitemcheckbox],[role=treeitem],[role=checkbox],[role=radio],[role=switch]';
const typed = (x) => editable(x) || (x.tagName === 'INPUT' && !/^(submit|button|image|reset|checkbox|radio|file|range|color)$/.test(x.type));
// The list or window a control stands in, and what it is called. A list without a name has that of the window around it.
const around = (x) => up(x.parentElement, '[role=menu],[role=listbox],[role=dialog],dialog,details-menu,[popover]');
const named = (x) => { for (; x; x = around(x)) { const by = document.getElementById((x.getAttribute('aria-labelledby') || '').split(/\s+/)[0] || '\0'), t = tidy(x.getAttribute('aria-label') || (by || x.querySelector('h1,h2,h3,[class*=title]') || {}).innerText); if (t) return t; } return ''; };
function hub(x) {
  if (x.tagName === 'LABEL' && x.control) x = x.control;
  if (typed(x)) return { state: 'free' };
  let role = x.getAttribute('role') || '';
  // An entry of a list often only wraps the real link or button.
  if (/^(option|menuitem|menuitemradio|menuitemcheckbox)$/.test(role) && !/^(A|BUTTON)$/.test(x.tagName)) { const inside = x.querySelectorAll('a[href],button'); if (inside.length === 1) x = inside[0]; }
  const form = x.form || up(x, 'form'), submit = !!form && ((x.tagName === 'BUTTON' && x.type === 'submit') || (x.tagName === 'INPUT' && /^(submit|image)$/.test(x.type)));
  const post = !!form && /^post$/i.test((submit && x.getAttribute('formmethod')) || form.getAttribute('method') || ''), goes = form && (x.getAttribute('formaction') || form.getAttribute('action'));
  const pick = x.tagName === 'SELECT' || (x.tagName === 'INPUT' && /^(checkbox|radio|range|color)$/.test(x.type)) || /^(checkbox|radio|switch)$/.test(role), label = (pick && x.labels && x.labels[0] && tidy(x.labels[0].innerText)) || name(x) || (pick ? field(x) : '');
  const address = x.tagName === 'A' && /^https?:$/.test(x.protocol) ? x.pathname : null, same = address !== null && x.href.split('#')[0] === location.href.split('#')[0], acts = HUB_DOES.test(label) || DOES.test(label);
  const link = address !== null && role !== 'button' && !x.hasAttribute('onclick') && !(/#$/.test(x.href) || (same && x.hash && acts));
  // Somewhere else the ordinary rules for links count.
  if (link && !sends(x) && !hubHost(x.hostname)) return LINK.test(label.slice(0, 60)) && label.length < 40 ? answer('press', label, x) : { state: 'free' };
  const menu = around(x), popup = x.getAttribute('aria-haspopup'), command = x.getAttribute('command') || '';
  const asks = hubAsks({
    label, text: tidy(x.innerText), to: address || '', method: sends(x), submit, post, get: submit && !post && !!goes && !/^javascript:/i.test(goes),
    kind: link ? 'link' : pick ? 'pick' : role === 'treeitem' ? 'tree' : role === 'tab' ? 'tab' : x.tagName === 'SUMMARY' ? 'summary' : /^(option|menuitemradio|menuitemcheckbox)$/.test(role) ? 'option' : x.matches(HUB_CONTROL.replace(',[onclick]', '')) ? 'button' : 'plain',
    opens: (!!popup && popup !== 'false') || /^(show-modal|show-popover|toggle-popover)$/.test(command) || x.hasAttribute('popovertarget') || x.hasAttribute('data-show-dialog-id'), open: x.hasAttribute('aria-expanded'),
    boxed: !!up(x, 'dialog,[role=dialog],[role=alertdialog],[role=menu],[popover],[role=alert],[role=status],.flash,details-dialog,[class*=Overlay],[class*=Banner],[class*=SelectMenu]'), list: named(menu),
    settings: hubSettings(location.pathname), auto: x.matches('[data-auto-submit],[data-autosubmit],.js-auto-submit,[onchange]') || !!(form && form.matches('[data-auto-submit],[data-autosubmit],.js-auto-submit,[data-autosubmit-form]')), task: x.matches('.task-list-item-checkbox') || !!up(x, '.task-list-item,.contains-task-list,.markdown-body'),
    saves: !!form && [...form.elements].some((y) => /^(submit|image)$/.test(y.type) && shown(y)), toolbar: !!up(x, 'markdown-toolbar,[role=toolbar][aria-label*=ormat]'), search: !!form && !post && searching(form), login: submit && logging(form),
    pointer: getComputedStyle(x).cursor === 'pointer' || x.hasAttribute('onclick'), prose: !!up(x, '.markdown-body,pre,code,table'),
  });
  return asks ? answer('press', label, x) : { state: 'free' };
}
function hubEnter(x) {
  // In a list you type in, Enter takes the entry that is lit up.
  const lit = x.getAttribute('aria-activedescendant'), entry = lit && (x.getRootNode().getElementById ? x.getRootNode() : document).getElementById(lit);
  if (entry) return hub(up(entry, HUB_CONTROL) || entry);
  if (editable(x)) return answer('enter', field(x) || '…', x);
  const form = x.form, post = !!form && /^post$/i.test(form.getAttribute('method') || '');
  if (!typed(x)) return x.tagName === 'INPUT' && form && /^(checkbox|radio)$/.test(x.type) ? answer('enter', field(x) || '…', x) : hub(x);
  if (form && logging(form)) return { state: 'free' };
  const about = [x.name, x.id, field(x)].join(' '), menu = around(x), looks = (SEARCH.test(about) || /go to|jump|find|aller à/i.test(about)) && !/creat|cré|neu|nuev|nuov|nieuw/i.test(about);
  if (!post && looks && ((form && searching(form)) || !menu || SIGHTS.test(named(menu)) || SIGHTS.test(field(x)))) return { state: 'free' };
  return answer('enter', field(x) || '…', x);
}
if (enter === 'drop') { if (HUB) return answer('press', 'drag and drop', e); enter = false; }
// Filling something in: only a field takes words. On anything else they would be key presses.
if (enter === 'pick') return typed(e) ? { state: 'free' } : HUB ? hub(e) : /^(SELECT|INPUT)$/.test(e.tagName) && !/^(submit|button|image|reset)$/.test(e.type) ? { state: 'free' } : press(e);
if (how !== 'focus') {
  const x = up(e, HUB ? HUB_CONTROL : CONTROL) || plain(e);
  if (!x) return { state: 'free' };
  if (enter) return enterIn(x);
  if (HUB) return hub(x);
  if (editable(x) || (x.tagName === 'INPUT' && !/^(submit|button|image|reset)$/.test(x.type)) || x.tagName === 'SELECT') return { state: 'free' };
  return press(x.tagName === 'LABEL' && x.control ? x.control : x);
}
// Some pages make buttons out of ordinary boxes. A large area with much text is no button.
function plain(x) {
  while (x && x.parentElement && getComputedStyle(x).cursor === 'pointer' && getComputedStyle(x.parentElement).cursor === 'pointer') x = x.parentElement;
  return x === document.body || x === document.documentElement || (x.innerText || '').trim().length > 60 ? null : x;
}
function enterIn(x) {
  if (HUB) return hubEnter(x);
  if (editable(x)) return answer('enter', field(x) || '…', x);
  if (x.tagName === 'INPUT' && !/^(submit|button|image|reset|checkbox|radio)$/.test(x.type)) {
    const form = x.form;
    if (/^(searchbox|combobox)$/.test(x.getAttribute('role') || '') || x.type === 'search' || (form && searching(form)) || SEARCH.test([x.name, x.id, field(x)].join(' '))) return { state: 'free' };
    if (form) { const go = [...form.elements].find((y) => /^(submit|image)$/.test(y.type)); if (go) { const p = press(go); if (p.state === 'ask') return p; } return !logging(form) && personal(form) ? answer('enter', field(x) || '…', x) : { state: 'free' }; }
    return WRITE.test([x.name, x.id, field(x)].join(' ')) ? answer('enter', field(x) || '…', x) : { state: 'free' };
  }
  return press(x);
}
if (enter) return enterIn(e);
if (e === document.body || e === document.documentElement) return { state: 'none', here: document.hasFocus(), hub: HUB };
return { state: (HUB ? typed(e) : editable(e) || e.tagName === 'INPUT' || e.tagName === 'SELECT') ? 'field' : 'other', here: document.hasFocus(), hub: HUB, line: e.tagName === 'INPUT' && typed(e), picks: HUB && (e.tagName === 'SELECT' || e.type === 'radio') };
""".replace("RULES", RULES)

# The boxes of a sign-in: a name, a password, a code. Never a new account and never a payment.
SIGN = r"""
const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !e.disabled && !e.readOnly && (e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true); };
const tidy = (t) => (t || '').replace(/\s+/g, ' ').trim().slice(0, 40);
const roots = [document]; for (const e of document.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
const all = roots.flatMap((r) => [...r.querySelectorAll('input')]).filter(shown), about = (e) => [e.autocomplete, e.name, e.id, e.placeholder, e.getAttribute('aria-label'), (e.labels && e.labels[0] || {}).innerText].join(' ');
const words = (e) => /^(text|email|tel|number|)$/.test(e.type);
const card = all.some((e) => /^cc-/.test(e.autocomplete || '') || /card.?number|cvc|cvv|iban/i.test(about(e)));
const secret = all.filter((e) => e.type === 'password');
if (card) return { problem: 'this page asks for a payment: ask your colleague to take control' };
if (secret.length > 1 || secret.some((e) => e.autocomplete === 'new-password')) return { problem: 'this page makes a new account or a new password: ask your colleague to take control' };
const digits = all.filter((e) => e.maxLength === 1 && (words(e) || e.type === 'password'));
const code = digits.length >= 4 ? digits : all.filter((e) => (words(e) || e.type === 'password') && (e.autocomplete === 'one-time-code' || /otp|2fa|mfa|totp|one.?time|verification|vérification|security code|code de|(^|[^a-z])code([^a-z]|$)/i.test(about(e))) && !/post(al)? ?code|zip|promo|coupon|country|pays/i.test(about(e))).slice(0, 1);
const out = [], keep = [];
const add = (kind, e) => { out.push({ kind, label: kind === 'code' && Array.isArray(e) && e.length > 1 ? '' : tidy((e[0].labels && e[0].labels[0] || {}).innerText || e[0].placeholder || e[0].getAttribute('aria-label')), value: kind === 'name' ? e[0].value.slice(0, 120) : '' }); e.secret = kind !== 'name'; keep.push(e); };
if (code.length && !(secret.length && !code.includes(secret[0]))) add('code', code);
else {
  const near = secret[0] && (secret[0].form || document), pick = (near && near !== document ? all.filter((e) => e.form === near) : all).filter(words);
  const user = pick.find((e) => /username|email/.test(e.autocomplete || '')) || pick.find((e) => e.type === 'email' || /user|login|e-?mail|identifi|account|compte|phone|téléphone/i.test(about(e)));
  // A newsletter also asks for an address: without a password, the page has to be about signing in.
  if (user && (secret.length || /log.?in|sign.?in|connexion|connect|identifi|auth|anmelden|sso/i.test([location.href, document.title, (user.form || {}).innerText, (document.querySelector('h1') || {}).innerText].join(' ')))) add('name', [user]);
  if (secret.length) add('password', [secret[0]]);
}
window.__sign = keep;
return out.length ? { fields: out } : { none: true, problem: 'there is no sign-in form here: open the sign-in page first, or ask your colleague to take control' };
"""
BOX = "const e = ((window.__sign || [])[arguments[0]] || [])[arguments[1]]; return e && e.isConnected ? e : null;"
# Whatever was typed must be gone before he looks again: some pages can make a password readable.
# A page with several steps may still need what it has hidden, so that goes last.
WIPE = r"""
let left = 0;
for (const group of window.__sign || []) for (const e of group) if (e.isConnected && (group.secret || e.type === 'password') && (arguments[0] || e.getClientRects().length)) { if (e.value) { left++; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); } }
return left;
"""
# A careless page may show what was typed. It goes from the page itself, so it is in no text and in no picture.
SCRUB = r"""
const secrets = arguments[0], roots = [document]; let n = 0;
for (const e of document.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
for (const root of roots) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) for (const s of secrets) if (t.data.includes(s)) { t.data = t.data.split(s).join('•••'); n++; }
  for (const e of root.querySelectorAll('input,textarea')) for (const s of secrets) if ((e.value || '').includes(s)) { e.value = ''; n++; }
}
return n;
"""
WIDTH = 1280
CODES = re.compile(r"[\ue000-\uf8ff\r\n\t\0]")
ENTER = re.compile(r"(^|\+)(return|enter|(kp|iso|3270)_enter|linefeed)$", re.I)
PRESS = re.compile(r"(^|\+)((kp_)?space|return|enter|(kp|iso|3270)_enter|linefeed)$", re.I)
# A key by its number could be any key, also Enter.
NUMBER = re.compile(r"(^|\+)(0x\w*|\d{2,}|U[0-9a-f]{3,})(\+|$)", re.I)
WITH = re.compile(r"(^|\+)(ctrl|control|alt|super|meta|hyper)(_[lr])?\+", re.I)
CHOICE = re.compile(r"^(KP_)?(Up|Down|Left|Right|Home|End|Page_Up|Page_Down|Prior|Next)$")
# On GitHub every letter can be a shortcut, such as "e" for done. These keys only move.
MOVES = re.compile(r"^((shift|Shift_[LR])\+)?((KP_)?(Up|Down|Left|Right|Home|End|Page_Up|Page_Down|Prior|Next|Tab|Delete)|ISO_Left_Tab|Escape|BackSpace|F\d+)$")
SHORTCUTS = 'no field is selected: "tap" one first. Shortcuts of a page are off, because they can send or delete'
TOOLS = re.compile(r"^(F12|(ctrl|control|Control_L)\+(shift|Shift_L)\+[ijkcemIJKCEM]|(shift|Shift_L)\+(ctrl|control|Control_L)\+[ijkcemIJKCEM]|(shift|Shift_L)\+F\d+|(ctrl|control)\+[uU]|F10|Menu|Alt_[LR]|alt|(alt|Alt_L)\+[a-zA-Z])$")
OWN = "the menus of the browser itself are off for you: use \"go\", \"tap\" and \"back\""


def ask_x(*args):
    return subprocess.run(["xdotool", *map(str, args)], capture_output=True, text=True, timeout=10).stdout


class Hint(ctypes.Structure):
    _fields_ = [("name", ctypes.c_void_p), ("kind", ctypes.c_void_p)]


ID = ctypes.c_ulong
HANDLER = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)
# A window may close while it is asked about. Without this, that would end the whole program.
calm = HANDLER(lambda *_: 0)


class Screen:
    """Which program a window belongs to. The window under the mouse is only a frame: the program is inside it."""
    def __init__(self):
        x = self.x = ctypes.CDLL(ctypes.util.find_library("X11") or "libX11.so.6")
        x.XOpenDisplay.restype = ctypes.c_void_p
        x.XDefaultRootWindow.argtypes, x.XDefaultRootWindow.restype = [ctypes.c_void_p], ID
        x.XQueryPointer.argtypes = [ctypes.c_void_p, ID, *[ctypes.c_void_p] * 7]
        x.XGetClassHint.argtypes = [ctypes.c_void_p, ID, ctypes.c_void_p]
        x.XFree.argtypes = [ctypes.c_void_p]
        self.display = x.XOpenDisplay(None)
        if not self.display:
            raise RuntimeError("no screen")
        x.XSetErrorHandler(calm)
        self.lock = threading.Lock()

    def program(self, window):
        hint = Hint()
        if not self.x.XGetClassHint(self.display, ID(int(window)), ctypes.byref(hint)):
            return ""
        name = (ctypes.string_at(hint.kind) if hint.kind else b"").decode("utf-8", "replace").lower()
        for part in (hint.name, hint.kind):
            if part:
                self.x.XFree(part)
        return name

    def active(self):
        window = ask_x("getactivewindow").strip()
        with self.lock:
            return self.program(window) if window else ""

    def under_mouse(self):
        with self.lock:
            window, names = self.x.XDefaultRootWindow(self.display), []
            for _ in range(12):
                root, child, n = ID(), ID(), [ctypes.c_int() for _ in range(5)]
                self.x.XQueryPointer(self.display, ID(window), ctypes.byref(root), ctypes.byref(child), *map(ctypes.byref, n))
                if not child.value:
                    break
                window = child.value
                names.append(self.program(window))
            return " ".join(names)


class Guard:
    def __init__(self, browser):
        self.browser, self.screen, self.last = browser, Screen(), urlparse("")
        # The frame a sign-in stands in, when another website asks for it
        self.frame = None

    def site(self):
        """From the browser itself, not from the page"""
        try:
            self.last = urlparse(self.browser.ask("WebDriver:GetCurrentURL")["value"])
        except ValueError as e:
            # While a pop-up is open, the browser doesn't say where it is. The page behind it is still the same.
            if not popup(e):
                raise
        return self.last, self.last.hostname or "this page"

    def front(self):
        """The tab that is really on the screen. A click may have changed it."""
        b = self.browser
        b.connect()
        b.newest()
        seen = "return document.visibilityState === 'visible'"
        try:
            b.top()
        except ValueError:
            pass
        try:
            if b.run(seen):
                return
        except ValueError as e:
            if popup(e):
                return
        for handle in b.windows:
            b.ask("WebDriver:SwitchToWindow", handle=handle, focus=False)
            try:
                if b.run(seen):
                    return
            except ValueError:
                return

    def what(self, how, a=None, b=None, enter=False):
        """Also inside frames of other websites, such as a payment button"""
        w = self.browser
        try:
            for _ in range(6):
                found = w.run(WHAT, how, a, b, enter)
                if found.get("state") != "frame":
                    return found
                w.ask("WebDriver:SwitchToFrame", element=next(iter(found["e"].values())), focus=False)
            return {"state": "ask", "kind": "press", "label": "?", "about": []}
        except ValueError as e:
            if popup(e):
                try:
                    text = w.ask("WebDriver:GetAlertText")["value"]
                except ValueError:
                    text = ""
                return {"state": "ask", "kind": "dialog", "label": str(text)[:200], "about": []}
            raise
        finally:
            try:
                w.ask("WebDriver:SwitchToFrame", element=None, id=None, focus=False)
            except ValueError:
                pass

    def check(self, a, spot=None):
        """What his colleague has to agree to first, or None. Raises for what he may never do."""
        kind = a["action"]
        keys = str(a.get("keys", "")) if kind == "key" else ""
        if kind in ("type", "key"):
            # While a window is still opening, none is in front yet, and the key could land in it unseen.
            for _ in range(8):
                active = self.screen.active()
                if active:
                    break
                time.sleep(.25)
            if "xterm" in active:
                # A terminal on this desktop would reach his sign-ins. His own is elsewhere, and this window only shows what he does there.
                raise ValueError('nothing can be typed here: use {"action":"run","command":"..."}')
            if "firefox" not in active:
                return None
            if TOOLS.match(keys):
                raise ValueError("these tools of the browser are switched off")
            if NUMBER.search(keys):
                raise ValueError('write the name of the key, such as "Return"')
            # The key before this one may still be on its way, such as Tab: what counts is where this one will land.
            time.sleep(.25)
            self.front()
            text = str(a.get("text", ""))
            # Shift with Enter is only a new line. With Ctrl as well it sends: on GitHub it also closes the issue.
            enter = bool(ENTER.search(keys)) and (not re.search("shift", keys, re.I) or bool(WITH.search(keys))) or kind == "type" and re.search(r"[\r\n]", text)
            if enter or PRESS.search(keys):
                found = self.what("focus", enter=True) if enter else self.what("focus")
                # In a field with one line there is no new line: it sends.
                if not enter and (found.get("state") == "other" or found.get("line") and ENTER.search(keys)):
                    found = self.what("focus", enter=True)
                if found.get("state") == "ask":
                    return self.gate(found)
            if CHOICE.match(keys):
                found = self.what("focus")
                if found.get("picks"):
                    found = self.what("focus", enter="pick")
                    if found.get("state") == "ask":
                        return self.gate(found)
            elif kind == "type" or not WITH.search(keys) and not PRESS.search(keys) and not MOVES.match(keys):
                found = self.what("focus")
                if found.get("hub") and found.get("here") and found.get("state") != "field":
                    raise ValueError(SHORTCUTS)
                # A space among the words would press the button that has the keyboard.
                if kind == "type" and found.get("state") == "other" and re.search(r"\s", text):
                    found = self.what("focus", enter=True)
                    if found.get("state") == "ask":
                        return self.gate(found)
            if kind == "type" or len(keys) == 1 or keys in ("numbersign", "exclam", "Delete", "BackSpace"):
                found = self.what("focus")
                main = ask_x("getactivewindow", "getwindowname").strip().endswith("Mozilla Firefox")
                if main and found.get("state") in ("none", "outside"):
                    if not found.get("here"):
                        raise ValueError('nothing on the page is selected: use "go" for an address, or "tap" a field first')
                    raise ValueError(SHORTCUTS)
                if keys == "Delete" and found.get("state") == "other":
                    return self.gate({"kind": "press", "label": "Delete", "about": []})
            return None
        if kind in ("click", "double_click", "right_click", "drag"):
            if "firefox" not in self.screen.under_mouse():
                return None
            # The policy that switches off the developer tools also switches off Marionette since Firefox 158. So the ways there are closed here.
            if kind == "right_click":
                raise ValueError(OWN)
            self.front()
            found = self.what("point", *spot, "drop" if kind == "drag" else False)
            # The menu button, at the right end of the bar with the address
            if found.get("state") == "outside" and spot[0] > WIDTH - 60 and spot[1] > 56:
                raise ValueError(OWN)
        elif kind == "tap":
            spot = self.browser.find(a["on"])
            self.site()
            found = self.what("number", spot["local"])
        elif kind == "fill":
            spot = self.browser.find(a["on"])
            self.site()
            found = self.what("number", spot["local"], None, "pick")
            if found.get("state") != "ask" and a.get("enter") is True:
                found = self.what("number", spot["local"], None, True)
            # What he is about to write belongs to the question.
            if found.get("state") == "ask":
                found["about"] = [str(a.get("text", ""))[:220], *found["about"]]
        else:
            return None
        return self.gate(found) if found.get("state") == "ask" else None

    def gate(self, found, site=None, ident=None):
        site = self.site()[1] if site is None else site
        about = [str(t) for t in found["about"]][:6]
        key = ident or hashlib.sha256("\n".join([site, found["kind"], found["label"], *about]).encode()).hexdigest()[:20]
        return {"id": key, "kind": found["kind"], "label": found["label"], "site": site, "about": about}

    # --- signing in
    def form(self):
        self.front()
        where, site = self.site()
        if where.scheme != "https" and site not in ("localhost", "127.0.0.1"):
            raise ValueError("this page is not secure (no https), so nobody should sign in here")
        self.browser.settle(3)
        self.frame = None
        found = self.browser.run(SIGN)
        if found.get("problem"):
            if not found.get("none"):
                raise ValueError(found["problem"])
            # Many websites let another one ask for the password, in a frame. Then that is the name you have to see.
            for e in self.browser.run("return [...document.querySelectorAll('iframe')].filter((f) => { const r = f.getBoundingClientRect(); return r.width >= 120 && r.height >= 60 && (!f.checkVisibility || f.checkVisibility({ opacityProperty: true, visibilityProperty: true })); }).slice(0, 6)"):
                frame = next(iter(e.values()))
                try:
                    self.browser.enter(frame)
                    inside, its = self.browser.run(SIGN), self.place()
                except ValueError:
                    continue
                if inside.get("fields") and (its.scheme == "https" or its.hostname in ("localhost", "127.0.0.1")):
                    self.frame = frame
                    self.browser.top()
                    return {"site": its.hostname, "fields": inside["fields"]}
            self.browser.top()
            raise ValueError(found["problem"])
        return {"site": site, "fields": found["fields"]}

    def place(self):
        """Where the frame he is in comes from. A page cannot fake its own "location"."""
        return urlparse(self.browser.run("return location.href"))

    def sign(self, site, values):
        """Puts what his colleague typed into the page. The words are used here and nowhere else."""
        b = self.browser
        self.front()
        b.enter(self.frame)
        if (self.place().hostname if self.frame else self.site()[1]) != site:
            raise ValueError("the page changed in the meantime")
        fields, before = [], b.run("return (window.__sign || []).map((g) => g.length)")
        kinds = b.run("return (window.__sign || []).map((g) => (g.secret ? 'secret' : 'name'))")
        if not before or len(before) != len(values):
            raise ValueError("the page changed in the meantime")
        try:
            for i, value in enumerate(values):
                value = CODES.sub("", str(value))[:300]
                parts = list(value) if before[i] > 1 else [value]
                for n, part in enumerate(parts[:before[i]]):
                    box = b.run(BOX, i, n)
                    if not box:
                        raise ValueError("the page changed in the meantime")
                    ident = next(iter(box.values()))
                    if before[i] == 1:
                        b.ask("WebDriver:ElementClear", id=ident)
                    b.ask("WebDriver:ElementSendKeys", id=ident, text=part)
                    fields.append(ident)
            try:
                b.ask("WebDriver:ElementSendKeys", id=fields[-1], text="\ue007")
            except ValueError:
                pass  # Some pages go on by themselves after the last digit.
            for _ in range(28):
                time.sleep(.25)
                try:
                    if not b.run(BOX, len(values) - 1, 0) or not b.run("return (window.__sign || []).flat().some((e) => e.isConnected && e.getClientRects().length)"):
                        break
                except ValueError as e:
                    # The frame is gone: you are in.
                    if "discarded" in str(e) or "no such" in str(e):
                        break
                    continue
        except ValueError as e:
            # Messages of the browser could repeat what was typed.
            raise ValueError(str(e) if "in the meantime" in str(e) else "the page did not take it")
        finally:
            for _ in range(8):
                try:
                    b.run(WIPE, False)
                    break
                except ValueError:
                    time.sleep(.25)
        try:
            b.top()
        except ValueError:
            pass
        b.settle()
        return [CODES.sub("", str(v))[:300] for v, k in zip(values, kinds) if k != "name"]

    def forget(self, secrets, over):
        for frame in dict.fromkeys((self.frame, None)):
            for script, value in ((WIPE, over), (SCRUB, [s for s in secrets if len(s) > 3])):
                try:
                    self.browser.enter(frame)
                    self.browser.run(script, value)
                except ValueError:
                    pass
        try:
            self.browser.top()
        except ValueError:
            pass
