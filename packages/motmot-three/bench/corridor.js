import { legacyWarehouse } from './legacy-scenes.js';

// A camera flies between two five-tier racks. Each of the 320 bays contains
// ten storage bins and a section of marked floor. Only the camera moves.
export function corridor(api) {
  const { THREE, Mot, mot } = api;
  const width = 960,
    height = 640;
  const bays = 320,
    pitch = 1.9,
    levels = 5;
  const sky = 0xd0dfe5;
  const initial = -1;

  // Bake face illumination into the shared assets. A bin (including its
  // shelf, trim and label) is one indexed mesh with a single opaque material.
  function model(build) {
    const cube = new THREE.BoxGeometry();
    const { position, normal } = cube.attributes;
    const vertices = [],
      colors = [],
      indices = [];
    function box(x, y, z, w, h, d, rgb) {
      const color = new THREE.Color(rgb);
      const base = vertices.length / 3;
      for (let i = 0; i < position.count; i++) {
        vertices.push(x + w * position.getX(i), y + h * position.getY(i), z + d * position.getZ(i));
        const light = normal.getY(i) > 0 ? 1 : normal.getY(i) < 0 ? 0.4 : normal.getX(i) ? 0.8 : 0.58;
        colors.push(color.r * light, color.g * light, color.b * light);
      }
      for (const i of cube.index.array) indices.push(base + i);
    }
    build(box);
    cube.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
  const floor = () =>
    model((box) => {
      box(0, -0.06, 0, 9.5, 0.12, pitch - 0.006, 0x68798a);
      for (const side of [-1, 1]) box(2.52 * side, 0.006, 0, 0.095, 0.012, pitch - 0.006, 0xffbb48);
      box(0, 0.006, 0, 0.06, 0.012, 0.83, 0xd8e2ec);
    });
  const bin = (tint) => () =>
    model((box) => {
      box(0, 0.08, 0, 1.72, 0.16, pitch - 0.012, 0x243345);
      box(0.83, 0.65, -0.9, 0.09, 1.3, 0.075, 0x354961);
      box(0, 0.63, 0, 1.5, 0.91, 1.61, tint);
      box(0, 1.13, 0, 1.56, 0.09, 1.67, tint);
      box(0.757, 0.83, 0, 0.014, 0.1, 0.46, 0x23313f);
      box(0.757, 0.45, -0.4, 0.014, 0.24, 0.49, 0xfff8e9);
      box(0.768, 0.48, -0.43, 0.008, 0.042, 0.33, 0x333f4c);
      box(0.768, 0.41, -0.48, 0.008, 0.023, 0.23, 0x333f4c);
    });
  const shapes = [floor, bin(0x26b8ae), bin(0xf48949), bin(0x5079bb), bin(0xe5caa2)];
  const materials = shapes.map(() => () => new THREE.MeshBasicMaterial({ vertexColors: true }));

  function layout() {
    const objects = [];
    for (let i = 0; i < bays; i++) {
      const z = -i * pitch;
      objects.push({ kind: 0, x: 0, y: 0, z, turn: 0 });
      for (let level = 0; level < levels; level++) {
        for (let bank = 0; bank < 2; bank++) {
          const color = (i * 13 + level * 2 + bank + Math.floor(i / 7) + Math.floor((i * level) / 3)) % 4;
          objects.push({
            kind: color + 1,
            x: bank ? 3.8 : -3.8,
            y: level * 1.3,
            z,
            turn: bank ? Math.PI : 0,
          });
        }
      }
    }
    return objects;
  }
  function place(object, spec) {
    object.position.set(spec.x, spec.y, spec.z);
    object.rotation.y = spec.turn;
  }
  function configure(scene, camera) {
    scene.background = new THREE.Color(sky);
    scene.fog = new THREE.Fog(sky, 16, 67);
    camera.fov = 63;
    camera.near = 0.12;
    camera.far = 69;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function fly(camera, t) {
    const span = (bays - 50) * pitch;
    const travel = ((t - initial) * 2.83) % span;
    const z = -12 - ((travel + span) % span);
    camera.position.set(1.35 * Math.sin(0.18 * t), 2.7 + 1.07 * Math.sin(0.097 * t), z);
    camera.lookAt(3.26 * Math.sin(0.21 * t), 3.1 + 1.43 * Math.cos(0.121 * t), z - 9);
  }

  // A stable child owns the inventory so a camera change never asks the
  // application to declare every item again. Visibility belongs to Motmot.
  function warehouse(config, bins) {
    const items = bins.map((make) =>
      mot('three', ({ group, shared }) => {
        group.add(make(shared));
        return (props) => place(group, props);
      })
    );
    const Inventory = mot('three', ({ child }) => {
      const all = layout();
      return () => {
        for (let i = 0; i < all.length; i++) child(items[all[i].kind], 'item-' + i, all[i]);
      };
    });
    const Warehouse = mot('scene', ({ scene, camera, signal, expose, child }) => {
      const time = signal(initial);
      expose({ time });
      configure(scene, camera);
      return () => {
        child(Inventory, 'inventory', {});
        fly(camera, time.value);
      };
    });
    const stage = Warehouse(config);
    return {
      stage,
      update(t) {
        stage.api.time.value = t;
      },
    };
  }

  function mountMotmot(canvas) {
    const config = { canvas, width, height, pixelRatio: 1 };
    const bins = shapes.map(
      (make, kind) => (shared) => new THREE.Mesh(shared(make), shared(materials[kind]))
    );
    const { stage, update } = mot
      ? warehouse(config, bins)
      : legacyWarehouse(api, config, bins, layout, place, configure, fly, initial);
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

  // Manual baseline. Preserve creation order within each batch. Coarse
  // bounds only reject whole runs. Survivors use Three's exact sphere test.
  function buildBatch(specs, kind) {
    const geometry = shapes[kind](),
      material = materials[kind]();
    const mesh = new THREE.InstancedMesh(geometry, material, specs.length);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const pose = new THREE.Object3D();
    const matrices = new Float32Array(specs.length * 16);
    const spheres = [],
      runs = [];
    const slots = new Int32Array(specs.length).fill(-1);
    const runSize = 16;
    for (let start = 0; start < specs.length; start += runSize) {
      const end = Math.min(start + runSize, specs.length);
      const bounds = new THREE.Sphere();
      for (let i = start; i < end; i++) {
        place(pose, specs[i]);
        pose.updateMatrix();
        pose.matrix.toArray(matrices, i * 16);
        // Test bounds in double precision even though instance data is float32.
        const sphere = geometry.boundingSphere.clone().applyMatrix4(pose.matrix);
        spheres.push(sphere);
        bounds.union(sphere);
      }
      bounds.radius += 1e-7;
      runs.push({ start, end, bounds });
    }
    const attr = mesh.instanceMatrix;
    let initialized = false;
    return {
      mesh,
      update(frustum) {
        let count = 0,
          first = -1,
          endSlot = 0;
        for (const run of runs) {
          if (!frustum.intersectsSphere(run.bounds)) continue;
          for (let i = run.start; i < run.end; i++) {
            if (!frustum.intersectsSphere(spheres[i])) continue;
            if (slots[count] !== i) {
              slots[count] = i;
              if (first < 0) first = count;
              endSlot = count + 1;
              for (let j = 0; j < 16; j++) attr.array[count * 16 + j] = matrices[i * 16 + j];
            }
            count++;
          }
        }
        mesh.count = count;
        if (initialized && first >= 0) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(first * 16, (endSlot - first) * 16);
          attr.needsUpdate = true;
        }
        initialized = true;
        return count;
      },
      destroy() {
        mesh.removeFromParent();
        mesh.dispose();
        material.dispose();
        geometry.dispose();
      },
    };
  }

  function create(scene, camera) {
    configure(scene, camera);
    const groups = shapes.map(() => []);
    for (const spec of layout()) groups[spec.kind].push(spec);
    const batches = groups.map(buildBatch);
    const frustum = new THREE.Frustum(),
      projection = new THREE.Matrix4();
    let instances;
    function step(t) {
      fly(camera, t);
      camera.updateMatrixWorld();
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
      instances = 0;
      for (const batch of batches) instances += batch.update(frustum);
    }
    step(initial);
    return {
      objects: batches.map((batch) => batch.mesh),
      step,
      get instances() {
        return instances;
      },
      destroy() {
        for (const batch of batches) batch.destroy();
      },
    };
  }

  function mountHand(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const model = create(scene, camera);
    scene.add(...model.objects);
    renderer.render(scene, camera);
    return {
      step(t) {
        model.step(t);
        renderer.render(scene, camera);
      },
      get stats() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles, instances: model.instances };
      },
      destroy() {
        model.destroy();
        renderer.dispose();
      },
    };
  }

  let active;
  return {
    name: 'corridor',
    width,
    height,
    create,
    mount(canvas, mode) {
      if (active) throw Error('Destroy the previous corridor before mounting');
      if (mode === 'hand') active = mountHand(canvas);
      else if (mode === 'motmot') active = mountMotmot(canvas);
      else throw Error('Unsupported corridor mode ' + mode);
    },
    step(t) {
      active.step(t);
    },
    get stats() {
      return active.stats;
    },
    destroy() {
      active?.destroy();
      active = undefined;
    },
  };
}
