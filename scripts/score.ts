import type { Found } from '../server/find.ts';

/** box: where it really is on the screen. part: which part of the screen the close-up shows. Both left, top, width, height, from 0 to 1. */
export type Place = { name: string; what: string; box: [number, number, number, number]; part: [number, number, number, number] };

/** A first idea is good enough when the thing is inside the close-up that he takes around it. */
export const near = (at: { x: number; y: number }, p: Place) => Math.abs(at.x - p.box[0] - p.box[2] / 2) < .16 && Math.abs(at.y - p.box[1] - p.box[3] / 2) < .16;

/** Right when the middle is on the thing and the box is not much larger. Says how far off it is, on a screen of 1920 by 1080. */
export function onTarget(f: Found | null, p: Place): { ok: boolean; detail: string } {
  if (!f) return { ok: false, detail: 'not found' };
  const [x, y, w, h] = p.box, width = f.width * p.part[2], height = f.height * p.part[3];
  const dx = p.part[0] + f.x * p.part[2] + width / 2 - x - w / 2, dy = p.part[1] + f.y * p.part[3] + height / 2 - y - h / 2;
  const across = Math.round(dx * 1920), down = Math.round(dy * 1080), size = (width * height) / (w * h);
  return { ok: Math.abs(dx) < w / 2 && Math.abs(dy) < h / 2 && size < 4, detail: `${Math.abs(across)} px ${across < 0 ? 'left' : 'right'}, ${Math.abs(down)} px ${down < 0 ? 'up' : 'down'}${size >= 4 ? `, box ${size.toFixed(0)} times too large` : ''}` };
}
