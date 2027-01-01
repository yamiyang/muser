import { createSemantics, type SemanticItem } from 'motmot';
import { Button, Input, Textarea, AutoComplete, Switch, Checkbox, Select } from 'motmot-ui/layers';
import type { Action, Pen, Reading } from './design';
import { t } from './locale';

// The page can paint a strip larger than the device on touch screens. Keep the
// last strip so composited scrolling can update semantics without repainting.
type OrderedItem = SemanticItem & { order?: number };
interface Strip {
  page: string;
  top: number;
  width: number;
  bar: number;
  header: Action[];
  actions: Action[];
  readings: Reading[];
  controls: OrderedItem[];
  canScroll: boolean;
}

export class PageSemantics {
  private bridge;
  private strip?: Strip;
  private ids = new Map<string, string>();
  private sequence = 0;
  private fonts = new Map<string, string>();
  private enabled = true;
  private pen?: Pen;
  controls: OrderedItem[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.bridge = createSemantics(canvas, { name: 'Motmot', fixed: true, pointer: 'host' });
    const { root } = this.bridge;
    root.id = 'motmot-page';
    root.style.opacity = '1';
    // The mirror handles focused/assistive activation. Physical pointer
    // gestures still go through the same Canvas hit-test and press/release path.
    for (const type of ['pointerdown', 'mousedown', 'mousemove', 'mouseup', 'click'] as const) {
      root.addEventListener(type, (e) => {
        if (
          !(e.target instanceof HTMLElement) ||
          e.target.dataset.selectable ||
          (type === 'click' && !e.detail)
        )
          return;
        if (type === 'mousedown') {
          e.preventDefault();
          canvas.focus({ preventScroll: true });
        }
        const ev =
          type === 'pointerdown' ? new PointerEvent(type, e as PointerEvent) : new MouseEvent(type, e);
        if (!canvas.dispatchEvent(ev)) e.preventDefault();
        e.stopPropagation();
      });
    }
  }

  begin(pen: Pen) {
    this.pen = pen;
    this.controls = [];
  }
  // Mirror public control labels, never form values or password controls.
  control(id: string, element: unknown, bounds: NonNullable<SemanticItem['bounds']>) {
    const order = this.pen?.order;
    if (element instanceof Input || element instanceof Textarea || element instanceof AutoComplete) {
      if (element.props.password) return;
      const name =
        id === 'identity' ? t('昵称', 'Display name') : element.props.label || element.props.placeholder;
      if (name)
        this.controls.push({
          id,
          role: 'textbox',
          name,
          bounds,
          order,
          disabled: !element.interactive,
          focus: () => element.focus(),
          shortcut: id === 'search' ? 'Control+k Meta+k' : undefined,
        });
    } else if (
      element instanceof Button ||
      element instanceof Switch ||
      element instanceof Checkbox ||
      element instanceof Select
    ) {
      const toggle = element instanceof Switch || element instanceof Checkbox;
      const role =
        element instanceof Button
          ? 'button'
          : element instanceof Switch
          ? 'switch'
          : element instanceof Checkbox
          ? 'checkbox'
          : 'combobox';
      const name =
        element instanceof Button
          ? element.props.text
          : element instanceof Checkbox
          ? t('复选框', 'Checkbox')
          : element instanceof Switch
          ? id === 'enabled'
            ? t('接收产品更新', 'Receive product updates')
            : t('开关', 'Switch')
          : id === 'job'
          ? t('工作方向', 'Role')
          : (element instanceof Select && element.props.placeholder) || t('选择器', 'Select');
      if (name)
        this.controls.push({
          id,
          role,
          name,
          bounds,
          order,
          disabled: !element.interactive,
          checked: toggle ? !!element.props.value : undefined,
          focus: () => element.focus(),
          press: () => {
            if (!element.disposed && element.interactive) {
              element.focus();
              element.activate(bounds.width / 2, bounds.height / 2);
            }
          },
        });
    }
  }
  commit(strip: Strip, offset: number) {
    if (!this.enabled) return;
    this.pen = undefined;
    this.strip = strip;
    this.follow(offset);
  }
  clear() {
    if (!this.enabled) return;
    this.strip = undefined;
    this.ids.clear();
    this.fonts.clear();
    this.bridge.commit([], { width: innerWidth, height: innerHeight });
  }
  destroy() {
    this.enabled = false;
    this.strip = undefined;
    this.bridge.destroy();
  }

