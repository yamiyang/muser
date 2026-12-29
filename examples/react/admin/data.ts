import type { Order, SKU, Status, StockStatus } from './model';

// Fixed reference date and integer prices keep both builds independent of the
// local clock, locale, floating-point currency math and any network fixture.
const digits = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
export const dates = digits.map((_, day) => {
  const d = new Date(Date.UTC(2026, 11, 29 - day));
  return digits[d.getUTCMonth() + 1] + '-' + digits[d.getUTCDate()];
});

const products: [string, string, number][] = [
  ['台灯', 'Lamp', 329],
  ['壁灯', 'Sconce', 299],
  ['落地灯', 'Floor lamp', 869],
  ['吊灯', 'Pendant', 549],
  ['靠垫', 'Cushion', 169],
  ['盖毯', 'Throw', 399],
  ['浴巾', 'Towel', 119],
  ['地毯', 'Rug', 659],
  ['马克杯', 'Mug', 89],
  ['茶壶', 'Teapot', 239],
  ['餐盘', 'Plate', 129],
  ['沙拉碗', 'Bowl', 149],
  ['花瓶', 'Vase', 249],
  ['香薰', 'Diffuser', 139],
  ['挂钟', 'Clock', 389],
  ['托盘', 'Tray', 159],
  ['边桌', 'Side table', 829],
  ['餐椅', 'Chair', 749],
  ['置物架', 'Shelf', 579],
  ['坐凳', 'Stool', 459],
];
const categoryCodes = 'LTKDF';

export function labels(en: boolean): Record<Status | StockStatus | 'all', string> {
  return en
    ? {
        all: 'All',
        pending: 'Pending',
        shipped: 'Shipped',
        delivered: 'Delivered',
        refunded: 'Refunded',
        low: 'Low stock',
        out: 'Sold out',
        healthy: 'In stock',
      }
    : {
        all: '全部',
        pending: '待发货',
        shipped: '运输中',
        delivered: '已签收',
        refunded: '已退款',
        low: '库存不足',
        out: '已售罄',
        healthy: '库存充足',
      };
}

export function stockStatus(stock: number, threshold: number): StockStatus {
  return stock === 0 ? 'out' : stock <= threshold ? 'low' : 'healthy';
}

function random(seed: number) {
  return (max: number) => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) % max;
  };
}

export function catalog(en: boolean): SKU[] {
  const pick = random(32174);
  const statusText = labels(en);
  const categories = en
    ? ['Lighting', 'Textiles', 'Dining', 'Decor', 'Furniture']
    : ['灯具', '织物', '餐厨', '装饰', '家具'];
  const warehouses = en
    ? ['Shanghai', 'Hangzhou', 'Chengdu', 'Shenzhen']
    : ['上海仓', '杭州仓', '成都仓', '深圳仓'];
  const series = en
    ? ['Arc', 'Vale', 'Dune', 'Mori', 'Nova', 'Alto', 'Pico', 'Ivy', 'Mira', 'Reed', 'Tide', 'Noa']
    : ['弧光', '山谷', '沙丘', '森屿', '星河', '高原', '峰影', '常青', '明镜', '芦苇', '潮汐', '诺雅'];
  const colors = en ? ['Ivory', 'Ash', 'Moss', 'Clay', 'Ink'] : ['象牙白', '岩灰', '苔绿', '陶红', '墨黑'];

  // Mix departments on the shelf, maintaining a distinct ID per colorway.
  return Array.from({ length: products.length * series.length * colors.length }, (_, i) => {
    const code = (i * 431) % 1200;
    const category = Math.floor(code / 240);
    const variant = code % 240;
    const collection = Math.floor((variant % 60) / 5);
    const design = products[Math.floor(code / 60)];
    const product = series[collection] + (en ? ' ' : '') + design[en ? 1 : 0] + ' · ' + colors[variant % 5];
    const threshold = 10 + 5 * pick(5);
    const roll = pick(100);
    const stock = roll < 5 ? 0 : roll < 24 ? 1 + pick(threshold) : threshold + 1 + pick(260);
    const status = stockStatus(stock, threshold);
    return {
      kind: 'sku',
      id: 'FM-' + categoryCodes[category] + String(variant + 1).padStart(3, '0'),
      product,
      category: categories[category],
      warehouse: warehouses[pick(warehouses.length)],
      price: design[2] + 10 * (collection % 4),
      stock,
      threshold,
      inbound: pick(3) ? 0 : (1 + pick(6)) * 10,
      status,
      label: statusText[status],
    };
  });
}

