import type { Brush } from 'motmot/core';
import { layoutText, brushMeasure } from 'motmot-text';
import { richLayout, type Inline } from './rich';
import type { Statistics } from './tree';

// A fixed-size row need not shape text until it enters the window. For a
// single line, defer grapheme segmentation and caret tables until selection.
export class Label {
  private wrapped?: ReturnType<typeof layoutText>;
  private advance?: number;
  rich?: ReturnType<typeof richLayout>;
  constructor(
    readonly value: string,
    readonly font: string,
    readonly lineHeight: number,
    readonly limit: number,
    private brush: Brush,
    private ratio: number,
    private stats: Statistics,
    readonly runs?: readonly Inline[],
    readonly align?: 'left' | 'right' | 'center'
  ) {}
  withValue(value: string, runs?: readonly Inline[], limit = this.limit) {
    return new Label(
      value,
      this.font,
      this.lineHeight,
      limit,
      this.brush,
      this.ratio,
      this.stats,
      runs,
      this.align
    );
  }
  offset(width: number) {
    if (!this.align || this.align === 'left') return 0;
    return Math.max(0, this.limit - width) * (this.align === 'center' ? 0.5 : 1);
  }
  lineOffset(row: number) {
    return this.align ? this.offset(this.box.lines[row].width) : 0;
  }
  private measure() {
    if (this.advance !== undefined) return;
    this.stats.measured++;
    if (this.runs) {
      this.wrapped = this.rich = richLayout(
        this.value,
        this.runs,
        this.font,
        this.brush,
        this.ratio,
        this.limit,
        this.lineHeight
      );
      if (this.align) {
        for (const part of this.rich.parts)
          part.x += this.offset(this.rich.lines[this.rich.rowAt(part.y)].width);
      }
      this.advance = this.wrapped.width;
      return;
    }
    const measure = brushMeasure(this.brush, this.ratio, this.font);
    if (!/[\r\n]/.test(this.value)) {
      const advance = measure(this.value);
      if (advance <= this.limit) {
        this.advance = advance;
        return;
      }
    }
    this.wrapped = layoutText(this.value, { width: this.limit, lineHeight: this.lineHeight, measure });
    this.advance = this.wrapped.width;
  }
  get width() {
    this.measure();
    return this.advance!;
  }
  get height() {
    this.measure();
    return this.wrapped?.height ?? this.lineHeight;
  }
  get single() {
    this.measure();
    return !this.wrapped;
  }
  get box() {
    this.measure();
    return (this.wrapped ??= layoutText(this.value, {
      width: this.limit,
      lineHeight: this.lineHeight,
      measure: brushMeasure(this.brush, this.ratio, this.font),
    }));
  }
}