  follow(offset: number) {
    const frame = this.strip;
    if (!frame) return;
    const height = innerHeight;
    const items: OrderedItem[] = [];
    const keys = new Map<string, string>();
    const fonts = new Map<string, string>();
    // IDs persist across scrolling, hover and relayout of the surrounding
    // strip. A removed item cannot be reactivated via a stale reference.
    const id = (key: string) => {
      let unique = key;
      for (let i = 1; keys.has(unique); i++) unique = key + '#' + i;
      const value = this.ids.get(unique) ?? 'p' + ++this.sequence;
      keys.set(unique, value);
      return value;
    };
    const clip = (x: number, y: number, w: number, h: number, header = false) => {
      const left = Math.max(0, x);
      const top = Math.max(header ? 0 : frame.bar, y);
      const width = Math.min(frame.width, x + w) - left;
      const bottom = Math.min(height, y + h);
      if (width <= 0 || bottom <= top) return;
      return { x: left, y: top, width, height: bottom - top };
    };
    const button = (a: Action, header = false) => {
      const bounds = clip(a.x, header ? a.y : a.y - offset, a.w, a.h, header);
      if (!bounds) return;
      const key =
        (header ? 'navigation' : frame.page) +
        '#' +
        a.label +
        '@' +
        Math.round(a.x) +
        ',' +
        Math.round(a.y + (header ? 0 : frame.top));
      items.push({
        role: 'button',
        id: id(key),
        name: a.label,
        bounds,
        order: a.order,
        press: () => a.run(a.x + a.w / 2, a.y + a.h / 2),
      });
    };
    for (const a of frame.header) button(a, true);
    const headerCount = items.length;
    for (const a of frame.actions) button(a);
    for (const control of frame.controls) {
      const b = control.bounds!;
      const bounds = clip(b.x, b.y - offset, b.width, b.height);
      if (bounds) items.push({ ...control, id: id(frame.page + '#control:' + control.id), bounds });
    }
    for (const line of frame.readings) {
      const { x, y, w, h, role, label } = line;
      if (!label.trim() || y - offset + h / 2 < frame.bar || y - offset + h / 2 >= height) continue;
      const bounds = clip(x, y - offset, w, h);
      if (!bounds) continue;
      // A button already supplies its accessible name. Avoid a second
      // readable caption and never put a selectable line above a control.
      const cx = x + w / 2,
        cy = y + h / 2;
      if (frame.actions.some((a) => cx >= a.x && cx < a.x + a.w && cy >= a.y && cy < a.y + a.h)) continue;
      const key = frame.page + '#' + role + '@' + Math.round(x) + ',' + Math.round(y + frame.top);
      const token = id(key);
      items.push({ id: token, role, name: label, bounds, order: line.order });
      if (line.font && (frame.page.startsWith('docs/') || role === 'code')) fonts.set(token, line.font);
    }
    // Preserve paint order, keeping the contents sidebar separate from the
    // article. Sorting by screen y would interleave sidebar links and code.
    const body = items.splice(headerCount).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    items.push(...body);
    if (frame.canScroll)
      items.push({
        role: 'scroll',
        id: id(frame.page + '#page'),
        name: t('页面', 'Page'),
        scroll: (deltaY) => window.scrollBy(0, deltaY),
      });
    this.bridge.commit(items, { width: frame.width, height });
    // Match the CSS text metrics to the actual glyph positions, never the
    // backing-store pixels. Read/write no layout metrics in this path.
    if (fonts.size || this.fonts.size) {
      const children = this.bridge.root.querySelectorAll<HTMLElement>('[data-motmot-id]');
      children.forEach((el) => {
        const key = el.dataset.motmotId!;
        const font = fonts.get(key);
        if (font === this.fonts.get(key)) return;
        if (font) {
          el.style.font = font;
          el.style.whiteSpace = 'pre';
          el.dataset.selectable = 'true';
        } else {
          el.style.removeProperty('font');
          delete el.dataset.selectable;
        }
      });
    }
    this.ids = keys;
    this.fonts = fonts;
  }
}
