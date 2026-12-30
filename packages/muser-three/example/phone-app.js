import { Element, useElement } from 'muser';
import { paintLandscape } from './phone-landscape.js';

const hours = ['06:00', '10:00', '14:00', '18:00', '22:00'];
const places = [
  {
    name: ['河口湖', 'Lake Kawaguchi'],
    short: ['河口湖', 'Kawaguchi'],
    degrees: [12, 18, 22, 17, 14],
    skies: ['dawn', 'partly', 'sun', 'dusk', 'moon'],
  },
  {
    name: ['多洛米蒂', 'Dolomites'],
    degrees: [6, 11, 15, 10, 5],
    skies: ['mist', 'sun', 'partly', 'partly', 'moon'],
  },
  {
    name: ['冰岛', 'Iceland'],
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
const sans = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, "PingFang SC", sans-serif';
const white = '#ffffff';
const gold = '#ffdb77';
const full = Math.PI * 2;

function label(c, value, x, y, size, weight, color = white) {
  c.font = weight + ' ' + size + 'px ' + sans;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(value, x, y);
}

function panel(c, x, y, w, h, radius, fill, border) {
  c.beginPath();
  c.roundRect(x, y, w, h, radius);
  c.fillStyle = fill;
  c.fill();
  if (border) {
    c.lineWidth = 1;
    c.strokeStyle = border;
    c.stroke();
  }
}

function stroke(c, x, y, u, v, color, width) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.lineWidth = width;
  c.lineCap = 'round';
  c.strokeStyle = color;
  c.stroke();
}

function statusBar(c) {
  label(c, '9:41', 61, 29, 17, 650);
  for (let i = 0; i < 4; i++) panel(c, 276 + 4.6 * i, 31 - i * 2.6, 3.3, 4 + i * 2.6, 1, white);
  c.strokeStyle = white;
  c.lineWidth = 2.4;
  for (const radius of [3, 7, 11]) {
    c.beginPath();
    c.arc(310, 35, radius, -Math.PI * 0.75, -Math.PI * 0.25);
    c.stroke();
  }
  panel(c, 325, 23, 24, 12, 3.5, 'transparent', '#ffffffb0');
  panel(c, 327, 25, 20, 8, 2, white);
  panel(c, 350.5, 27, 1.8, 4, 1, '#ffffffb0');
}

function headline(c, place, time, en, ratio) {
  c.save();
  c.shadowColor = 'rgba(13,22,48,.24)';
  c.shadowBlur = 12 * ratio;
  c.shadowOffsetY = 2 * ratio;
  label(c, place.name[+en], 195, 91, en ? 27 : 29, 550);
  // Keep the digits optically centred even for a single-digit temperature.
  const value = String(place.degrees[time]);
  c.save();
  c.letterSpacing = '-4px';
  label(c, value, 187, 172, 119, 250);
  const edge = 187 + c.measureText(value).width / 2;
  c.beginPath();
  c.arc(edge + 17, 139, 10.5, 0, full);
  c.strokeStyle = white;
  c.lineWidth = 4.5;
  c.stroke();
  c.restore();
  label(c, weather[place.skies[time]][+en], 195, 246, 21, 550);
  const hi = Math.max(...place.degrees),
    lo = Math.min(...place.degrees);
  const range = en ? 'High ' + hi + '°    Low ' + lo + '°' : '最高 ' + hi + '°    最低 ' + lo + '°';
  label(c, range, 195, 275, 16, 500, '#fffffff0');
  c.restore();
}

function sun(c, x, y, radius, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, full);
  c.fill();
  for (let i = 0; i < 8; i++) {
    const dx = Math.cos((i * full) / 8),
      dy = Math.sin((i * full) / 8);
    stroke(
      c,
      x + dx * (radius + 3),
      y + dy * (radius + 3),
      x + dx * (radius + 6.5),
      y + dy * (radius + 6.5),
      color,
      2.2
    );
  }
}

function icon(c, sky) {
  c.save();
  c.translate(34, 63);
  if (sky === 'sun') sun(c, 0, 0, 8.5, gold);
  if (sky === 'moon') {
    c.fillStyle = '#fff3cc';
    c.beginPath();
    c.moveTo(12, 6);
    c.bezierCurveTo(-2, 11, -9, -4, -3, -14);
    c.bezierCurveTo(-21, -8, -14, 15, 1, 14);
    c.quadraticCurveTo(9, 14, 12, 6);
    c.fill();
    stroke(c, 8, -12, 8, -5, white, 1.8);
    stroke(c, 4.5, -8.5, 11.5, -8.5, white, 1.8);
  }
  if (sky === 'dawn' || sky === 'dusk') {
    c.save();
    c.beginPath();
    c.rect(-18, -20, 36, 23);
    c.clip();
    sun(c, 0, 3, 9.5, sky === 'dawn' ? gold : '#ffab70');
    c.restore();
    stroke(c, -15, 6, 15, 6, white, 2.2);
    stroke(c, -8, 11, 8, 11, '#ffffffc0', 2);
  }
  if (sky === 'cloud' || sky === 'partly' || sky === 'mist') {
    if (sky === 'partly') sun(c, 6, -5, 6, gold);
    if (sky === 'mist') c.translate(0, -6);
    c.fillStyle = '#eff8ff';
    c.beginPath();
    c.moveTo(-9, 11);
    c.bezierCurveTo(-18, 11, -18, -3, -10, -3);
    c.bezierCurveTo(-7, -13, 7, -11, 8, -2);
    c.bezierCurveTo(18, -2, 18, 11, 9, 11);
    c.closePath();
    c.fill();
    if (sky === 'mist') {
      stroke(c, -12, 15, 12, 15, '#deefff', 2);
      stroke(c, -7, 20, 7, 20, '#deefffb0', 2);
    }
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
        if (active) panel(c, 4, 4, 60, 118, 24, '#ffffff30', '#ffffff66');
        label(c, title, 34, 26, 15, active ? 650 : 500, active ? white : '#ffffffdb');
        icon(c, sky);
        label(c, degrees + '°', 34, 101, 22, 550);
      } else {
        if (active) panel(c, 3, 5, 108, 46, 23, '#fffaf3');
        label(c, title, 57, 29, 16, active ? 650 : 500, active ? '#27304a' : '#fffffff0');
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
      c.save();
      paintLandscape(c, city, time);
      c.restore();
      const veil = c.createLinearGradient(0, 0, 0, 844);
      veil.addColorStop(0, 'rgba(15,25,55,.32)');
      veil.addColorStop(0.26, 'rgba(26,30,62,.33)');
      veil.addColorStop(0.43, 'rgba(26,30,62,0)');
      veil.addColorStop(0.61, 'rgba(12,21,45,0)');
      veil.addColorStop(1, 'rgba(12,21,45,.44)');
      c.fillStyle = veil;
      c.fillRect(0, 0, 390, 844);
      statusBar(c);
      headline(c, place, time, en, this.PR);

      const glass = c.createLinearGradient(30, 580, 360, 800);
      glass.addColorStop(0, 'rgba(72,82,118,.68)');
      glass.addColorStop(1, 'rgba(21,29,54,.76)');
      panel(c, 17, 578, 356, 224, 34, glass, '#ffffff52');
      stroke(c, 39, 729, 351, 729, '#ffffff38', 1);
      panel(c, 128, 826, 134, 5, 2.5, white);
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
