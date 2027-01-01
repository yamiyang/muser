import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { RenderDirty: D } = require('motmot/core');
const {
  AdditiveBlending,
  AlwaysDepth,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGPUCoordinateSystem,
} = require('three');
const { Batches } = require('./dist/batches.js');
const { componentGroup } = require('./dist/groups.js');
const policies = require('./dist/properties.js');

// A new property must be exercised through a real invalidation, including
// identity changes on a shared resource and custom method fallbacks.
const poses = {
  position: (o) => (o.position.y = 0.1),
  rotation: (o) => (o.rotation.z = 0.45),
  quaternion: (o) => o.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.1),
  scale: (o) => (o.scale.y = 1.3),
  pivot: (o) => {
    o.rotation.z = 0.1;
    o.pivot = new Vector3(0.1, 0.2, 0);
  },
  matrix: (o) => {
    o.matrixAutoUpdate = false;
    o.matrix.makeRotationZ(0.1);
  },
  matrixWorld: (o) => {
    o.matrixWorldAutoUpdate = false;
    o.matrixWorld.makeTranslation(-0.1, 0, 0);
  },
  matrixAutoUpdate: (o) => {
    o.matrixAutoUpdate = false;
    o.matrix.makeTranslation(0.5, 0, 0);
  },
  matrixWorldAutoUpdate: (o) => {
    o.matrixWorldAutoUpdate = false;
    o.matrixWorld.makeRotationY(0.2);
  },
  matrixWorldNeedsUpdate: (o) => {
    o.matrixAutoUpdate = false;
    o.matrix.makeTranslation(0.2, 0, 0);
    o.matrixWorldNeedsUpdate = true;
  },
};
const custom = () => {};
const barriers = {
  objectImpact: {
    visible: ({ mesh }) => (mesh.visible = false),
    layers: ({ mesh }) => mesh.layers.set(3),
    frustumCulled: ({ mesh }) => (mesh.frustumCulled = true),
    renderOrder: ({ mesh }) => (mesh.renderOrder = 10),
    castShadow: ({ mesh }) => (mesh.castShadow = true),
    receiveShadow: ({ mesh }) => (mesh.receiveShadow = true),
    parent: ({ mesh, scene }) => scene.children[0].add(mesh),
    children: ({ owner }) => owner.add(new Group()),
    updateMatrix: ({ owner }) => (owner.updateMatrix = custom),
    updateWorldMatrix: ({ owner }) => (owner.updateWorldMatrix = custom),
    updateMatrixWorld: ({ mesh }) => (mesh.updateMatrixWorld = custom),
    onBeforeRender: ({ mesh }) => (mesh.onBeforeRender = custom),
    onAfterRender: ({ mesh }) => (mesh.onAfterRender = custom),
    intersectsFrustum: ({ mesh }) => (mesh.intersectsFrustum = () => true),
  },
  meshImpact: {
    geometry: ({ mesh }) => (mesh.geometry = mesh.geometry.clone()),
    material: ({ mesh }) => (mesh.material = mesh.material.clone()),
    morphTargetInfluences: ({ mesh }) => (mesh.morphTargetInfluences = [1]),
  },
  materialImpact: {
    visible: false,
    transparent: true,
    opacity: 0.5,
    alphaHash: true,
    alphaTest: 0.2,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    depthFunc: AlwaysDepth,
    colorWrite: false,
    stencilWrite: true,
    polygonOffset: true,
    clippingPlanes: [],
    onBeforeCompile: custom,
    onBeforeRender: custom,
    customProgramCacheKey: custom,
  },
  geometryImpact: {
    boundingSphere: ({ geometry }) => (geometry.boundingSphere.center.x = 100),
  },
  cameraImpact: {
    projectionMatrix: ({ camera }) => {
      camera.zoom = 1.1;
      camera.updateProjectionMatrix();
    },
    matrixWorldInverse: ({ camera }) => (camera.position.y = 0.05),
    layers: ({ camera }) => camera.layers.set(2),
    coordinateSystem: ({ camera }) => (camera.coordinateSystem = WebGPUCoordinateSystem),
    reversedDepth: ({ camera }) => (camera._reversedDepth = true),
  },
};

