import type { Lang } from './voice.ts';

/**
 * The hosted demo, as the visitor sees it. The server says demo mode is on
 * (/api/info); only then does any of this appear. In normal use there is no
 * banner, no presence socket, and nothing is cleared.
 *
 * The server decides when the visit ends. This page only says that it is here
 * (the presence socket), that the visitor did something, and shows the warning
 * with a way to stay.
 */

const KEYS = ['languages', 'given', 'simple', 'settings', 'reminders'];

/**
 * A new visit in this browser: what a previous visitor left here (reminders,
 * settings, language, what was given) goes before the app reads any of it.
 * The server leaves the visit's name in a cookie the page can read; it opens
 * nothing, the key to the visit stays in a cookie the page cannot read.
 * Called first thing in main.ts. Without that cookie, nothing happens.
 */
export function clearDemoStorage() {
  try {
    const visit = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith('jarjarblink_demo_visit='))?.slice('jarjarblink_demo_visit='.length);
    if (!visit || localStorage.getItem('demoVisit') === visit) return;
    for (const key of KEYS) localStorage.removeItem(key);
    localStorage.setItem('demoVisit', visit);
  } catch { /* storage may be off */ }
}

const WORDS = {
  en: {
    text: (minutes: number) => `This is a shared demo for the hackathon. Everything is erased when you leave, or after ${minutes} minutes without activity. In normal use, Jarjarblink has a machine of his own for you, and keeps everything.`,
    warn: (seconds: number) => `Still there? Everything is erased in ${seconds} seconds.`,
    warnMax: (seconds: number) => `This visit ends in ${seconds} seconds, and everything is erased then.`,
    stay: "I'm still here",
    ended: 'This visit is over, and everything from it has been erased.',
    again: 'Start again',
    busy: 'Somebody else is trying Jarjarblink now, or the demo is being erased for the next visitor.',
  },
  fr: {
    text: (minutes: number) => `Ceci est une démo partagée pour le hackathon. Tout est effacé quand tu pars, ou après ${minutes} minutes sans activité. En usage normal, Jarjarblink a sa propre machine pour toi et garde tout.`,
    warn: (seconds: number) => `Toujours là ? Tout est effacé dans ${seconds} secondes.`,
    warnMax: (seconds: number) => `Cette visite se termine dans ${seconds} secondes, et tout sera effacé.`,
    stay: 'Je suis toujours là',
    ended: 'Cette visite est terminée, et tout ce qui s’y trouvait a été effacé.',
    again: 'Recommencer',
    busy: 'Quelqu’un d’autre essaie Jarjarblink, ou la démo est en train d’être effacée pour le prochain visiteur.',
  },
};

/** language: read again each time, so changing it changes the banner too. */
export function startDemo(language: () => Lang, idleMinutes = 10) {
  const banner = document.createElement('section');
  banner.id = 'demo';
  banner.setAttribute('role', 'status');
  const words = document.createElement('p');
  const stay = document.createElement('button');
  stay.className = 'main';
  stay.hidden = true;
  banner.append(words, stay);
  document.body.append(banner);

  let warning: { why: string; until: number } | null = null;
  let over = false;
  const draw = () => {
    const w = WORDS[language()];
    if (warning) {
      const seconds = Math.max(0, Math.ceil((warning.until - Date.now()) / 1000));
      words.textContent = `${warning.why === 'max' ? w.warnMax(seconds) : w.warn(seconds)} ${w.text(idleMinutes)}`;
      stay.textContent = w.stay;
      stay.hidden = warning.why === 'max';
      banner.classList.add('warn');
    } else {
      words.textContent = w.text(idleMinutes);
      stay.hidden = true;
      banner.classList.remove('warn');
    }
  };
  draw();
  setInterval(draw, 1000);

  let socket: WebSocket | null = null;
  let tries = 0;
  let lastSent = 0;
  const send = (type: string) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type })); };
  stay.onclick = () => { warning = null; draw(); send('stay'); void fetch('/api/demo/stay', { method: 'POST', headers: { 'X-Buddy': '1' } }).catch(() => {}); };
  // What the visitor does counts; the page asking by itself never does. Said at most every 20 seconds.
  const did = () => { const at = Date.now(); if (warning || at - lastSent > 20_000) { lastSent = at; send('activity'); } if (warning?.why === 'idle') { warning = null; draw(); } };
  addEventListener('pointerdown', did, true);
  addEventListener('keydown', did, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) did(); });

  const ended = (busy: boolean) => {
    if (over) return;
    over = true;
    const w = WORDS[language()];
    const veil = document.createElement('section');
    veil.id = 'demoOver';
    const text = document.createElement('p');
    text.textContent = busy ? w.busy : w.ended;
    const again = document.createElement('button');
    again.className = 'main';
    again.textContent = w.again;
    again.onclick = () => location.reload();
    veil.append(text, again);
    document.body.append(veil);
    again.focus();
  };

  const connect = () => {
    if (over) return;
    const ws = (socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/demo/presence`));
    ws.onopen = () => { tries = 0; };
    ws.onmessage = (e) => {
      if (socket !== ws) return;
      let m: { type?: string; why?: string; secondsLeft?: number };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.type === 'warn') { warning = { why: m.why ?? 'idle', until: Date.now() + (m.secondsLeft ?? 0) * 1000 }; draw(); }
      else if (m.type === 'active') { warning = null; draw(); }
      else if (m.type === 'reset') ended(false);
    };
    ws.onclose = () => {
      if (socket !== ws || over) return;
      // A reload or a brief loss of connection keeps the visit: come back at
      // once. If the visit is really over, the server refuses, and after a
      // few tries the page says so instead of pretending.
      if (++tries > 5) return ended(true);
      setTimeout(connect, 1000);
    };
  };
  connect();
}
