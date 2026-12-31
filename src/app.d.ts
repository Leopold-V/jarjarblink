/** Present only inside the desktop app (see desktop/preload.ts) */
interface BuddyApp {
  /** Shows the window. up: his words and buttons go above him */
  ready(): Promise<{ compact: boolean; up: boolean } | null>;
  compact(on: boolean): void;
  move(dx: number, dy: number): void;
  /** The places that react to the mouse. Everywhere else, clicks go to what is behind him. */
  zones(list: { x: number; y: number; width: number; height: number; round: boolean }[]): void;
  onSide(f: (up: boolean) => void): void;
  onOver(f: (over: boolean) => void): void;
  moved(): void;
  hide(): void;
  minimize(): void;
  sources(): Promise<{ id: string; name: string; picture: string }[]>;
  choose(id: string): void;
  onSummon(f: () => void): void;
}
interface Window { buddyApp?: BuddyApp }
