import { Element, useElement } from 'motmot/core';
import { paintLandscape, skyColor } from './phone-landscape.js';

const hours = ['06:00', '10:00', '14:00', '18:00', '22:00'];
const places = [
  {
    name: ['桂林 · 漓江', 'Guilin · Li River'],
    short: ['漓江', 'Li River'],
    degrees: [12, 18, 22, 17, 14],
    skies: ['dawn', 'partly', 'sun', 'dusk', 'moon'],
  },
  {
    name: ['杭州 · 西湖', 'Hangzhou'],
    short: ['西湖', 'West Lake'],
    degrees: [6, 11, 15, 10, 5],
    skies: ['mist', 'sun', 'partly', 'partly', 'moon'],
  },
  {
    name: ['安徽 · 黄山', 'Huangshan'],
    short: ['黄山', 'Huangshan'],
    degrees: [2, 5, 7, 4, 1],
    skies: ['mist', 'cloud', 'partly', 'dusk', 'mist'],
  },
];
const weather = {
  dawn: ['朝霞', 'Sunrise'],
  partly: ['晴间多云', 'Partly cloudy'],
  sun: ['晴朗', 'Sunny'],
  dusk: ['晴朗的傍晚', 'Clear evening'],
  moon: ['晴夜', 'Clear night'],
  mist: ['薄雾', 'Light mist'],
  cloud: ['多云', 'Cloudy'],
};
const sans = '"Helvetica Neue", Helvetica, Arial, "PingFang SC", sans-serif';
const navy = '#102743';
const slate = '#52637b';
const blue = '#163fff';
const white = '#ffffff';
const full = Math.PI * 2;
const topColors = ['#a6c8e8', '#83c3f0', '#70b2ee', '#9daee3', '#0a1734'];

function label(c, value, x, y, size, weight, color, align = 'center') {
  c.font = weight + ' ' + size + 'px ' + sans;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(value, x, y);
}
function box(c, x, y, w, h, r, color) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = color;
  c.fill();
}
function statusBar(c, ink) {
  label(c, '9:41', 61, 29, 17, 650, ink);
  for (let i = 0; i < 4; i++) box(c, 276 + 4.6 * i, 31 - i * 2.6, 3.3, 4 + i * 2.6, 1, ink);
  c.strokeStyle = ink;
  c.lineWidth = 2.4;
  for (const radius of [3, 7, 11]) {
    c.beginPath();
    c.arc(310, 35, radius, -Math.PI * 0.75, -Math.PI * 0.25);
    c.stroke();
  }
  c.lineWidth = 1.2;
  c.beginPath();
  c.roundRect(325, 23, 24, 12, 3);
  c.stroke();
  box(c, 327, 25, 20, 8, 1, ink);
  box(c, 350.5, 27, 1.8, 4, 1, ink);
}

function temperature(c, degrees, color, offset) {
  c.save();
  c.translate(0, offset);
  c.font = '400 120px ' + sans;
  c.letterSpacing = '-5px';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const value = String(degrees);
  const metric = c.measureText(value);
  const x = 189 + (metric.actualBoundingBoxLeft - metric.actualBoundingBoxRight) / 2;
  c.fillStyle = color;
  c.fillText(value, x, 172);
  c.beginPath();
  c.arc(x + metric.actualBoundingBoxRight + 18, 182 - metric.actualBoundingBoxAscent, 9, 0, full);
  c.lineWidth = 4.8;
  c.strokeStyle = color;
  c.stroke();
  c.restore();
}

