// Adaptateur de rendu Three.js ; la logique corporelle se trouve dans /motion/poses.js.
// Point d'entrée conservé pour compatibilité des outils et tests précédents.
export * from '../../motion/poses.js';

// Application commune des poses (replay et laboratoire).
function lerpPoseAngle(a, b, t) {
  const tau = 2 * Math.PI;
  return a + (((b - a + Math.PI) % tau + tau) % tau - Math.PI) * t;
}
export function applyPose(j, p, wall, grounded = false) {
  const keys = ['spine', 'neck', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
  const alpha = 1 - Math.exp(-Math.max(0, wall) / 0.055);
  if (!j.renderPose) {
    j.renderPose = Object.fromEntries(keys.map((key) => [key, [...p[key]]]));
    j.renderPose.hips = [...p.hips]; j.renderPose.body = [...p.body]; j.renderPose.bodyPos = [...p.bodyPos];
    j.renderPose.hipsY = p.hipsY;
  } else {
    const r = j.renderPose;
    for (const key of [...keys, 'hips', 'body']) for (let axis = 0; axis < 3; axis++) {
      r[key][axis] = lerpPoseAngle(r[key][axis], p[key][axis], alpha);
    }
    for (let axis = 0; axis < 3; axis++) r.bodyPos[axis] += (p.bodyPos[axis] - r.bodyPos[axis]) * alpha;
    r.hipsY += (p.hipsY - r.hipsY) * alpha;
  }
  const r = j.renderPose;
  for (const key of keys) j[key].rotation.set(r[key][0], r[key][1], r[key][2], 'YXZ');
  j.hips.position.y = 0.98 + r.hipsY;
  j.hips.rotation.set(r.hips[0], r.hips[1], r.hips[2], 'YXZ');
  j.body.rotation.set(r.body[0], r.body[1], r.body[2]);
  j.body.position.set(r.bodyPos[0], r.bodyPos[1], r.bodyPos[2]);
  if (grounded) alignBootsToGround(j);
}

/** Hauteur réelle des sommets des chaussures, après application de la pose. */
export function lowestBootY(j) {
  j.root.updateMatrixWorld(true);
  let min=Infinity;
  for(const foot of [j.footL,j.footR]) for(const mesh of foot.children){
    const p=mesh.geometry?.attributes.position;
    if(!p)continue;
    const e=mesh.matrixWorld.elements;
    for(let i=0;i<p.count;i++) min=Math.min(min,e[1]*p.getX(i)+e[5]*p.getY(i)+e[9]*p.getZ(i)+e[13]);
  }
  return min;
}
/** Ajustement vertical du bassin visuel, sans déplacer le joueur ni son ombre.
 * Seulement pour les gestes explicitement au sol ; ne pas appliquer aux sauts.
 */
export function alignBootsToGround(j) {
  const y=lowestBootY(j);
  if(Number.isFinite(y)) {
    j.body.position.y+=.002-y;
    j.root.updateMatrixWorld(true);
  }
}
