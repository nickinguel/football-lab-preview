// Adaptateur de rendu Three.js ; la logique corporelle se trouve dans /motion/poses.js.
// Point d'entrée conservé pour compatibilité des outils et tests précédents.
export * from '../../motion/poses.js';

// Application commune des poses (replay et laboratoire).
function lerpPoseAngle(a, b, t) {
  const tau = 2 * Math.PI;
  return a + (((b - a + Math.PI) % tau + tau) % tau - Math.PI) * t;
}
export function applyPose(j, p, wall, grounded = false) {
  const keys = ['spine', 'neck', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'thorax', 'shoulderL', 'shoulderR', 'toeL', 'toeR'];
  const alpha = 1 - Math.exp(-Math.max(0, wall) / 0.055);
  if (!j.renderPose) {
    j.renderPose = Object.fromEntries(keys.map((key) => [key, [...(p[key] ?? [0,0,0])]]));
    j.renderPose.hips = [...p.hips]; j.renderPose.body = [...p.body]; j.renderPose.bodyPos = [...p.bodyPos];
    j.renderPose.hipsY = p.hipsY;
  } else {
    const r = j.renderPose;
    for (const key of [...keys, 'hips', 'body']) for (let axis = 0; axis < 3; axis++) {
      r[key] ??= [0,0,0];
      r[key][axis] = lerpPoseAngle(r[key][axis], p[key]?.[axis] ?? 0, alpha);
    }
    for (let axis = 0; axis < 3; axis++) r.bodyPos[axis] += (p.bodyPos[axis] - r.bodyPos[axis]) * alpha;
    r.hipsY += (p.hipsY - r.hipsY) * alpha;
  }
  const r = j.renderPose;
  if (j.retarget) {
    j.retarget(r);
    if (grounded) alignBootsToGround(j);
    return;
  }
  for (const key of keys) j[key]?.rotation.set(r[key][0], r[key][1], r[key][2], 'YXZ');
  j.hips.position.y = 0.98 + r.hipsY;
  j.hips.rotation.set(r.hips[0], r.hips[1], r.hips[2], 'YXZ');
  j.body.rotation.set(r.body[0], r.body[1], r.body[2]);
  j.body.position.set(r.bodyPos[0], r.bodyPos[1], r.bodyPos[2]);
  if (grounded) alignBootsToGround(j);
}

/** Hauteur réelle des sommets des chaussures, après application de la pose. */
export function lowestBootY(j) {
  j.root.updateMatrixWorld(true);
  if (j.floorY) return j.floorY();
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

/** Ancrage visuel temporaire du pied d'appui pendant un pivot au sol. */
export function anchorSupport(j, foot, weight=1, maxCorrection=Infinity) {
  if(!foot){j.supportAnchor=null;return;}
  j.root.updateMatrixWorld(true);
  const joint=j['foot'+foot];
  const e=joint.matrixWorld.elements;
  const contact=j.contact?.('support'+foot);
  const x=contact?.x ?? e[12],z=contact?.z ?? e[14];
  if(j.supportAnchor?.foot!==foot)j.supportAnchor={foot,x,z};
  const a=j.supportAnchor,dx=a.x-x,dz=a.z-z;
  const scale=j.root.scale.x||1,yaw=j.root.rotation.y;
  const radius=contact ? 2*Math.hypot(x-j.root.position.x,z-j.root.position.z) : 0;
  const gain=Math.min(1,Math.min(maxCorrection,Math.max(.22,radius))/(Math.hypot(dx,dz)||1))*Math.max(0,Math.min(1,weight))/scale;
  j.body.position.x+=(dx*Math.cos(yaw)-dz*Math.sin(yaw))*gain;
  j.body.position.z+=(dx*Math.sin(yaw)+dz*Math.cos(yaw))*gain;
  alignBootsToGround(j);
}

// Adaptation visuelle du contact sur le vrai maillage skinné. Le centre cible est
// fourni par le Core ; le solveur ne déplace ni la racine, ni le ballon, ni l'appui.
// On ne force pas un contact hors de portée : correction angulaire bornée et
// acceptée seulement si l'erreur diminue, sans nouvelle pénétration du sol.
export function fitCarryContact(j, foot, surface, target, weight=1, radius=.11) {
  if(!j.retargetLimb||!j.renderPose||!['L','R'].includes(foot)||
    !['Inside','Outside','Instep','Sole'].includes(surface)||!(weight>0)||
    ![target.x,target.y,target.z,radius].every(Number.isFinite))return null;
  const marker=surface.toLowerCase()+foot;
  const base=j.renderPose;
  const names=['thigh'+foot,'shin'+foot,'foot'+foot,'toe'+foot];
  const original=Object.fromEntries(names.map(n=>[n,[...(base[n]??[0,0,0])]]));
  const initialFloor=j.floorY();
  const limits=[.55,.42,.65,.28,.30];
  const clip=(v,a,b)=>Math.max(a,Math.min(b,v));
  function limb(d){
    const v=Object.fromEntries(names.map(n=>[n,[...original[n]]]));
    v[names[0]][0]+=d[0];v[names[0]][2]+=d[1];
    v[names[1]][0]=clip(v[names[1]][0]+d[2],Math.min(0,original[names[1]][0]),Math.max(1.85,original[names[1]][0]));
    v[names[2]][0]+=d[3]-d[0]-(v[names[1]][0]-original[names[1]][0]);
    v[names[2]][1]+=d[4];v[names[2]][2]-=.55*d[1];
    return v;
  }
  function evaluate(d){
    j.retargetLimb(foot,limb(d));
    const {point,normal}=j.surface(marker);
    const error=point.addScaledVector(normal,radius).distanceTo(target);
    const floor=Math.min(...['sole','heel','tip'].map(n=>j.contact(n+foot).y));
    const below=Math.max(0,-.006-floor);
    const penalty=d.reduce((sum,v)=>sum+v*v,0)*.00035;
    return {error,cost:error*error+below*below*18+penalty};
  }
  const origin=[0,0,0,0,0], initial=evaluate(origin);
  let best=origin, score=initial.cost;
  // Fixed, small number of bounded searches, seeded by the shared Motion pose.
  // Both sole position and skin normal are measured after skinning on this individual.
  for(const step of [.22,.12,.065,.035,.018]){
    for(let k=0;k<best.length;k++){
      let next=best;
      for(const sign of [-1,1]){
        const trial=[...best];trial[k]=clip(trial[k]+sign*step,-limits[k],limits[k]);
        const cost=evaluate(trial).cost;
        if(cost<score){score=cost;next=trial;}
      }
      best=next;
    }
  }
  const blended=best.map(x=>x*clip(weight,0,1));
  const result=evaluate(blended);
  if(!Number.isFinite(result.error)||result.error>initial.error||j.floorY()<Math.min(-.012,initialFloor-.008)){
    j.retargetLimb(foot,original);
    return {before:initial.error,after:initial.error,applied:false};
  }
  return {before:initial.error,after:result.error,applied:result.error<initial.error-1e-5};
}