// Restrict the temperature roll to its own line. A change never overlays
// the two sets of digits, even when the user scrubs back through a selection.
function headline(c, city, time, en, travel, k) {
  const place = places[city];
  const previous = travel && k < 0.5;
  const night = previous ? travel.wasNight : time === 4;
  const ink = night ? white : navy;
  statusBar(c, ink);
  const name = place.name[+en];
  c.save();
  c.font = '600 27px ' + sans;
  const left = 195 - c.measureText(name).width / 2;
  c.save();
  c.translate(left - 4, 90);
  c.fillStyle = ink;
  c.fill(new Path2D('M-9 -1 L10 -10 L1 10 L-1 2Z'));
  c.restore();
  label(c, name, 207, 91, 27, 600, ink);
  c.restore();
  c.save();
  c.beginPath();
  c.rect(0, 115, 390, 117);
  c.clip();
  const current = place.degrees[time];
  const digits = [];
  const draw = (value, offset) => {
    if (Math.abs(offset) >= 117) return;
    temperature(c, value, ink, offset);
    digits.push({ value, offset });
  };
  if (travel && (travel.digits.length > 1 || travel.digits[0].value !== current)) {
    // Continue any partially visible rows when a scrub reverses direction.
    const incoming = travel.digits.find((row) => row.value === current);
    const offsets = travel.digits.map((row) => row.offset);
    const target = incoming?.offset ??
      (current > travel.degrees ? Math.max(...offsets) + 117 : Math.min(...offsets) - 117);
    for (const row of travel.digits) draw(row.value, row.offset - k * target);
    if (!incoming) draw(current, (1 - k) * target);
  } else draw(current, 0);
  c.restore();
  label(c, weather[place.skies[time]][+en], 195, 251, 21, 500, ink);
  return digits;
}

// Monoline forecast symbols are drawn at the panel's native pixel ratio.
const symbols = {
  sun: 'M0 -8A8 8 0 1 0 0 8A8 8 0 1 0 0 -8 M0 -16V-12 M0 12V16 M-16 0H-12 M12 0H16 M-11.3 -11.3L-8.5 -8.5 M8.5 8.5L11.3 11.3 M-11.3 11.3L-8.5 8.5 M8.5 -8.5L11.3 -11.3',
  moon: 'M11 6A13 13 0 1 1 -5 -13A14 14 0 0 0 11 6Z M6 -13V-6 M2.5 -9.5H9.5 M13 -4V-1 M11.5 -2.5H14.5',
  cloud: 'M-9 10A6 6 0 0 1 -10 -2A10 10 0 0 1 9 -3A6.5 6.5 0 0 1 10 10Z',
  partly:
    'M-12 0A7 7 0 1 1 1 -5 M-6 -16V-14 M-16 -6H-14 M-14 -14L-12 -12 M-9 12A5 5 0 1 1 -8 2A8 8 0 0 1 7 1A5.5 5.5 0 1 1 9 12Z',
  mist: 'M-14 -9H9 M-10 -3H15 M-14 3H10 M-9 9H12',
  dawn: 'M-10 6A10 10 0 0 1 10 6 M-16 6H16 M-10 12H10 M-13 -6L-10 -3 M10 -3L13 -6 M0 -9V-13 M-16 0L-14 1 M14 1L16 0',
  dusk: 'M-11 4A11 11 0 0 1 11 4 M-16 4H16 M-12 10H12 M-6 15H6',
};
const paths = new Map();
function icon(c, sky, x, y, color) {
  if (!paths.has(sky)) paths.set(sky, new Path2D(symbols[sky]));
  c.save();
  c.translate(x, y);
  c.lineWidth = 2.35;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = color;
  c.stroke(paths.get(sky));
  c.restore();
}

// A single retained print spans the sky and the illustrated landscape.
// The costly mountain paths only run once per distinct selection.
class Landscape extends Element {
  render() {
    return ({ ctx: c }) => {
      const { city, time } = this.props;
      c.scale(this.PR, this.PR);
      const sky = c.createLinearGradient(0, 0, 0, 275);
      sky.addColorStop(0, topColors[time]);
      sky.addColorStop(1, skyColor(time));
      c.fillStyle = sky;
      c.fillRect(0, 0, 390, 275);
      paintLandscape(c, city, time, 0, 275, 390, 303);
    };
  }
}

