import { legacyTown } from '../legacy-scenes.js';

// A coastal town. The same layout, local matrices and animation functions
// feed an ordinary component hierarchy and a hand-packed Three.js scene.
const width = 960;
const height = 640;

export function mixed(THREE) {
  function configure(scene, camera) {
    scene.background = new THREE.Color(0xe6eef9);
    camera.fov = 25;
    camera.position.set(8, 39, 28);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }

  // Facet shading is baked into each shared geometry. No per-frame lights
  // or texture loading. The two singleton meshes use ordinary Three draws.
  function town() {
    function shade(make) {
      return () => {
        const shape = make();
        const n = shape.attributes.normal;
        const colors = [];
        for (let i = 0; i < n.count; i++) {
          const v = 0.39 + 0.58 * Math.max(0, n.getY(i) - 0.43 * n.getX(i) + 0.36 * n.getZ(i));
          colors.push(v, v, 0.07 + 0.93 * v);
        }
        shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        return shape;
      };
    }
    const box = shade(() => new THREE.BoxGeometry());
    const column = shade(() => new THREE.CylinderGeometry(0.39, 0.5, 1, 8));
    const roof = shade(() => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4));
    const disc = shade(() => new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2));
    const pine = shade(() => new THREE.ConeGeometry(0.5, 1, 7));
    const crown = shade(() => new THREE.DodecahedronGeometry(0.5));
    const hub = shade(() => new THREE.IcosahedronGeometry(0.5));
    const paints = new Map();
    function part(shape, color, x, y, z, w, h, d, roll = 0) {
      if (!paints.has(color))
        paints.set(color, () => new THREE.MeshBasicMaterial({ color, vertexColors: true }));
      const local = new THREE.Matrix4()
        .makeRotationZ(roll)
        .scale(new THREE.Vector3(w, h, d))
        .setPosition(x, y, z);
      return { shape, paint: paints.get(color), local };
    }

    const white = 0xfff8e6,
      navy = 0x294666,
      vermilion = 0xff5b39;
    const roots = [
      {
        parts: [
          part(box, 0x98cf8d, 0, -0.28, 0, 24.4, 0.56, 16.4),
          part(box, 0x369fdd, 0, 0, 0, 24.42, 0.06, 2.1),
        ],
      },
    ];
    const blades = [part(hub, vermilion, 0, 0, 0.07, 0.19, 0.19, 0.19)];
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3,
        dx = -Math.sin(a),
        dy = Math.cos(a);
      blades.push(part(box, white, dx * 0.27, dy * 0.27, 0, 0.088, 0.53, 0.05, a));
      blades.push(part(box, vermilion, dx * 0.58, dy * 0.58, 0, 0.088, 0.1, 0.05, a));
    }
    // Permute fourteen plots per column. Forty-eight towers each own a
    // yawing nacelle, whose child rotor also has its own angular velocity.
    for (let col = 0; col < 24; col++) {
      const x = col - 11.5;
      for (let row = 0; row < 14; row++) {
        const z = row < 7 ? row - 7.5 : row - 5.5;
        const id = col * 14 + row;
        const kind = (row * 5 + col * 9 + col * col) % 14;
        const phase = id * 2.399963;
        const parts = [part(disc, 0x64ae77, x + 0.1, 0.009, z + 0.035, 0.79, 1, 0.58)];
        const plot = { parts };
        roots.push(plot);
        if (kind < 2) {
          parts.push(
            part(column, navy, x, 0.12, z, 0.37, 0.24, 0.37),
            part(column, white, x, 0.94, z, 0.12, 1.55, 0.12)
          );
          plot.child = {
            parts: [part(box, navy, 0, 0, 0, 0.21, 0.2, 0.47)],
            pose: (m, t) => m.makeRotationY(0.45 * Math.sin(phase + t * 0.045)).setPosition(x, 1.72, z),
            child: {
              parts: blades,
              pose: (m, t) => m.makeRotationZ(phase - t * (0.09 + 0.006 * (id % 17))).setPosition(0, 0, 0.28),
            },
          };
        } else if (kind < 6) {
          const h = 0.43 + (id % 4) * 0.1;
          const paint = [vermilion, 0xe8a435, 0x3369a4][id % 3];
          parts.push(
            part(box, white, x, h / 2, z, 0.72, h, 0.61),
            part(roof, paint, x, h + 0.18, z, 0.86, 0.36, 0.76),
            part(box, navy, x - 0.17, 0.17, z + 0.31, 0.16, 0.34, 0.03),
            part(box, navy, x + 0.15, 0.31, z + 0.31, 0.21, 0.15, 0.03),
            part(box, 0xbe6848, x + 0.2, h + 0.23, z - 0.09, 0.12, 0.39, 0.12)
          );
        } else {
          const h = 0.54 + (id % 5) * 0.11;
          const paint = [0x177c68, 0x23966e, 0x4faa6d][id % 3];
          parts.push(
            part(column, 0x875439, x, 0.21, z, 0.13, 0.42, 0.13),
            part(kind < 10 ? pine : crown, paint, x, 0.31 + h / 2, z, 0.65, h, 0.65)
          );
        }
      }
    }
    for (let i = 0; i < 24; i++) {
      const dir = i % 2 ? -1 : 1;
      roots.push({
        parts: [
          part(box, navy, 0, 0.1, 0, 1.1, 0.16, 0.48),
          part(box, white, -0.22, 0.26, 0, 0.38, 0.26, 0.38),
          part(box, vermilion, 0.18, 0.25, 0, 0.31, 0.21, 0.35),
          part(box, 0xb6ebef, -0.72, 0.04, 0, 0.31, 0.02, 0.16),
        ],
        pose: (m, t) =>
          m
            .makeRotationY(dir < 0 ? Math.PI : 0)
            .setPosition(dir * (((2 * Math.floor(i / 2) + t * 0.063) % 24) - 11.5), 0, dir * 0.5),
      });
    }
    return roots;
  }

  function addSection(group, shared, parts) {
    for (const part of parts) {
      const mesh = new THREE.Mesh(shared(part.shape), shared(part.paint));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.local);
      group.add(mesh);
    }
    group.matrixAutoUpdate = false;
  }

  function signalTown(mot, config) {
    const moving = [];
    const Section = mot('three', ({ group, shared, signal, child }) => {
      const tick = signal(0);
      let initialized = false;
      return ({ parts, pose, child: joint }) => {
        // The town layout never changes. Build each keyed section once,
        // on its first render when its immutable part list becomes available.
        if (!initialized) {
          addSection(group, shared, parts);
          if (pose) moving.push(tick);
          initialized = true;
        }
        if (pose) {
          pose(group.matrix, tick.value);
          group.matrixWorldNeedsUpdate = true;
        }
        if (joint) child(Section, 'joint', joint);
      };
    });
    const Town = mot('scene', ({ scene, camera, child }) => {
      configure(scene, camera);
      const roots = town();
      return () => {
        for (let i = 0; i < roots.length; i++) child(Section, String(i), roots[i]);
      };
    });
    return {
      stage: Town(config),
      update(t) {
        for (const tick of moving) tick.value = t;
      },
    };
  }

  function mountMot(canvas, api) {
    const { Mot, mot, batching = true } = api;
    const config = { canvas, width, height, pixelRatio: 1 };
    const { stage, update } = mot
      ? signalTown(mot, config)
      : legacyTown(api, config, town, configure, addSection);
    stage.batching = batching;
    const app = new Mot([stage]);
    app.render();
    return {
      step(_, tick) {
        update(tick);
        app.flush();
      },
      get stats() {
        return { ...stage.stats, frame: stage.framesRendered };
      },
      destroy() {
        app.destroy();
      },
    };
  }

  function create(scene, camera) {
    configure(scene, camera);
    const assets = new Map(),
      batches = new Map(),
      moving = [],
      objects = [];
    function shared(factory) {
      if (!assets.has(factory)) assets.set(factory, factory());
      return assets.get(factory);
    }
    // Build a static packing plan once. Only moving sections are visited on
    // subsequent frames. A child references its parent's current world matrix.
    const jobs = [],
      edits = [];
    function plan(section, parent) {
      const world = new THREE.Matrix4();
      const slots = [];
      for (const part of section.parts) {
        const geometry = shared(part.shape),
          paint = shared(part.paint);
        if (!batches.has(geometry)) batches.set(geometry, new Map());
        const materials = batches.get(geometry);
        if (!materials.has(paint)) materials.set(paint, { count: 0 });
        const batch = materials.get(paint);
        const slot = batch.count++;
        slots.push({ batch, slot, local: part.local });
        if (section.pose) {
          if (!batch.ranges) {
            batch.ranges = [];
            edits.push(batch);
          }
          const last = batch.ranges.at(-1);
          if (last && last.end === slot) last.end++;
          else batch.ranges.push({ start: slot, end: slot + 1 });
        }
      }
      const item = { pose: section.pose, world, parent, slots };
      jobs.push(item);
      if (section.pose) moving.push(item);
      if (section.child) plan(section.child, world);
    }
    for (const root of town()) plan(root);
    const scratch = new THREE.Matrix4();
    function write({ pose, world, parent, slots }, tick) {
      if (pose) pose(world, tick);
      if (parent) world.premultiply(parent);
      for (const { batch, slot, local } of slots) {
        scratch.multiplyMatrices(world, local);
        if (batch.count === 1) {
          batch.mesh.matrix.copy(scratch);
          batch.mesh.matrixWorldNeedsUpdate = true;
        } else batch.mesh.setMatrixAt(slot, scratch);
      }
    }
    for (const [geometry, materials] of batches) {
      for (const [paint, batch] of materials) {
        const mesh = (batch.mesh =
          batch.count === 1
            ? new THREE.Mesh(geometry, paint)
            : new THREE.InstancedMesh(geometry, paint, batch.count));
        mesh.frustumCulled = mesh.matrixAutoUpdate = false;
        if (batch.ranges) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        objects.push(mesh);
      }
    }
    for (const job of jobs) write(job, 0);
    return {
      objects,
      step(_, tick) {
        for (const job of moving) write(job, tick);
        for (const { mesh, ranges } of edits) {
          for (const { start, end } of ranges)
            mesh.instanceMatrix.addUpdateRange(start * 16, (end - start) * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      },
      destroy() {
        for (const mesh of objects) if (mesh.isInstancedMesh) mesh.dispose();
        for (const entry of assets.values()) entry.dispose();
      },
    };
  }
  return { width, height, phases: ['mixed'], mountMot, create };
}