function setup(t, field) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  const near = field === 'coordinateSystem' || field === 'reversedDepth';
  camera.position.z = near ? 0.15 : 5;
  const geometry = new PlaneGeometry(0.01, 0.01);
  const material = new MeshBasicMaterial();
  const owners = Array.from({ length: 4 }, (_, i) => {
    const group = componentGroup();
    group.position.x = (i - 2) * 0.02;
    group.add(new Mesh(geometry, material));
    scene.add(group);
    return group;
  });
  const owner = owners.at(-1),
    mesh = owner.children[0];
  if (field === 'frustumCulled') {
    mesh.position.x = 25;
    mesh.frustumCulled = false;
  }
  const batches = new Batches();
  const renderer = {
    info: { render: { calls: 0, triangles: 0 } },
    render(scene) {
      this.draws = scene.children.map((node) => {
        if (!node.isInstancedMesh) return [node.id, ...node.matrixWorld.elements];
        const attribute = node.instanceMatrix;
        attribute.clearUpdateRanges();
        return [node.material.id, node.geometry.id, ...attribute.array.subarray(0, node.count * 16)];
      });
    },
  };
  t.after(() => {
    batches.dispose();
    geometry.dispose();
    material.dispose();
    if (mesh.geometry !== geometry) mesh.geometry.dispose();
    if (mesh.material !== material) mesh.material.dispose();
  });
  function check(changes) {
    batches.render(renderer, scene, camera, true, changes);
    const actual = renderer.draws;
    const fresh = new Batches();
    try {
      fresh.render(renderer, scene, camera, true);
      assert.deepEqual(actual, renderer.draws, field);
    } finally {
      fresh.dispose();
    }
    return batches.stats;
  }
  assert.equal(check().instances, owners.length);
  return { check, scene, mesh, owner, camera, geometry, material, renderer, batches };
}

test('every retained Three property has an owner, nonempty mask and a mutation test', () => {
  assert.deepEqual(Object.keys(policies).sort(), Object.keys(barriers).sort());
  for (const [owner, entries] of Object.entries(policies)) {
    const cases = owner === 'objectImpact' ? { ...poses, ...barriers[owner] } : barriers[owner];
    assert.deepEqual(Object.keys(entries).sort(), Object.keys(cases).sort(), owner);
    for (const mask of Object.values(entries)) assert.ok(mask && !(mask & ~D.Full));
  }
});

test('pose inputs reach the world matrix and only their changed slot is written', (t) => {
  for (const [field, edit] of Object.entries(poses)) {
    const { owner, check } = setup(t, field);
    assert.equal(policies.objectImpact[field], D.Transform | D.Bounds | D.Visibility | D.Input);
    edit(owner);
    const update = check();
    assert.equal(update.incremental, true, field);
    assert.equal(update.updatedInstances, 1, field);
    assert.equal(check().updatedInstances, 0, field);
  }
});

for (const [owner, fields] of Object.entries(barriers)) {
  test(owner + ' invalidation paths match a fresh draw list', (t) => {
    for (const [field, edit] of Object.entries(fields)) {
      const f = setup(t, field);
      if (owner === 'materialImpact') f.material[field] = edit;
      else edit(f);
      // Keep the combined projection unchanged for convention edits.
      const convention = field === 'coordinateSystem' || field === 'reversedDepth';
      const update = f.check(convention ? [f.owner] : undefined);
      const camera = field === 'projectionMatrix' || field === 'matrixWorldInverse';
      assert.equal(update.incremental, camera, field);
      if (convention) assert.equal(update.instances, 0);
      if (camera) assert.equal(update.updatedInstances, 0);
    }
  });
}

test('an aliased scene matrix invalidates sparse work outside the requested subtree', (t) => {
  const { scene, owner, check } = setup(t);
  scene.matrixAutoUpdate = false;
  scene.matrixWorld.makeTranslation(0.2, 0, 0);
  const update = check([owner]);
  assert.equal(update.incremental, false);
  assert.equal(update.updatedInstances, 4);
});

test('a late rejection preserves manual parent propagation for untouched descendants', (t) => {
  const { scene, owner, mesh, check } = setup(t, 'manual');
  scene.matrixAutoUpdate = owner.matrixAutoUpdate = mesh.matrixAutoUpdate = false;
  owner.matrix.makeTranslation(0.4, 0.2, 0);
  owner.matrixWorldNeedsUpdate = true;
  // A late method rejection must not consume the sole dirty bit before
  // the fallback traversal reaches a child with a manual local matrix.
  const update = mesh.updateMatrixWorld;
  mesh.updateMatrixWorld = function (force) {
    update.call(this, force);
  };
  assert.equal(check().incremental, false);
  assert.equal(mesh.matrixWorld.elements[12], 0.4);
  assert.equal(mesh.matrixWorld.elements[13], 0.2);
});

test('late rejection never calls custom matrix methods twice or publishes failed list state', (t) => {
  const { check, owner, scene, renderer, batches, camera } = setup(t);
  let calls = 0;
  const matrix = scene.children[0].matrix;
  const compose = matrix.compose;
  matrix.compose = function (...args) {
    calls++;
    return compose.apply(this, args);
  };
  owner.visible = false;
  batches.render(renderer, scene, camera, true);
  assert.equal(calls, 1);
  delete matrix.compose;
  owner.visible = true;
  check();
  const render = renderer.render;
  renderer.render = () => {
    throw Error('interrupted');
  };
  assert.throws(() => check(), /interrupted/);
  renderer.render = render;
  assert.equal(check().incremental, false);
  assert.equal(check().incremental, true);
});
