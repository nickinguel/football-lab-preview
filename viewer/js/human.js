import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const profiles = ['standard','lean','power'];
const heights = {standard:1.83,lean:1.75,power:1.92};
const skins = [0xb97850,0x845031,0xe1ae86,0x51301d,0xb28b67,0xdda17b];
const hairs = [0x211810,0x38251b,0x191718,0x62432c,0x30241c,0x8a6540];
const templates = new Map();

// Stable, independent cosmetic variation. Profile never changes Core attributes.
export function humanAppearance(id) {
  const i = Math.abs(Math.trunc(id)) || 0;
  return {profile:profiles[i%profiles.length],skin:skins[(i*5)%skins.length],hair:hairs[(i*7+1)%hairs.length]};
}
function template(profile) {
  if (!profiles.includes(profile)) throw Error('Unknown human profile');
  if(!templates.has(profile)) templates.set(profile,new GLTFLoader()
    .loadAsync(new URL('../human/' + profile + '.glb', import.meta.url).href)
    .then(({scene})=>scene).catch(error=>{templates.delete(profile);throw error;}));
  return templates.get(profile);
}
// Clone the skeleton, not only the scene graph: each player owns its bones and materials.
export function cloneHuman(source, kit, appearance={}) {
  const root=source.clone(true), originals=[],copies=[];
  source.traverse(node=>originals.push(node));root.traverse(node=>copies.push(node));
  const map=new Map(originals.map((node,i)=>[node,copies[i]]));
  originals.forEach((node,i)=>{
    const copy=copies[i];
    if(node.isSkinnedMesh){
      copy.bind(new THREE.Skeleton(node.skeleton.bones.map(b=>map.get(b)),node.skeleton.boneInverses.map(m=>m.clone())),node.bindMatrix.clone());
    }
    if(node.material){
      const paint=mat=>{
        const m=mat.clone();
        const color={Jersey:kit.shirt,Shorts:kit.shorts,Skin:appearance.skin,Crop:appearance.hair}[m.name];
        if(color!==undefined)m.color.setHex(color);
        return m;
      };
      copy.material=Array.isArray(node.material)?node.material.map(paint):paint(node.material);
    }
  });
  return root;
}
export async function loadHuman(profile, kit, appearance={}) {
  const root=cloneHuman(await template(profile),kit,appearance);
  const j=bindHuman(root);
  j.profile=profile;
  j.appearance={...appearance,profile};
  j.height=heights[profile];
  return j;
}
export async function loadPlayerHuman(id,kit,number,height) {
  const appearance=humanAppearance(id);
  const j=await loadHuman(appearance.profile,kit,appearance);
  if(Number.isFinite(height)&&height>1.4&&height<2.2)j.root.scale.setScalar(height/j.height);
  // Number remains attached to the player but outside the skin: useful for test scenes.
  if(typeof document!=='undefined' && number!==undefined){
    const c=document.createElement('canvas');c.width=c.height=64;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#132033';ctx.beginPath();ctx.arc(32,32,29,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#fff';ctx.font='bold 36px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(number),32,34);
    const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;
    const label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:true,transparent:true}));
    label.position.set(0,j.height+.18,0);label.scale.set(.25,.25,1);j.root.add(label);
  }
  return j;
}
export function disposeHuman(j){
  j.root.traverse(node=>{
    if(node.isSkinnedMesh)node.skeleton.dispose();
    for(const m of Array.isArray(node.material)?node.material:[node.material]){
      if(!m)continue;
      if(m.map?.isCanvasTexture)m.map.dispose();
      m.dispose();
    }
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
  // Adjustment of the free limb only, after grounding and anchoring; do not
  // reapply hips/body/root or disturb the support leg.
  actor.retargetLimb = (foot, pose) => {
    for(const name of ['thigh'+foot,'shin'+foot,'foot'+foot,'toe'+foot])
      turn(name,pose[name]??[0,0,0]);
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
