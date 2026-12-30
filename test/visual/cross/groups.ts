import {
  Element,
  Muser,
  useElement,
  type Brush,
  type Canvas,
} from "../../../src";

class Mark extends Element {
  state = { alt: false };
  fail = false;
  render() {
    return (b: Brush) => {
      if (this.fail) throw Error("interrupted group");
      b.rect([this.state.alt ? 3 : 0, 0, 9, 12], {
        fillStyle: this.state.alt ? "#059669" : "#dc2626",
      });
    };
  }
}
class Row extends Element {
  paints = 0;
  render() {
    const mark = useElement(Mark, {
      key: "mark",
      width: 12,
      height: 12,
      alpha: true,
    });
    return () => {
      this.paints++;
      mark({}).paste({ x: 2 });
    };
  }
}
class Overlay extends Element {
  render() {
    return (b: Brush) => b.rect([0, 0, 12, 12], { fillStyle: "#357deb85" });
  }
}
class Scene extends Element<{ barrier: boolean }> {
  paints = 0;
  render() {
    return (b: Brush) => {
      this.paints++;
      for (let i = 0; i < 4; i++)
        useElement(Row, { key: String(i), width: 24, height: 12, alpha: true })(
          {}
        ).paste({ y: i * 16 });
      // A overlaps row 0 and B, but B only meets A. Replaying B is essential.
      for (const [key, x] of [
        ["A", 13],
        ["B", 24],
      ] as const)
        useElement(Overlay, { key, width: 12, height: 12, alpha: true })(
          {}
        ).paste({ x });
      if (this.props.barrier) b.rect([0, 0, 4, 3], { fillStyle: "#ffffff" });
    };
  }
}
export async function groups() {
  for (const pixelRatio of [1, 2]) {
    const modes = [true, false].map((direct) => {
      const canvas = document.createElement("canvas");
      const root = new Scene({
        canvas,
        pixelRatio,
        direct,
        alpha: true,
        width: 36,
        height: 64,
      });
      const app = new Muser([root]);
      app.render({ barrier: false });
      const rows = [0, 1, 2, 3].map((i) => root.childMap[i] as Row);
      return {
        app,
        root,
        rows,
        marks: rows.map((r) => r.childMap.mark as Mark),
        pixels: () =>
          canvas
            .getContext("2d")!
            .getImageData(0, 0, canvas.width, canvas.height).data,
      };
    });
    const [fast, full] = modes;
    function check() {
      const reference = full.pixels();
      const byte = fast.pixels().findIndex((v, i) => v !== reference[i]);
      if (byte !== -1) throw Error("Grouped frame differs at " + byte);
    }
    for (let i = 1; i <= 8; i++) {
      const pending = modes.flatMap((m) =>
        m.marks.map((mark) => mark.setState({ alt: !!(i % 2) }))
      );
      const count = fast.app.flush();
      full.app.flush();
      await Promise.all(pending);
      if (
        count !== 3 ||
        fast.root.paints !== 1 ||
        fast.rows.some((r, j) => r.paints !== (j ? 1 : i + 1))
      )
        throw Error(
          "Expected one isolated group and three independent copies, got " +
            count
        );
      check();
    }
    for (const failIndex of [0, 3]) {
      const alt = !fast.marks[0].state.alt;
      fast.marks[failIndex].fail = true;
      const update = () => fast.marks.map((mark) => mark.setState({ alt }));
      const failed = Promise.allSettled(update());
      try {
        fast.app.flush();
        throw Error("Missing group error");
      } catch (err) {
        if (!(err instanceof Error) || err.message !== "interrupted group")
          throw err;
      }
      if ((await failed).some((r) => r.status !== "rejected"))
        throw Error("Partial batch acknowledgement");
      check();
      fast.marks[failIndex].fail = false;
      const retry = [
        ...update(),
        ...full.marks.map((mark) => mark.setState({ alt })),
      ];
      modes.forEach((m) => m.app.flush());
      await Promise.all(retry);
      check();
    }
    for (const m of modes) m.app.render({ barrier: true });
    const pending = modes.flatMap((m) =>
      m.marks.map((mark) => mark.setState({ alt: true }))
    );
    if (fast.app.flush()) throw Error("Grouped across a brush barrier");
    full.app.flush();
    await Promise.all(pending);
    check();
    modes.forEach((m) => m.app.destroy());
  }
}