const orderCount = 10000;
// Four weekly cycles, a shopping event and a holiday peak. Newer first.
// Normalize once so results contain exactly 10,000 orders in 60 days.
const weights = [
  235, 184, 208, 257, 267, 221, 163, 133, 157, 186, 204, 187, 149, 127, 135, 173, 246, 278, 218, 157, 117,
  134, 178, 163, 128, 109, 138, 162, 147, 121, 163, 174, 145, 132, 106, 119, 126, 132, 149, 159, 124, 106,
  109, 121, 151, 165, 149, 183, 224, 154, 126, 135, 162, 146, 122, 105, 111, 127, 143, 138,
];
const weight = weights.reduce((sum, n) => sum + n, 0);

export function sales(en: boolean, skus: SKU[]): Order[] {
  const pick = random(19523);
  const statusText = labels(en);
  const surnames = en
    ? [
        'Lin',
        'Wu',
        'Zhou',
        'Feng',
        'Han',
        'Lu',
        'Wang',
        'Xu',
        'Gu',
        'Li',
        'Yang',
        'Shen',
        'Chen',
        'Zhao',
        'Wen',
        'Zheng',
      ]
    : Array.from('林吴周冯韩陆王徐顾李杨沈陈赵温郑');
  const names = en
    ? [
        'Ava',
        'Ben',
        'Emma',
        'Ella',
        'Leo',
        'Mia',
        'Nora',
        'Iris',
        'Noah',
        'Joe',
        'Luna',
        'Aiden',
        'Alex',
        'James',
        'Owen',
        'Ada',
        'Finn',
        'Aria',
        'Anna',
        'Sean',
      ]
    : [
        '乔',
        '泽',
        '可心',
        '予安',
        '嘉树',
        '栩',
        '知夏',
        '清',
        '昊',
        '澈',
        '槿',
        '海宁',
        '宁',
        '昕',
        '淮',
        '嘉怡',
        '青',
        '悦',
        '小满',
        '珩',
      ];
  const cities = en
    ? [
        'Shanghai',
        'Beijing',
        'Hangzhou',
        'Chengdu',
        'Shenzhen',
        'Suzhou',
        'Guangzhou',
        'Qingdao',
        'Nanjing',
        'Wuhan',
        'Xi’an',
        'Dalian',
      ]
    : ['上海', '北京', '杭州', '成都', '深圳', '苏州', '广州', '青岛', '南京', '武汉', '西安', '大连'];
  const channels = en
    ? ['Web store', 'WeChat', 'Tmall', 'Retail']
    : ['品牌官网', '微信小程序', '天猫旗舰店', '线下门店'];
  // Each generated customer name and time of day can appear many times.
  // Share their strings instead of concatenating them for each record.
  const customers = surnames.map((last) => names.map((first) => (en ? first + ' ' + last : last + first)));
  const times = Array.from(
    { length: 24 * 60 },
    (_, minute) => ' ' + digits[Math.floor(minute / 60)] + ':' + digits[minute % 60]
  );
  const orders = new Array<Order>(orderCount);
  let cursor = 0;
  let total = 0;
  weights.forEach((n, day) => {
    total += n;
    const end = Math.round((total * orderCount) / weight);
    const start = cursor;
    // Evenly distribute orders over business hours with deterministic jitter.
    const span = day === 0 ? 10 * 60 : 15 * 60;
    while (cursor < end) {
      const i = cursor++;
      const minute = Math.max(0, 8 * 60 + Math.floor(((end - i - 1) * span) / (end - start)) - pick(3));
      const date = dates[day] + times[minute];
      const sku = skus[pick(skus.length)];
      const customer = customers[pick(surnames.length)][pick(names.length)];
      const source = pick(100);
      const channel = channels[source < 45 ? 0 : source < 72 ? 1 : source < 90 ? 2 : 3];
      const quantity = pick(5) === 0 ? 2 + pick(3) : 1;
      const roll = pick(100);
      const waiting = day === 0 ? 47 : day < 3 ? 24 : day < 7 ? 11 : 5;
      const transit = day < 2 ? 83 : day < 5 ? 51 : day < 9 ? 16 : 7;
      const status: Status =
        i === 0 || roll < waiting
          ? 'pending'
          : roll < transit
          ? 'shipped'
          : roll < 96
          ? 'delivered'
          : 'refunded';
      orders[i] = {
        kind: 'order',
        id: '#FM-' + (81000 - i),
        customer,
        city: cities[pick(cities.length)],
        product: sku.product,
        sku: sku.id,
        quantity,
        amount: sku.price * quantity,
        date,
        day,
        channel,
        status,
        label: statusText[status],
      };
    }
  });
  return orders;
}
