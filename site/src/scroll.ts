// Let the browser scroll a bounded canvas in document coordinates. Only the
// navigation stays fixed. The main canvas remains the target for all input.
export class ScrollWindow {
  private strip?: { top: number; height: number; header: HTMLCanvasElement; ratio: number };

  constructor(private canvas: HTMLCanvasElement) {}

  get top() {
    return this.strip?.top ?? scrollY;
  }
  get height() {
    return this.strip?.height ?? innerHeight;
  }
  localY(y: number) {
    return this.strip ? y + scrollY - this.strip.top : y;
  }
  get header() {
    return this.strip?.header;
  }

  // Reuse the same backing store across swipes. Growing it in the first
  // scroll frame would stall the main thread on high-density displays.
  private capacity(width: number, ratio: number) {
    const maxHeight = Math.floor(Math.min(5120 / ratio, 6000000 / (width * ratio * ratio)));
    return Math.max(innerHeight, Math.min(Math.floor(innerHeight * 1.85), maxHeight));
  }

  reset() {
    if (!this.strip) return false;
    this.strip.header.remove();
    this.strip.header.width = 0;
    this.strip = undefined;
    this.canvas.style.removeProperty('position');
    this.canvas.style.removeProperty('top');
    return true;
  }

  // True means the existing pixels cover the new viewport, including room
  // for the next compositor scroll. Allow height-only browser toolbar changes.
  follow(width: number, ratio: number, length: number) {
    const viewport = innerHeight;
    const height = Math.min(length, this.capacity(width, ratio));
    if (height < viewport + 96) {
      this.reset();
      return false;
    }

    const y = Math.max(0, Math.min(scrollY, length - viewport));
    let strip = this.strip;
    if (
      strip &&
      strip.header.width === Math.round(width * ratio) &&
      strip.ratio === ratio &&
      strip.top + strip.height <= length &&
      strip.height >= viewport + 96
    ) {
      const margin = Math.min(100, (strip.height - viewport) / 5);
      const bottom = strip.top + strip.height;
      if (
        (strip.top === 0 || y >= strip.top + margin) &&
        (bottom === length || y + viewport <= bottom - margin)
      )
        return true;
    } else {
      const header = strip?.header ?? document.createElement('canvas');
      header.id = 'navigation';
      header.setAttribute('aria-hidden', 'true');
      header.width = Math.round(width * ratio);
      header.height = Math.round(65 * ratio);
      header.style.cssText =
        'position:fixed;top:0;left:0;pointer-events:none;width:' + width + 'px;height:65px';
      this.canvas.after(header);
      this.canvas.style.position = 'absolute';
      strip = this.strip = { header, ratio, height, top: 0 };
    }

    const extra = strip.height - viewport;
    const down = y + viewport / 2 >= strip.top + strip.height / 2;
    strip.top = Math.max(0, Math.min(length - strip.height, Math.round(y - extra * (down ? 0.3 : 0.7))));
    this.canvas.style.top = strip.top + 'px';
    return false;
  }
}