class Backdrop extends Element {
  render() {
    const landscape = useElement(Landscape, { key: 'art', width: 390, height: 578 });
    return ({ ctx: c }) => {
      const { city, time, previous, direction, k } = this.props;
      const pr = this.PR;
      const x = (direction * Math.round(390 * (1 - k) * pr)) / pr;
      landscape({ city, time }).paste({ x, y: 0 });
      if (previous && k < 1) {
        c.save();
        if (!direction) c.globalAlpha = 1 - k;
        c.drawImage(previous, (x - 390 * direction) * pr, 0);
        c.restore();
      }
    };
  }
}

function sheet(c, place, en, pr) {
  c.save();
  c.shadowColor = '#091f4820';
  c.shadowBlur = 14 * pr;
  c.shadowOffsetY = -4 * pr;
  box(c, 0, 536, 390, 356, 36, white);
  c.restore();
  label(c, en ? 'Hourly' : '逐时预报', 32, 567, 21, 600, navy, 'left');
  const hi = Math.max(...place.degrees),
    lo = Math.min(...place.degrees);
  label(
    c,
    en ? 'High ' + hi + '°   Low ' + lo + '°' : '最高 ' + hi + '°   最低 ' + lo + '°',
    358,
    568,
    16,
    500,
    slate,
    'right'
  );
  box(c, 22, 738, 346, 56, 28, '#edf1f7');
  box(c, 128, 826, 134, 5, 2.5, navy);
}

function detail(c, field, title, sky, degrees, selected) {
  if (field === 'city') {
    label(c, title, 57, 29, 18, selected ? 650 : 500, selected ? blue : slate);
    return;
  }
  const ink = selected ? white : navy;
  label(c, title, 34, 25, 16, 500, selected ? white : slate);
  icon(c, sky, 34, 61, ink);
  label(c, degrees + '°', 35, 101, 23, 550, ink);
}

class Choice extends Element {
  created() {
    this.addEventListener('click', () => {
      const { field, index, act } = this.props;
      act(field, index);
    });
    this.addEventListener('mousedown', () => {
      const { field, index, hold } = this.props;
      hold(field, index);
    });
  }
  render() {
    return ({ ctx: c }) => {
      const { field, title, sky, degrees } = this.props;
      c.scale(this.PR, this.PR);
      detail(c, field, title, sky, degrees, false);
    };
  }
}

