/**
 * "What's this?", "Pourquoi c'est rouge ?": words that only make sense with something they point at.
 * Then he looks at once, without asking for a picture first. In all other cases he decides by himself if he needs one.
 */
const NOT = /\b(this|that) (morning|evening|afternoon|week|month|year|time|weekend|summer|winter|way)\b|\bthat('s| is) (all|it|fine|good|great|right|ok|okay|enough)\b|\b(ce|cette|cet) (matin|soir|semaine|mois|ann[ée]e|fois|nuit|apr[èe]s|week)|\b[çc]a (va|marche bien|suffit|me va|ira)\b|\bc.est (bon|bien|ok|tout|parfait|super|fini|cool)\b|\bcomment [çc]a va\b/i;
const EN = /\b(what|why|how|who|where|which|explain|read|translate|fix|check|describe|summari[sz]e|tell me about|look at|is|does|can|should|help|mean)\b.*\b(this|that|these|those|here|it here|over there)\b|^\W*(and )?(this|that|these|those)( one)?\W*$|\bi'?m pointing\b|\bmy (mouse|cursor|pointer)\b/i;
const FR = /(\b(quoi|pourquoi|comment|qui|o[uù]|quel(le)?s?|explique|lis|traduis|corrige|v[ée]rifie|d[ée]cris|r[ée]sume|parle.moi|regarde|sert|veut dire|signifie|aide)\b|est-ce que|c.est).*\b(ce(tte|t|s)?|ceci|cela|celui|celle|ceux|ici|l[àa])(?!\p{L})|(\b(quoi|pourquoi|comment|explique|lis|traduis|corrige|v[ée]rifie|r[ée]sume|regarde|sert|veut dire)\b).*(?<!\p{L})[çc]a(?!\p{L})|^\W*(et )?([çc]a|celui-l[àa]|celle-l[àa]|celui-ci|celle-ci)\W*$|\bpourquoi c.est (rouge|vert|jaune|gris|bleu|barr[ée]|bloqu[ée]|en rouge)|\b(ma souris|mon curseur|je pointe|je montre)\b/iu;
export const pointsAt = (text: string) => { const t = text.replace(/[’`]/g, "'"); return !NOT.test(t) && (EN.test(t) || FR.test(t)) || /\bwhy is (this|it|that) (red|green|yellow|grey|gray|blue|crossed|locked)\b/i.test(t); };

/** A close-up with a ring around the exact spot, so that there is no doubt which of several things is meant. */
export const RING = '#ff2bd6';
export function ring(g: CanvasRenderingContext2D, x: number, y: number) {
  for (const [width, colour] of [[7, '#fff'], [3.5, RING]] as const) {
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.beginPath();
    g.arc(x, y, 30, 0, Math.PI * 2);
    g.stroke();
  }
}
