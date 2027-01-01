import { TableElement, TableHeader, sortRows, type Columns } from '@kinyo/ui/table';

const columns: Columns = {
  sku: { label: 'SKU', width: 160, fixed: 'left' },
  stock: { label: 'Stock', width: 120, sortable: true, align: 'right' },
};
const rows = [{ sku: 'A-01', stock: 12 }, { sku: 'C-09', stock: 6 }];
const header = new TableHeader({
  canvas: document.querySelector<HTMLCanvasElement>('#head')!,
  width: 280, height: 40,
});
const body = new TableElement({
  canvas: document.querySelector<HTMLCanvasElement>('#rows')!,
  width: 280, height: 80,
});

body.init({ data: rows, dataConfig: columns });
header.init({
  config: columns,
  onSort: sort => body.init({
    data: sortRows(rows, sort, 'en'),
    dataConfig: columns,
  }),
});