class Square extends Element {
  state = { width: 8, green: false };
  render() {
    return (b: Brush) => {
      if (this.state.width > 8) b.ctx.canvas.width = this.state.width;
      b.rect([0, 0, 32, 8], {
        fillStyle: this.state.green ? "#00ff00" : "#ff0000",
      });
    };
  }
}
class Original extends Element {
  render() {
    const tile = useElement(Square, {
      key: "tile",
      width: 8,
      height: 8,
      alpha: true,
    });
    return () => tile({}).paste();
  }
}
class ImageLayer extends Element<{
  source: Element;
  tick: number;
  saved?: Canvas;
}> {
  render() {
    return (b: Brush) => {
      if (this.props.tick)
        b.image(this.props.saved ?? this.props.source.canvas, [0, 0]);
    };
  }
}
class Mirror extends Element<{ source: Element }> {
  state = { tick: 0 };
  saved?: Canvas;
  updates = 0;
  updated() {
    this.updates++;
  }
  render() {
    const nested = useElement(ImageLayer, { width: 8, height: 8, alpha: true });
    return () =>
      nested({
        tick: this.state.tick,
        source: this.props.source,
        saved: this.saved,
      }).paste();
  }
}
class Sheet extends Element<{ mirror: boolean }> {
  render() {
    return () => {
      const source = useElement(Original, {
        key: "source",
        width: 8,
        height: 8,
        alpha: true,
      })({}).paste().element;
      const tile = (key: string, x: number) =>
        useElement(Square, { key, width: 8, height: 8, alpha: true })({}).paste(
          { x }
        );
      if (this.props.mirror)
        useElement(Mirror, { key: "mirror", width: 8, height: 8, alpha: true })(
          { source }
        ).paste({ x: 10 });
      tile("blocked", 20);
      tile("cover", 24);
      tile("untouched", 34);
      tile("last", 44);
    };
  }
}

export async function changedSources() {
  for (const mode of ["resize", "live", "saved-parent", "saved-leaf"]) {
    const mirror = mode !== "resize";
    const canvas = document.createElement("canvas");
    const root = new Sheet({
      canvas,
      width: 52,
      height: 8,
      alpha: true,
      pixelRatio: 1,
    });
    const app = new Muser([root]);
    app.render({ mirror });
    const { source, blocked, last } = root.childMap;
    // Capture outside the painter. The first read via Brush.image happens
    // before the producer is visited in queue order, but after it in tree order.
    const reader = root.childMap.mirror as Mirror;
    if (mode === "saved-parent") reader.saved = source.canvas;
    if (mode === "saved-leaf") reader.saved = source.childMap.tile.canvas;
    const writes = mirror
      ? [
          root.childMap.mirror.setState({ tick: 1 }),
          source.childMap.tile.setState({ green: true }),
          blocked.setState({ green: true }),
        ]
      : [
          blocked.setState({ width: 32, green: true }),
          last.setState({ green: true }),
        ];
    const copies = app.flush();
    await Promise.all(writes);
    const pixel = (x: number) =>
      canvas.getContext("2d")!.getImageData(x, 2, 1, 1).data.join(",");
    if (
      copies !== 0 ||
      pixel(35) !== "255,0,0,255" ||
      pixel(21) !== "0,255,0,255" ||
      (mirror && (reader.updates !== 1 || pixel(11) !== "0,255,0,255"))
    )
      throw Error("Invalid plan after a surface read or resize, mode=" + mode);
    app.destroy();
  }
}

export async function aliasedSurfaces() {
  for (const shared of [new OffscreenCanvas(8, 8), undefined]) {
    class Shared extends Element {
      render() {
        const left = useElement(Square, {
          canvas: shared,
          width: 8,
          height: 8,
          alpha: true,
          key: "first",
        });
        const right = useElement(Square, {
          canvas: shared ?? left({}).element.canvas,
          width: 8,
          height: 8,
          alpha: true,
          key: "second",
        });
        return () => {
          left({}).paste();
          right({}).paste({ x: 8 });
        };
      }
    }
    const canvas = document.createElement("canvas");
    const board = new Shared({
      canvas,
      width: 16,
      height: 8,
      alpha: true,
      pixelRatio: 1,
    });
    const app = new Muser([board]);
    app.render();
    for (const green of [true, false, true]) {
      const writes = [
        board.childMap.first.setState({ green }),
        board.childMap.second.setState({ green: !green }),
      ];
      if (app.flush() !== 0)
        throw Error("Cannot defer copies of aliased surfaces");
      await Promise.all(writes);
      const bytes = canvas.getContext("2d")!.getImageData(0, 0, 16, 1).data;
      if (bytes[0] !== (green ? 0 : 255) || bytes[32] !== (green ? 255 : 0))
        throw Error("Shared source overwritten");
    }
    app.destroy();
  }
}
