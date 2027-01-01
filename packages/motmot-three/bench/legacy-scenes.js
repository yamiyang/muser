// Frozen class-based update loops for --base revisions without mot('three').
// Keep their original state writes and mount semantics. Adapting each signal
// through a getter or setter would add work to the historical measurement.
export function legacySwarm({ ThreeComponent, ThreeStage }, config, paths, configure, crystal, pose) {
  class Particle extends ThreeComponent {
    state = { angle: 0 };
    render({ group, shared }) {
      crystal(group, shared);
      return () => pose(group, this.props.path, this.state.angle);
    }
  }
  const particles = [];
  class Swarm extends ThreeStage {
    render({ scene, camera }) {
      configure(scene, camera);
      return () => {
        for (let i = 0; i < paths.length; i++)
          particles[i] = this.child(Particle, String(i), { path: paths[i] });
      };
    }
  }
  const stage = new Swarm(config);
  return {
    stage,
    update(t) {
      for (let i = 0; i < paths.length; i++) particles[i].setState({ angle: (t + 1) * paths[i].speed });
    },
  };
}

export function legacyWarehouse(
  { ThreeComponent, ThreeStage },
  config,
  bins,
  layout,
  place,
  configure,
  fly,
  initial
) {
  const items = bins.map(
    (make) =>
      class extends ThreeComponent {
        render({ group, shared }) {
          group.add(make(shared));
          return () => place(group, this.props);
        }
      }
  );
  class Inventory extends ThreeComponent {
    render() {
      const all = layout();
      return () => {
        for (let i = 0; i < all.length; i++) this.child(items[all[i].kind], 'item-' + i, all[i]);
      };
    }
  }
  class Warehouse extends ThreeStage {
    state = { time: initial };
    render({ scene, camera }) {
      configure(scene, camera);
      return () => {
        this.child(Inventory, 'inventory', {});
        fly(camera, this.state.time);
      };
    }
  }
  const stage = new Warehouse(config);
  return { stage, update: (time) => stage.setState({ time }) };
}

export function legacyGrid(
  { ThreeComponent, ThreeStage },
  config,
  items,
  configure,
  cell,
  pose,
  replace,
  translucent,
  period
) {
  class Cell extends ThreeComponent {
    state = { spin: 0 };
    render({ group, shared }) {
      cell(group, shared);
      return () => pose(group, this.props.slot, this.props.angle + this.state.spin);
    }
  }
  class Grid extends ThreeStage {
    state = { items };
    render({ scene, camera }) {
      configure(scene, camera);
      return () => {
        for (const item of this.state.items) this.child(Cell, item.key, item.props);
      };
    }
  }
  const stage = new Grid(config);
  return {
    stage,
    update(t) {
      if (translucent) {
        for (let i = (t - 1) % period; i < items.length; i += period)
          stage.childMap[items[i].key].setState({ spin: 0.57 * t });
      } else {
        const next = stage.state.items.slice();
        replace(next, t);
        stage.setState({ items: next });
      }
    },
  };
}

export function legacyTown({ ThreeComponent, ThreeStage }, config, town, configure, section) {
  const moving = [];
  class Section extends ThreeComponent {
    state = { tick: 0 };
    render({ group, shared }) {
      const { parts, pose, child } = this.props;
      section(group, shared, parts);
      if (pose) moving.push(this);
      return () => {
        if (pose) {
          pose(group.matrix, this.state.tick);
          group.matrixWorldNeedsUpdate = true;
        }
        if (child) this.child(Section, 'joint', child);
      };
    }
  }
  class Town extends ThreeStage {
    render({ scene, camera }) {
      configure(scene, camera);
      const roots = town();
      return () => {
        for (let i = 0; i < roots.length; i++) this.child(Section, String(i), roots[i]);
      };
    }
  }
  const stage = new Town(config);
  return {
    stage,
    update(tick) {
      for (const node of moving) node.setState({ tick });
    },
  };
}
