// Both cases use the same 40 x 26 grid. Each frame changes 52 of 1,040 cells.
const width = 960;
const height = 640;
const columns = 40;
const rows = 26;
const count = columns * rows;
const period = 20;
const edits = count / period;

export function churn(api) {
  return grid(api, false);
}

export function transparent(api) {
  return grid(api, true);
}

function grid({ THREE, Motmot, ThreeComponent, ThreeStage }, translucent) {
  const geometry = () => new THREE.BoxGeometry(14, 10, 7);
  const material = () =>
    new THREE.MeshNormalMaterial({
      transparent: translucent,
      opacity: translucent ? 0.56 : 1,
      depthWrite: !translucent,
    });

  function configure(scene, camera) {
    scene.background = new THREE.Color(0x101721);
    camera.position.z = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  function pose(object, slot, angle) {
    // Transparent neighbours overlap in pairs at different depths, so
    // preserving Three's back-to-front sorting matters to the output.
    const side = translucent ? (slot % 2 ? -1 : 1) : 0;
    object.position.set(
      ((slot % columns) - (columns - 1) / 2) * 23.4 + side * 6,
      ((rows - 1) / 2 - Math.floor(slot / columns)) * 23.4,
      side * 5
    );
    object.rotation.set(-0.32 + 0.25 * Math.sin(angle), 0.61 * Math.cos(angle), angle);
  }

  function record(slot, id, angle) {
    return { key: 'cell-' + id, props: { slot, angle } };
  }

  // Churn supplies a new keyed record for each replacement. The hand-written
  // version can recycle the same physical slot as soon as its old key retires.
  function replace(items, t) {
    const first = ((t - 1) % period) * edits;
    for (let i = 0; i < edits; i++) {
      const slot = first + i;
      items[slot] = record(slot, count + (t - 1) * edits + i, items[slot].props.angle + 0.73);
    }
    return first;
  }

  function mountMotmot(canvas, items) {
    class Cell extends ThreeComponent {
      state = { spin: 0 };

      render({ group, shared }) {
        const mesh = new THREE.Mesh(shared(geometry), shared(material));
        mesh.frustumCulled = false;
        group.add(mesh);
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

    const stage = new Grid({ canvas, width, height, pixelRatio: 1 });
    const app = new Mot([stage]);
    app.render();
    return {
      step(t) {
        if (translucent) {
          for (let i = (t - 1) % period; i < count; i += period)
            stage.childMap[items[i].key].setState({ spin: 0.57 * t });
        } else {
          const next = stage.state.items.slice();
          replace(next, t);
          stage.setState({ items: next });
        }
        app.flush();
      },
      get stats() {
        return stage.stats;
      },
      destroy() {
        app.destroy();
      },
    };
  }

  function mountHand(canvas, items) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    configure(scene, camera);
    scene.matrixWorldAutoUpdate = false;
    const shape = geometry();
    const paint = material();
    const batch = translucent ? undefined : new THREE.InstancedMesh(shape, paint, count);
    const meshes = [];
    const transform = new THREE.Object3D();

    function update(slot, spin = 0) {
      pose(transform, slot, items[slot].props.angle + spin);
      transform.updateMatrix();
      if (batch) batch.setMatrixAt(slot, transform.matrix);
      else meshes[slot].matrixWorld.copy(transform.matrix);
    }

    if (batch) {
      batch.frustumCulled = false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(batch);
    }
    for (let i = 0; i < count; i++) {
      if (!batch) {
        const mesh = new THREE.Mesh(shape, paint);
        mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
        meshes.push(mesh);
        scene.add(mesh);
      }
      update(i);
    }
    renderer.render(scene, camera);
    return {
      step(t) {
        if (batch) {
          const first = replace(items, t);
          for (let i = first; i < first + edits; i++) update(i);
          batch.instanceMatrix.addUpdateRange(first * 16, edits * 16);
          batch.instanceMatrix.needsUpdate = true;
        } else {
          for (let i = (t - 1) % period; i < count; i += period) update(i, 0.57 * t);
        }
        renderer.render(scene, camera);
      },
      get stats() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles };
      },
      destroy() {
        batch?.dispose();
        shape.dispose();
        paint.dispose();
        renderer.dispose();
      },
    };
  }

  let session;
  return {
    name: translucent ? 'transparent' : 'churn',
    width,
    height,
    mount(canvas, mode) {
      if (session) throw Error('Destroy the previous grid before mounting again');
      if (mode !== 'motmot' && mode !== 'hand') throw Error('Unknown grid mode: ' + mode);
      const items = Array.from({ length: count }, (_, slot) => record(slot, slot, (slot % 23) * 0.14));
      session = mode === 'motmot' ? mountMotmot(canvas, items) : mountHand(canvas, items);
    },
    step(t) {
      session.step(t);
    },
    get stats() {
      return session.stats;
    },
    destroy() {
      session?.destroy();
      session = undefined;
    },
  };
}
