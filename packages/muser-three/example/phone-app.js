import { Element, useElement } from 'muser';
import { paintLandscape } from './phone-landscape.js';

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
const black = '#101010';
const blue = '#163fff';
const paper = '#ffffff';
const full = Math.PI * 2;

function label(c, value, x, y, size, weight, color = black, align = 'center') {
  c.font = weight + ' ' + size + 'px ' + sans;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(value, x, y);
}

function rule(c, x, y, width, height, color = black) {
  c.fillStyle = color;
  c.fillRect(x, y, width, height);
}

function statusBar(c) {
  label(c, '9:41', 61, 29, 17, 700);
  for (let i = 0; i < 4; i++) rule(c, 276 + 4.6 * i, 31 - i * 2.6, 3.3, 4 + i * 2.6);
  c.strokeStyle = black;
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
  rule(c, 327, 25, 20, 8);
  rule(c, 350.5, 27, 1.8, 4);
}

// Use the visible glyph bounds to align every temperature with the place name.
function temperature(c, degrees) {
  c.save();
  c.font = '700 166px ' + sans;
  c.letterSpacing = '-12px';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  const value = String(degrees);
  const metrics = c.measureText(value);
  const x = 24 + metrics.actualBoundingBoxLeft;
  c.fillStyle = black;
  c.fillText(value, x, 172);
  c.beginPath();
  c.arc(x + metrics.actualBoundingBoxRight + 24, 172 - metrics.actualBoundingBoxAscent + 17, 13, 0, full);
  c.strokeStyle = black;
  c.lineWidth = 8;
  c.stroke();
  c.restore();
}

function headline(c, place, time, en) {
  c.save();
  c.letterSpacing = '-0.9px';
  label(c, place.name[+en], 24, 91, en ? 27 : 30, 700, black, 'left');
  label(c, hours[time], 366, 92, 25, 700, blue, 'right');
  c.restore();
  temperature(c, place.degrees[time]);

  const sky = place.skies[time];
  icon(c, sky, 327, 174, 2.4, blue);
  label(c, weather[sky][+en], 24, 253, 19, 700, black, 'left');
  const hi = Math.max(...place.degrees);
  const lo = Math.min(...place.degrees);
  const range = en ? 'High ' + hi + '°    Low ' + lo + '°' : '最高 ' + hi + '°    最低 ' + lo + '°';
  label(c, range, 366, 254, 15, 500, black, 'right');
}

function sun(c) {
  c.beginPath();
  c.arc(0, 0, 8.5, 0, full);
  c.fill();
  for (let i = 0; i < 8; i++) {
    c.fillRect(-1.3, -16, 2.6, 5);
    c.rotate(full / 8);
  }
}

function icon(c, sky, x, y, scale, color) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.fillStyle = color;
  c.strokeStyle = color;
  if (sky === 'sun') {
    sun(c);
  } else if (sky === 'moon') {
    c.beginPath();
    c.moveTo(13, 6);
    c.bezierCurveTo(0, 10, -8, -3, -2, -14);
    c.bezierCurveTo(-21, -9, -15, 15, 1, 14);
    c.quadraticCurveTo(9, 14, 13, 6);
    c.fill();
    c.fillRect(7, -13, 2, 9);
    c.fillRect(3.5, -9.5, 9, 2);
  } else if (sky === 'dawn' || sky === 'dusk') {
    c.save();
    c.beginPath();
    c.rect(-16, -16, 32, 18);
    c.clip();
    c.translate(0, 2);
    if (sky === 'dawn') sun(c);
    else {
      c.beginPath();
      c.arc(0, 0, 13, 0, full);
      c.fill();
    }
    c.restore();
    c.fillRect(-16, 4, 32, 2.5);
    c.fillRect(-9, 9, 18, 2.5);
  } else if (sky === 'mist') {
    for (let i = 0; i < 4; i++) c.fillRect(i % 2 ? -11 : -16, i * 6 - 10.5, 27, 3);
  } else {
    if (sky === 'partly') {
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(7, -6, 7, 0, full);
      c.stroke();
      c.translate(0, 3);
    }
    c.beginPath();
    c.moveTo(-9, 10);
    c.bezierCurveTo(-18, 10, -18, -4, -10, -4);
    c.bezierCurveTo(-7, -14, 7, -12, 8, -3);
    c.bezierCurveTo(18, -3, 18, 10, 9, 10);
    c.closePath();
    c.fill();
  }
  c.restore();
}

class Choice extends Element {
  created() {
    this.addEventListener('click', () => {
      const { act, field, index } = this.props;
      act({ [field]: index });
    });
  }
  render() {
    return (b) => {
      const { field, active, title, sky, degrees } = this.props;
      const c = b.ctx;
      c.scale(this.PR, this.PR);
      if (field === 'time') {
        const color = active ? paper : black;
        c.beginPath();
        c.roundRect(2, 3, 64, 120, 16);
        c.fillStyle = active ? blue : '#f4f5f7';
        c.fill();
        label(c, title, 34, 24, 15, 700, color);
        icon(c, sky, 34, 62, 1, color);
        label(c, degrees + '°', 34, 102, 24, 700, color);
      } else {
        if (active) {
          c.save();
          c.shadowColor = '#10152a22';
          c.shadowBlur = 4 * this.PR;
          c.shadowOffsetY = this.PR;
          c.beginPath();
          c.roundRect(2, 4, 110, 48, 13);
          c.fillStyle = paper;
          c.fill();
          c.restore();
        }
        label(c, title, 57, 29, 17, active ? 650 : 500, active ? blue : '#494b52');
      }
    };
  }
}

export class WeatherApp extends Element {
  render() {
    const times = hours.map((_, i) =>
      useElement(Choice, { key: 'time-' + i, width: 68, height: 126, alpha: true })
    );
    const cities = places.map((_, i) =>
      useElement(Choice, { key: 'city-' + i, width: 114, height: 56, alpha: true })
    );
    const act = (patch) => this.props.act(patch);
    return (b) => {
      const { city = 0, time = 3, en = false } = this.props;
      const place = places[city];
      const c = b.ctx;
      c.save();
      c.scale(this.PR, this.PR);
      rule(c, 0, 0, 390, 844, paper);
      statusBar(c);
      headline(c, place, time, en);
      c.save();
      paintLandscape(c, city, time, 0, 275, 390, 303);
      c.restore();

      c.beginPath();
      c.roundRect(22, 738, 346, 56, 16);
      c.fillStyle = '#edeef1';
      c.fill();
      c.beginPath();
      c.roundRect(128, 826, 134, 5, 2.5);
      c.fillStyle = black;
      c.fill();
      c.restore();

      times.forEach((cell, i) =>
        cell({
          field: 'time',
          index: i,
          act,
          active: time === i,
          title: hours[i],
          sky: place.skies[i],
          degrees: place.degrees[i],
        }).paste({ x: 25 + 68 * i, y: 591 })
      );
      cities.forEach((cell, i) =>
        cell({
          field: 'city',
          index: i,
          act,
          active: city === i,
          title: (places[i].short ?? places[i].name)[+en],
        }).paste({ x: 24 + 114 * i, y: 738 })
      );
    };
  }
}
