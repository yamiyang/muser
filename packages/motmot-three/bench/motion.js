import { legacySwarm } from './legacy-scenes.js';

// A spiral of 4,096 faceted particles. Mount draws the initial pose, then
// step(0), step(1), ... advance each particle at its own angular velocity.
export function motion(api) {
  const { THREE, Mot, mot } = api;
  const count = 4096;
  const width = 960;
  const height = 640;
  let active;

  function orbit(_, i) {
    const radius = Math.sqrt((i + 0.5) / count);
    return {
      phase: (i * 2.399963229728653) % (2 * Math.PI),
      radius: 1.4 + 16 * radius,
      speed: 0.033 - 0.023 * radius,
    };
  }

  function pose(object, path, angle) {
    const azimuth = path.phase + angle;
    const wave = 3 * azimuth - path.radius * 0.72;
    const r = path.radius + 0.5 * Math.sin(wave);
    object.position.set(1.47 * r * Math.cos(azimuth), r * Math.sin(azimuth), 4 * Math.cos(wave));
    object.rotation.set(path.phase + 4 * angle, path.radius - 3 * angle, azimuth, 'YXZ');
  }

  // Baked face colours keep lighting identical and leave only transforms to animate.
  function crystal() {
    const shape = new THREE.OctahedronGeometry(0.32).scale(1.35, 0.67, 0.82);
    const colors = [];
    for (const hex of [0x8af7e6, 0x1ba8a8, 0x14838c, 0x4769d8, 0xffb166, 0x668bff, 0xaceaff, 0x3561ba]) {
      const color = new THREE.Color(hex);
      for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
    }
    shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return shape;
  }
  const material = () => new THREE.MeshBasicMaterial({ vertexColors: true });

  function configure(scene, camera) {
    scene.background = new THREE.Color(0x091325);
    // At the closest depth, visible half-height exceeds 20 world units.
    // All orbits, including crystal extents, stay within +/-18.34.
    camera.position.z = 54;
  }

  function create(scene, camera, paths = Array.from({ length: count }, orbit)) {
    configure(scene, camera);
    const batch = new THREE.InstancedMesh(crystal(), material(), count);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.frustumCulled = false;
    const scratch = new THREE.Object3D();
    function step(t) {
      for (let i = 0; i < count; i++) {
        const path = paths[i];
        pose(scratch, path, (t + 1) * path.speed);
        scratch.updateMatrix();
        batch.setMatrixAt(i, scratch.matrix);
      }
      batch.instanceMatrix.needsUpdate = true;
    }
    step(-1);
    return {
      objects: [batch],
      step,
      destroy() {
        batch.dispose();
        batch.geometry.dispose();
        batch.material.dispose();
      },
    };
  }

  function direct(canvas, paths) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    const model = create(scene, camera, paths);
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

  function addCrystal(group, shared) {
    const mesh = new THREE.Mesh(shared(crystal), shared(material));
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  function swarm(config, paths) {
    const particles = [];
    const Particle = mot('three', ({ group, shared, signal, expose }) => {
      const angle = signal(0);
      expose({ angle });
      addCrystal(group, shared);
      return ({ path }) => pose(group, path, angle.value);
    });
    const Swarm = mot('scene', ({ scene, camera, child }) => {
      configure(scene, camera);
      return () => {
        for (let i = 0; i < count; i++) particles[i] = child(Particle, String(i), { path: paths[i] });
      };
    });
    return {
      stage: Swarm(config),
      update(t) {
        for (let i = 0; i < count; i++) particles[i].api.angle.value = (t + 1) * paths[i].speed;
      },
    };
  }

  function components(canvas, paths) {
    const config = { canvas, width, height, pixelRatio: 1 };
    const { stage, update } = mot
      ? swarm(config, paths)
      : legacySwarm(api, config, paths, configure, addCrystal, pose);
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

  return {
    name: 'motion',
    width,
    height,
    create,
    mount(canvas, mode) {
      if (active) throw Error('Destroy the previous motion scene before mounting');
      if (mode !== 'hand' && mode !== 'motmot') throw Error('Unknown motion mode ' + mode);
      const paths = Array.from({ length: count }, orbit);
      active = mode === 'hand' ? direct(canvas, paths) : components(canvas, paths);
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
