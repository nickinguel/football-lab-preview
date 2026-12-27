import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

export function loadHuman(profile, kit) {
  if (!['lean', 'standard', 'power'].includes(profile)) throw Error('Unknown human profile');
  return new GLTFLoader().loadAsync(new URL('../human/' + profile + '.glb', import.meta.url).href)
    .then(({ scene }) => {
      scene.traverse(node => {
        if (node.material?.name === 'Jersey') node.material.color.setHex(kit.shirt);
        if (node.material?.name === 'Shorts') node.material.color.setHex(kit.shorts);
      });
      return bindHuman(scene);
    });
}

// Each exported bone has its own roll. Express Motion deltas in the rest
// frame of the parent, then multiply by the glTF local bind quaternion.
export function bindHuman(root) {
  root.updateMatrixWorld(true);
  const actor = { root };
  const frames = {};
  const ground = [];
  const contacts = {};
  const point = new THREE.Vector3();
  root.traverse(node => {
    if (node.isBone) {
      actor[node.name] = node;
      const parent = node.parent.getWorldQuaternion(new THREE.Quaternion());
      frames[node.name] = {
        inverse: parent.clone().invert(),
        tail: parent.multiply(node.quaternion),
        position: node.position.clone()
      };
    }
    if (!node.isSkinnedMesh) return;
    node.frustumCulled = false;
    const positions = node.geometry.attributes.position;
    const targets = Object.entries(JSON.parse(node.parent.userData.contacts ?? node.userData.contacts))
      .map(([name, coords]) => [name, new THREE.Vector3(...coords)]);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i);
      if (point.y < .105) ground.push([node, i]);
      for (const [name, target] of targets) {
        const d = point.distanceToSquared(target);
        if (!contacts[name] || contacts[name].d > d) contacts[name] = { node, i, d };
      }
    }
  });

  for (const landmark of Object.values(contacts)) {
    const indices = landmark.node.geometry.index;
    for (let k = 0; k < indices.count; k += 3) {
      const face = [indices.getX(k), indices.getX(k+1), indices.getX(k+2)];
      if (face.includes(landmark.i)) {
        landmark.face = face;
        break;
      }
    }
  }
  actor.surface = name => {
    root.updateMatrixWorld(true);
    const { node, face } = contacts[name];
    const triangle = new THREE.Triangle(...face.map(i =>
      node.localToWorld(node.getVertexPosition(i, new THREE.Vector3()))));
    return {
      point: triangle.getMidpoint(new THREE.Vector3()),
      normal: triangle.getNormal(new THREE.Vector3())
    };
  };
  const euler = new THREE.Euler();
  const delta = new THREE.Quaternion();
  function turn(name, angles, order = 'YXZ') {
    const frame = frames[name];
    delta.setFromEuler(euler.set(...angles, order));
    if (name === 'armL' || name === 'armR') {
      delta.multiply(new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1), name === 'armL' ? -.045 : .045));
    }
    actor[name].quaternion.copy(frame.inverse).multiply(delta).multiply(frame.tail);
  }
  actor.retarget = pose => {
    for (const [name, angles] of Object.entries(pose)) {
      if (frames[name]) turn(name, angles, name === 'body' ? 'XYZ' : 'YXZ');
    }
    actor.hips.position.copy(frames.hips.position);
    actor.hips.position.y += pose.hipsY;
    actor.body.position.fromArray(pose.bodyPos);
  };
  actor.contact = name => {
    root.updateMatrixWorld(true);
    const { node, i } = contacts[name];
    return node.localToWorld(node.getVertexPosition(i, new THREE.Vector3()));
  };
  actor.floorY = () => {
    let y = Infinity;
    for (const [node, i] of ground) {
      y = Math.min(y, node.localToWorld(node.getVertexPosition(i, point)).y);
    }
    return y;
  };
  return actor;
}
