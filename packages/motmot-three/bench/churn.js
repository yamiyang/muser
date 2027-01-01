import { legacyGrid } from './legacy-scenes.js';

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

function grid(api, translucent) {
  const { THREE, Mot, mot } = api;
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

  function initialItems() {
    return Array.from({ length: count }, (_, slot) => record(slot, slot, (slot % 23) * 0.14));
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

  function addCell(group, shared) {
    const mesh = new THREE.Mesh(shared(geometry), shared(material));
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  function signalGrid(config, items) {
    const Cell = mot('three', ({ group, shared, signal, expose }) => {
      const spin = signal(0);
      expose({ spin });
      addCell(group, shared);
      return ({ slot, angle }) => pose(group, slot, angle + spin.value);
    });
    const Grid = mot('scene', ({ scene, camera, signal, expose, child }) => {
      const rows = signal(items);
      expose({ rows });
      configure(scene, camera);
      return () => {
        for (const item of rows.value) child(Cell, item.key, item.props);
      };
    });
    const stage = Grid(config);
    return {
      stage,
      update(t) {
        if (translucent) {
          for (let i = (t - 1) % period; i < count; i += period)
            stage.childMap[items[i].key].api.spin.value = 0.57 * t;
        } else {
          const next = stage.api.rows.value.slice();
          replace(next, t);
          stage.api.rows.value = next;
        }
      },
    };
  }

  function mountMotmot(canvas, items) {
    const config = { canvas, width, height, pixelRatio: 1 };
    const { stage, update } = mot
      ? signalGrid(config, items)
      : legacyGrid(api, config, items, configure, addCell, pose, replace, translucent, period);
    const app = new Mot([stage]);
    app.render();
    return {
      step(t) {
        update(t);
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

  function create(scene, camera, items = initialItems()) {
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
    }
    for (let i = 0; i < count; i++) {
      if (!batch) {
        const mesh = new THREE.Mesh(shape, paint);
        mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
        meshes.push(mesh);
      }
      update(i);
    }
    return {
      objects: batch ? [batch] : meshes,
      step(t) {
        if (batch) {
          const first = replace(items, t);
          for (let i = first; i < first + edits; i++) update(i);
          batch.instanceMatrix.addUpdateRange(first * 16, edits * 16);
          batch.instanceMatrix.needsUpdate = true;
        } else {
          for (let i = (t - 1) % period; i < count; i += period) update(i, 0.57 * t);
        }
      },
      destroy() {
        batch?.dispose();
        shape.dispose();
        paint.dispose();
      },
    };
  }

  function mountHand(canvas, items) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    const model = create(scene, camera, items);
    scene.add(...model.objects);
    renderer.render(scene, camera);
    return {
      step(t) {
        model.step(t);
        renderer.render(scene, camera);
      },
      get stats() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles };
      },
      destroy() {
        model.destroy();
        renderer.dispose();
      },
    };
  }

  let session;
  return {
    name: translucent ? 'transparent' : 'churn',
    width,
    height,
    create,
    mount(canvas, mode) {
      if (session) throw Error('Destroy the previous grid before mounting again');
      if (mode !== 'motmot' && mode !== 'hand') throw Error('Unknown grid mode: ' + mode);
      const items = initialItems();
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
