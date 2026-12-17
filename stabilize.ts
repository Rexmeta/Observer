// Display coordinates only. Never feed back into tracking, cuts or analysis.
export class OverlayFilter {
  private time = -1;
  private track = 0;
  private values: number[] = [];
  private cursor = 0;
  private gain = 1;
  begin(track: number, time: number, reset = false) {
    const elapsed = time - this.time;
    if (reset || !track || track !== this.track || elapsed < 0 || elapsed > 250)
      this.values.length = 0;
    this.gain = 1 - Math.exp(-elapsed / 85);
    this.time = time;
    this.track = track;
    this.cursor = 0;
  }
  endFace(hasBody: boolean) {
    if (!hasBody && this.values.length > this.cursor)
      this.values.length = this.cursor;
  }
  point(value: number, scale: number) {
    const i = this.cursor++,
      previous = this.values[i];
    const distance = Math.abs(previous - value) * scale;
    // Follow deliberate motion immediately, blend subpixel noise.
    const alpha = Math.min(
      1,
      this.gain + (1 - this.gain) * Math.max(0, (distance - 1) / 4),
    );
    return (this.values[i] =
      previous === undefined || alpha === 1
        ? value
        : previous + alpha * (value - previous));
  }
}
