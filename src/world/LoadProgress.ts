/**
 * LoadProgress.ts — turns "file X has downloaded N of M bytes" reports into one
 * overall percentage for the loading bar.
 *
 * Pure logic (no Babylon.js, no DOM), so it is unit-tested in tests/.
 *
 * Each file counts equally. A file contributes its downloaded fraction while it
 * is loading and 1 once it has finished (or failed: a missing asset must never
 * leave the bar stuck below 100 %).
 */
export class LoadProgress {
  /** Fraction (0–1) loaded for each file, by file key. */
  private readonly fractions = new Map<string, number>();

  constructor(
    fileKeys: string[],
    /** Called with the overall fraction (0–1) every time it changes. */
    private readonly onChange: (fraction: number) => void = () => {},
  ) {
    for (const key of fileKeys) {
      this.fractions.set(key, 0);
    }
  }

  /** Report a download progress event for one file. */
  report(key: string, loadedBytes: number, totalBytes: number): void {
    if (!this.fractions.has(key) || totalBytes <= 0) {
      return;
    }
    const fraction = Math.min(1, Math.max(0, loadedBytes / totalBytes));
    // Never let a file's progress go backwards.
    this.fractions.set(key, Math.max(fraction, this.fractions.get(key) ?? 0));
    this.onChange(this.overall());
  }

  /** Mark one file as finished (successfully or not). */
  finish(key: string): void {
    if (!this.fractions.has(key)) {
      return;
    }
    this.fractions.set(key, 1);
    this.onChange(this.overall());
  }

  /** Overall fraction from 0 to 1. With no files at all, loading is complete. */
  overall(): number {
    if (this.fractions.size === 0) {
      return 1;
    }
    let sum = 0;
    for (const fraction of this.fractions.values()) {
      sum += fraction;
    }
    return sum / this.fractions.size;
  }
}
