import { SignalColumns, type Instruction } from '../store/reactivity';
import type { InstanceTemplate } from '../store/program';

type Definition = () => InstanceTemplate;
type Row = { inputs: object; target?: object };

// A template describes structure, never a particular owner. A table belongs
// to one root and one generation of keyed rows. Its local lane numbers are
// independent of both notification order and the renderer's GPU slot order.
export class InstanceTable {
  readonly fields: ArrayLike<unknown>[];
  readonly render: InstanceTemplate['render'];
  readonly targets: object[];
  private missing?: Uint8Array;
  constructor(template: InstanceTemplate, readonly columns: SignalColumns, rows: Row[]) {
    this.render = template.render;
    this.targets = rows.map((row) => row.target!);
    this.fields = template.fields.map((name) => {
      if (name === null) return rows.map((row) => row.inputs);
      // Only the top level of a props snapshot is immutable. Keep objects
      // by reference, so nested getters and mutations remain live.
      const values = rows.map((row, lane) => {
        // A missing own prop can be resolved by a live inherited accessor.
        // Never read it here, outside that row's active dependency scope.
        if (Object.prototype.hasOwnProperty.call(row.inputs, name))
          return (row.inputs as Record<string, unknown>)[name];
        (this.missing ??= new Uint8Array(rows.length))[lane] = 1;
      });
      return values.every((value) => typeof value === 'number')
        ? new Float64Array(values as number[])
        : values;
    });
  }

  accepts(lane: number) {
    return !this.missing?.[lane];
  }
}

// Sharing a template must not reorder A,B,A,B into A,A,B,B: native callbacks
// may observe previous rows, introduce a subscription or replace a later key.
export class InstanceSchedule {
  readonly tables: (InstanceTable | undefined)[];
  readonly lanes: Uint32Array;
  private readonly owned: SignalColumns[] = [];
  private constructor(size: number) {
    this.tables = new Array(size);
    this.lanes = new Uint32Array(size);
  }
  release() {
    for (const columns of this.owned) columns.release();
  }
  static bind(code: (Instruction | undefined)[], rows: Row[]) {
    const groups = new Map<Definition, number[]>();
    for (let i = 0; i < code.length; i++) {
      const definition = code[i]?.transform?.template;
      if (!definition) continue;
      let indices = groups.get(definition);
      if (!indices) groups.set(definition, (indices = []));
      indices.push(i);
    }
    let schedule: InstanceSchedule | undefined;
    for (const [definition, indices] of groups) {
      if (indices.length < 32) continue;
      const columns = SignalColumns.bind(indices.map((i) => code[i]));
      if (!columns?.loop) continue;
      const table = new InstanceTable(
        definition(),
        columns,
        indices.map((i) => rows[i])
      );
      schedule ??= new InstanceSchedule(rows.length);
      schedule.owned.push(columns);
      for (let lane = 0; lane < indices.length; lane++) {
        const i = indices[lane];
        if (table.accepts(lane)) schedule.tables[i] = table;
        schedule.lanes[i] = lane;
      }
    }
    return schedule;
  }
}
