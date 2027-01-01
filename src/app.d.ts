/** Present only inside the desktop app (see desktop/preload.ts) */
interface BuddyApp {
  /** Shows the window. up: his words and buttons go above him */
  ready(): Promise<{ compact: boolean; up: boolean } | null>;
  compact(on: boolean): void;
  /** He flies to where the full view will have him. Ends when he is there. */
  open(computer: boolean): Promise<void>;
  /** The window takes the size of the full view. Answers where he was, in pixels of the new window. */
  grow(): Promise<{ x: number; y: number } | null>;
  /** The window becomes small around this place, then he flies back to where he lives. */
  shrink(x: number, y: number): Promise<void>;
  /** Moves the full view to your next screen */
  other(): Promise<void>;
  onScreens(f: (count: number) => void): void;
  move(dx: number, dy: number): void;
  /** Carried by hand: the app moves him smoothly. pull is in pixels, toss in pixels per ms. */
  hold(): void;
  pull(dx: number, dy: number): void;
  toss(vx: number, vy: number): void;
  /** True when a whole screen is shared, so that he can go to a place on it */
  canShow(): Promise<boolean>;
  /** He flies next to this place (from 0 to 1 of the shared screen) and puts his thread around it. lines: it follows where these begin and end. above, below: free space, which it runs in the middle of. */
  show(place: { x: number; y: number; width: number; height: number; lines?: { top: number; bottom: number; left: number; right: number }[]; above?: number; below?: number }): void;
  /** He sets off towards this place, without his thread yet. */
  approach(x: number, y: number): void;
  /** Takes his thread back. stay: he waits there instead of flying home. */
  unshow(stay: boolean): void;
  /** Where the mouse rested longest in these last ms, or where it rested last, from 0 to 1 of the shared screen. Null when it was elsewhere, or on him. */
  pointed(since: number, last: boolean): Promise<{ x: number; y: number } | null>;
  /** Where he is on the shared screen, from 0 to 1. Null when he is not on it. */
  where(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  /** He has arrived. x and y: the direction of what he shows, from -1 to 1 */
  onThere(f: (x: number, y: number) => void): void;
  still(): void;
  /** The places that react to the mouse. Everywhere else, clicks go to what is behind him. */
  zones(list: { x: number; y: number; width: number; height: number; round: boolean }[]): void;
  onSide(f: (up: boolean) => void): void;
  onOver(f: (over: boolean) => void): void;
  onMotion(f: (m: { vx: number; vy: number; hitX: boolean; hitY: boolean; landed: boolean }) => void): void;
  moved(): void;
  hide(): void;
  /** Saves one of his files in your Downloads, then opens it, or shows it if it is not a plain document. */
  take(name: string): Promise<boolean>;
  /** Fetches a file so it can be dragged out of the app */
  prepare(name: string): void;
  carry(name: string): void;
  /** Brings over what you are dragging on his screen. Then `carryOut` puts it in your hand, as a file of your own computer. */
  lift(): Promise<{ files: string[]; left: number }>;
  carryOut(): void;
  /** Tells you his news when you can't hear or see him. text: null means no notification, title: null means you have seen it. */
  news(title: string | null, text: string | null, muted: boolean): void;
  onSettings(f: () => void): void;
  minimize(): void;
  /** Fills the screen with the full view, or goes back */
  fill(): void;
  onBig(f: (big: boolean) => void): void;
  sources(): Promise<{ id: string; name: string; picture: string }[]>;
  choose(id: string): void;
  onSummon(f: () => void): void;
}
interface Window { buddyApp?: BuddyApp }
