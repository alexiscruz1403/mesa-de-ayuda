/** Sends "escribiendo…" while someone writes (SPEC §5.4), as a heartbeat the receiver can trust. */

/** While the person keeps writing, `typing:start` is repeated this often. */
export const TYPING_HEARTBEAT_MS = 2000;
/** A pause this long ends the signal with `typing:stop`. */
export const TYPING_IDLE_MS = 3000;

/**
 * The receiver drops a typist after 6 s without a signal, so a single `typing:start` is not
 * enough: continuous writing (or short pauses) would hide the indicator for good. `touch()` on
 * every keystroke sends a start at most every 2 s and a stop after 3 s of silence.
 */
export class TypingSender {
  private typing = false;
  private lastStart = 0;
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly emit: (event: 'typing:start' | 'typing:stop') => void,
    private readonly now: () => number = Date.now,
  ) {}

  touch(): void {
    const now = this.now();
    if (!this.typing || now - this.lastStart >= TYPING_HEARTBEAT_MS) {
      this.typing = true;
      this.lastStart = now;
      this.emit('typing:start');
    }
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), TYPING_IDLE_MS);
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (!this.typing) return;
    this.typing = false;
    this.emit('typing:stop');
  }
}