// Slide a single highlight over stationary, independently hittable cells.
// Its clip also reveals the contrasting text as the edge crosses each label.
function highlight(c, pr, field, position, held, options) {
  const hour = field === 'time';
  const [x, y, w, h, dx, dy, r] = hour ? [25, 591, 68, 126, 2, 3, 28] : [24, 738, 114, 56, 2, 4, 24];
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.roundRect(position * w + dx, dy, w - 2 * dx, h - 2 * dy, r);
  c.save();
  if (hour) {
    c.shadowColor = '#163fff30';
    c.shadowBlur = 8 * pr;
    c.shadowOffsetY = 4 * pr;
  } else {
    c.shadowColor = '#10152a25';
    c.shadowBlur = 4 * pr;
    c.shadowOffsetY = pr;
  }
  c.fillStyle = hour ? blue : white;
  c.fill();
  c.restore();
  c.save();
  c.clip();
  for (let i = Math.floor(position); i <= Math.ceil(position); i++) {
    const { title, sky, degrees } = options[i];
    c.save();
    c.translate(i * w, 0);
    detail(c, field, title, sky, degrees, true);
    c.restore();
  }
  c.restore();
  if (held >= 0) {
    c.beginPath();
    c.roundRect(held * w + dx, dy, w - 2 * dx, h - 2 * dy, r);
    c.fillStyle = '#07174120';
    c.fill();
  }
  c.restore();
}

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)');
const duration = 280;
export class WeatherApp extends Element {
  state = { revision: 0, heldTime: -1, heldCity: -1 };
  created() {
    this.addEventListener('click', ({ y }) => {
      if (y < 536) this.select('time', ((this.requested?.time ?? this.props.time) + 1) % hours.length);
    });
    this.addEventListener('mouseup', () => this.hold());
  }
  hold(field, index) {
    void this.setState({ heldTime: field === 'time' ? index : -1, heldCity: field === 'city' ? index : -1 });
  }
  select(field, index) {
    if ((this.requested?.[field] ?? this.props[field]) === index) return;
    this.requested = { ...this.requested, [field]: index };
    if (!reduced.matches) {
      // On interruption, start from the actual mix already on the glass.
      // Capture only the background. Typography and hit regions stay independent.
      const pr = this.PR;
      const image = (this.snapshot ??= document.createElement('canvas'));
      if (image.width !== 390 * pr || image.height !== 578 * pr) {
        image.width = 390 * pr;
        image.height = 578 * pr;
      }
      image.getContext('2d').drawImage(this.print.canvas, 0, 0);
      const { city, time } = this.props;
      this.travel = {
        ...this.position,
        start: performance.now(),
        direction: field === 'city' ? Math.sign(index - this.position.city) : 0,
        degrees: places[city].degrees[time],
        digits: this.digits,
        wasNight: time === 4,
      };
    }
    this.props.act({ [field]: index });
  }
  finish() {
    if (!this.travel) return;
    this.travel = undefined;
    void this.setState({ revision: this.state.revision + 1 });
  }
  destroyed() {
    this.travel = undefined;
    if (this.snapshot) this.snapshot.width = 0;
  }
  sample(city, time) {
    void this.state.revision;
    const from = this.travel;
    const elapsed = from ? Math.max(0, performance.now() - from.start) : duration;
    if (!from || elapsed >= duration || reduced.matches) {
      this.travel = undefined;
      this.position = { city, time };
      return 1;
    }
    const t = elapsed / duration;
    const k = t + t * t * (1 - t);
    this.position = { city: from.city + (city - from.city) * k, time: from.time + (time - from.time) * k };
    // Let Motmot schedule the next frame, including the parent texture upload.
    // No separate animation loop while idle, hidden or disposed.
    queueMicrotask(() => {
      if (!this.disposed && this.travel === from) void this.setState({ revision: this.state.revision + 1 });
    });
    return t * t * (3 - 2 * t);
  }
  render() {
    const print = useElement(Backdrop, { key: 'landscape', width: 390, height: 578 });
    const times = hours.map((_, i) =>
      useElement(Choice, { key: 'time-' + i, width: 68, height: 126, alpha: true })
    );
    const cities = places.map((_, i) =>
      useElement(Choice, { key: 'city-' + i, width: 114, height: 56, alpha: true })
    );
    const act = this.select.bind(this),
      hold = this.hold.bind(this);
    return ({ ctx: c }) => {
      const { city = 0, time = 3, en = false } = this.props;
      const place = places[city],
        pr = this.PR;
      const blend = this.sample(city, time);
      this.requested = undefined;
      this.print = print({
        city,
        time,
        k: blend,
        direction: this.travel?.direction ?? 0,
        previous: this.travel ? this.snapshot : undefined,
      }).paste({ x: 0, y: 0 }).element;
      c.save();
      c.scale(pr, pr);
      this.digits = headline(c, city, time, en, this.travel, blend);
      sheet(c, place, en, pr);
      c.restore();
      const forecast = hours.map((title, i) => ({ title, sky: place.skies[i], degrees: place.degrees[i] }));
      const locations = places.map((p) => ({ title: p.short[+en] }));
      times.forEach((cell, i) =>
        cell({ field: 'time', index: i, act, hold, ...forecast[i] }).paste({ x: 25 + 68 * i, y: 591 })
      );
      cities.forEach((cell, i) =>
        cell({ field: 'city', index: i, act, hold, ...locations[i] }).paste({ x: 24 + 114 * i, y: 738 })
      );
      c.save();
      c.scale(pr, pr);
      highlight(c, pr, 'time', this.position.time, this.state.heldTime, forecast);
      highlight(c, pr, 'city', this.position.city, this.state.heldCity, locations);
      c.restore();
    };
  }
}
