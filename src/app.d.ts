/** Present only inside the desktop app (see desktop/preload.ts) */
interface BuddyApp {
  isCompact(): Promise<boolean>;
  compact(on: boolean): void;
  move(dx: number, dy: number): void;
  moved(): void;
  hide(): void;
  minimize(): void;
  sources(): Promise<{ id: string; name: string; picture: string }[]>;
  choose(id: string): void;
  onSummon(f: () => void): void;
}
interface Window { buddyApp?: BuddyApp }
