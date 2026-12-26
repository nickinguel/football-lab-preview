import * as THREE from '../vendor/three.module.min.js';
import { LOOKS, buildPlayer, A } from './shared-runtime.js?v=2';

const canvas = document.getElementById('lab');
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const DURATION = 8.8;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  $('status').textContent = 'WebGL indisponible : le rendu 3D ne peut pas démarrer.';
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101925);
scene.fog = new THREE.Fog(0x101925, 100, 190);
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 260);
const cameraTarget = new THREE.Vector3(0, 0.8, 0);
let cameraDistance = 15;
camera.position.set(0, 8, 13);
camera.lookAt(0, 0.7, 0);
scene.add(new THREE.HemisphereLight(0xe7f1ff, 0x28452d, 1.8));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(-5, 12, 8);
scene.add(sun);

// Le terrain est à l'échelle réelle (105 m × 68 m); la caméra ne cadre qu'une zone.
const FIELD_LENGTH = 105;
const FIELD_WIDTH = 68;
const grass = new THREE.Mesh(
  new THREE.PlaneGeometry(FIELD_LENGTH, FIELD_WIDTH),
  new THREE.MeshStandardMaterial({ color: 0x2d7c3e, roughness: 1 })
);
grass.rotation.x = -Math.PI / 2;
scene.add(grass);
const stripeMaterial = new THREE.MeshStandardMaterial({ color: 0x328748, roughness: 1 });
for (let i = 0; i < 18; i += 2) {
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_LENGTH / 18, FIELD_WIDTH), stripeMaterial);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(-FIELD_LENGTH / 2 + (i + 0.5) * FIELD_LENGTH / 18, 0.003, 0);
  scene.add(stripe);
}
const lineMat = new THREE.LineBasicMaterial({ color: 0xe8f5e8, transparent: true, opacity: 0.88 });
function line(points) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x,z]) => new THREE.Vector3(x, 0.015, z)));
  scene.add(new THREE.Line(geometry, lineMat));
}
line([[-52.5,-34],[52.5,-34],[52.5,34],[-52.5,34],[-52.5,-34]]);
line([[0,-34],[0,34]]);
const circle = [];
for (let i = 0; i <= 96; i++) {
  const a = i / 96 * TAU;
  circle.push([Math.cos(a) * 9.15, Math.sin(a) * 9.15]);
}
line(circle);
for (const side of [-1,1]) {
  const x = side * 52.5, edge = x - side * 16.5, box = x - side * 5.5;
  line([[x,-20.16],[edge,-20.16],[edge,20.16],[x,20.16]]);
  line([[x,-9.16],[box,-9.16],[box,9.16],[x,9.16]]);
}
const KITS = [
  { shirt: 0x4fb3e8, shorts: 0x10223a, socks: 0x4fb3e8, ink: '#10223a' },
  { shirt: 0xe8452c, shorts: 0x141414, socks: 0xe8452c, ink: '#ffffff' },
];
const playerA = buildPlayer(LOOKS[1], 1, KITS[0], 7, 1.82);
const playerB = buildPlayer(LOOKS[2], 2, KITS[1], 10, 1.84);
scene.add(playerA.root, playerB.root);
const players = [playerA, playerB];
const counts = [1, 1];
const extras = [];
let cycle = 0;
function variant() {
  const choice = $('variation').value;
  return choice === 'auto' ? cycle % 3 : +choice;
}
function countLabel() {
  $('countA').textContent = counts[0];
  $('countB').textContent = counts[1];
  $('counts').textContent = counts[0] + counts[1] + ' joueurs sur le terrain';
}
function changeCount(team, delta) {
  counts[team] = clamp(counts[team] + delta, 1, 11);
  for (const extra of extras) extra.player.root.visible = extra.index < counts[extra.team];
  for (let t = 0; t < 2; t++) for (let index = 1; index < counts[t]; index++) {
    if (extras.some(e => e.team === t && e.index === index)) continue;
    const p = buildPlayer(LOOKS[(index + t) % LOOKS.length], t + 1,
      KITS[t], index + 1, 1.78 + (index % 5) * 0.025);
    scene.add(p.root);
    extras.push({ player: p, team: t, index });
  }
  countLabel();
  if (typeof resize === 'function') resize();
}
countLabel();

const ball = new THREE.Mesh(
  new THREE.SphereGeometry(0.13, 18, 14),
  new THREE.MeshStandardMaterial({ color: 0xf4f4ee, roughness: 0.55 })
);
scene.add(ball);
const ballShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.19, 18).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
);
scene.add(ballShadow);

function lerp(a, b, t) { return a + (b - a) * t; }
function lerpAngle(a, b, t) { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }
function segment(t, a, b) { return smooth(a, b, t); }
// Temps de contact explicites : une frappe, sa trajectoire et une réception
// partagent la même horloge. Les coordonnées sont en mètres (y = hauteur).
const G = {
  first: [0.12, 0.48, 0.9],
  receiveA: [0.95, 1.18, 1.6],
  short: [3.22, 3.61, 3.92],
  receiveB: [4.04, 4.27, 4.66],
  long: [5.82, 6.35, 6.78],
  aerial: [6.94, 7.15, 7.70],
};
const RADIUS = 0.13;
const aX = t => lerp(-3.2, -2.65, segment(t, 2.65, 3.15));
// Trajectoires en mètres : accélération/décélération douce et réceptions latérales.
function positionAt(index, t) {
  const v = variant();
  const dir = v === 1 ? 1 : v === 2 ? -1 : 0;
  if (index === 0) return {
    x: aX(t),
    z: dir * (1.45 * segment(t, 0.35, 1.18) - 1.15 * segment(t, 1.72, 3.25))
  };
  return {
    x: 3.2 - (v === 2 ? 0.4 * segment(t, 3.75, 4.27) : 0),
    z: dir * (-1.4 * segment(t, 3.67, 4.27) + 1.1 * segment(t, 4.75, 5.85))
  };
}
function ballAt(t) {
  const A0 = positionAt(0,t), B0 = positionAt(1,t);
  const footA = u => { const p = positionAt(0,u); return { x:p.x+0.53, z:p.z }; };
  const footB = u => { const p = positionAt(1,u); return { x:p.x-0.58, z:p.z }; };
  const ground = p => ({ x:p.x, z:p.z, y:RADIUS });
  const travel = (start,end,p0,p1,height=0,arc=0) => {
    const u = clamp((t-start)/(end-start),0,1);
    return { x:lerp(p0.x,p1.x,u), z:lerp(p0.z,p1.z,u),
      y:RADIUS+height*u+arc*4*u*(1-u) };
  };
  if (t < G.first[1]) return ground(footB(t));
  if (t < G.receiveA[1]) return travel(G.first[1],G.receiveA[1],
    footB(G.first[1]), footA(G.receiveA[1]));
  if (t < G.short[1]) return ground(footA(t));
  if (t < G.receiveB[1]) return travel(G.short[1],G.receiveB[1],
    footA(G.short[1]), footB(G.receiveB[1]));
  if (t < G.long[1]) return ground(footB(t));
  if (t < G.aerial[1]) return travel(G.long[1],G.aerial[1],
    footB(G.long[1]), footA(G.aerial[1]),1.22,1.05);
  const u = segment(t,G.aerial[1],7.72);
  const p = footA(t);
  return { x:p.x, z:p.z, y:lerp(1.35,RADIUS,u) };
}
function headingA(t) {
  const turnIn = segment(t, 1.65, 2.20);
  const turnOut = segment(t, 2.20, 2.65);
  return lerpAngle(lerpAngle(Math.PI / 2, Math.PI, turnIn), Math.PI / 2, turnOut);
}
function headingB(t) {
  const turn = segment(t, 4.68, 5.2);
  const returnTurn = segment(t, 5.2, 5.72);
  return lerpAngle(lerpAngle(-Math.PI / 2, -Math.PI, turn), -Math.PI / 2, returnTurn);
}
const ready = () => A.ready(A.zero(), 0.25);
function gesture(pose, t, timing, make) {
  const [start, contact, end] = timing;
  if (t <= start || t >= end) return pose;
  const u = (t - start) / (end - start);
  const c = (contact - start) / (end - start);
  const weight = segment(t, start, start + 0.10) * (1 - segment(t, end - 0.14, end));
  return A.blend(pose, make(ready(), u, c), weight);
}
function composePose(index, t) {
  let pose = ready();
  // Marche / trot / pas latéraux avant et après les réceptions :
  // les jambes ne restent pas figées pendant que le corps se déplace.
  if (variant() !== 0) {
    const move = index === 0
      ? (t > 0.35 && t < 1.18) || (t > 1.72 && t < 3.25)
      : (t > 3.67 && t < 4.27) || (t > 4.75 && t < 5.85);
    if (move) {
      const side = (index === 0 ? 1 : -1) * (variant() === 1 ? 1 : -1);
      pose = A.blend(pose, A.locomotion(t * 8 + index * 2, 1.15, 0.5, side * 0.7, 0, 0.05, false), 0.70);
    }
  }
  if (index === 0) {
    const receive = G.receiveA;
    pose = gesture(pose, t, receive, (p,u,c) => A.control(p,u,c,'R',0.13,0.18));
    const pivot = clamp((t - 1.65) / 1.0, 0, 1);
    if (pivot > 0 && pivot < 1) {
      const u = (pivot * 2) % 1;
      pose = A.blend(pose, A.cut(ready(), pivot < 0.5 ? Math.PI / 2 : -Math.PI / 2, 3, u, 2, 1.8), Math.sin(Math.PI * u));
    }
    // Dérivée du déplacement smoothstep : vitesse nulle au départ et à l'arrivée.
    const u = clamp((t - 2.65) / 0.5, 0, 1);
    const velocity = 0.55 / 0.5 * 6 * u * (1 - u);
    if (velocity > 0) pose = A.blend(pose, A.locomotion((aX(t) + 3.2) * 10, velocity, 1, 0, 0, 0, true), clamp(velocity / 1.2, 0, 1));
    pose = gesture(pose, t, G.short, (p,u,c) => A.kick(p,u,c,'R',0.55,true,false,0.1,0));
    pose = gesture(pose, t, G.aerial, (p,u,c) => A.control(p,u,c,'L',1.35,0));
  } else {
    pose = gesture(pose, t, G.first, (p,u,c) => A.kick(p,u,c,'L',0.58,true,false));
    pose = gesture(pose, t, G.receiveB, (p,u,c) => A.control(p,u,c,'L',0.13,0));
    const pivot = clamp((t - 4.68) / 1.04, 0, 1);
    if (pivot > 0 && pivot < 1) {
      const u = (pivot * 2) % 1;
      pose = A.blend(pose, A.cut(ready(), pivot < 0.5 ? -Math.PI / 2 : Math.PI / 2, 3, u, 1, 1.5), Math.sin(Math.PI * u));
    }
    pose = gesture(pose, t, G.long, (p,u,c) => A.kick(p,u,c,'R',0.92,false,false,0.1,0));
  }
  return pose;
}

let time = 0;
let playing = true;
let speed = 1;
let last = performance.now();
let poseReset = false;
document.addEventListener('visibilitychange', () => {
  last = performance.now();
  if (document.hidden) playing = false;
});
function phaseLabel(t) {
  if (t < G.receiveA[1]) return 'Le joueur B adresse une passe au sol au joueur A';
  if (t < 1.65) return 'Le joueur A amortit et oriente son contrôle';
  if (t < G.short[0]) return 'Le joueur A pivote et change de direction';
  if (t < G.receiveB[1]) return 'Le joueur A effectue une passe courte';
  if (t < 4.68) return 'Le joueur B reçoit le ballon';
  if (t < 5.82) return 'Le joueur B pivote pour se réorienter';
  if (t < G.aerial[1]) return 'Le joueur B effectue une passe longue aérienne';
  return 'Le joueur A amortit le ballon aérien';
}
// Continuous experimental drill: no replay clock or fixed pair.
// Sporting decisions here are a temporary drill fixture, not Football-Core.
let live = null;
const random = (a,b) => a+Math.random()*(b-a);
function activePlayers() {
  return [...players,...extras.filter(e=>e.player.root.visible).map(e=>e.player)];
}
function resetLive() {
  const list=activePlayers();
  live={clock:0, actors:list.map((p,i)=>({p,x:(i%2?1:-1)*(3+Math.floor(i/2)*1.4),z:i<2?0:(i%4<2?1:-1)*(2+Math.floor(i/4)*2),yaw:0,phase:0,v:0,tx:0,tz:0})),owner:0,flight:null,wait:0.8,gesture:null,passes:0};
  for(const a of live.actors){a.tx=a.x;a.tz=a.z;}
}
function liveStep(dt) {
  if(!live || live.actors.length!==activePlayers().length) resetLive();
  const l=live; l.clock+=dt;
  const actors=l.actors;
  const owner=actors[l.owner];
  if(!l.flight && !l.gesture && l.wait<=0){
    const choices=actors.map((a,i)=>i).filter(i=>i!==l.owner);
    const target=choices[Math.floor(Math.random()*choices.length)];
    const b=actors[target];
    b.tx=clamp(b.x+random(-2,2),-12,12);b.tz=clamp(b.z+random(-2.5,2.5),-8,8);
    l.gesture={kind:'kick',start:l.clock,actor:l.owner,target,foot:Math.random()<.5?'L':'R',air:Math.random()<.3};
  }
  const g=l.gesture;
  for(let i=0;i<actors.length;i++){
    const a=actors[i];
    if(i!==l.owner && (!g||g.target!==i) && (!l.flight||l.flight.target!==i) && Math.hypot(a.tx-a.x,a.tz-a.z)<.2 && Math.random()<dt*.6){
      a.tx=clamp(a.x+random(-2,2),-12,12);a.tz=clamp(a.z+random(-2,2),-8,8);
    }
    const dx=a.tx-a.x,dz=a.tz-a.z,d=Math.hypot(dx,dz);
    const targetSpeed=i===l.owner?0:Math.min(2.1,d*2);
    a.v=lerp(a.v,targetSpeed,1-Math.exp(-dt*6));
    if(d>.03){const step=Math.min(d,a.v*dt);a.x+=dx/d*step;a.z+=dz/d*step;}
    const look=g&&g.actor===i&&g.kind==='kick'?actors[g.target]:l.flight?{x:l.flight.ex,z:l.flight.ez}:owner;
    const angle=d>.25&&i!==l.owner?Math.atan2(dx,dz):Math.atan2(look.x-a.x,look.z-a.z);
    if(Math.hypot(look.x-a.x,look.z-a.z)>.05||d>.25)a.yaw=lerpAngle(a.yaw,angle,1-Math.exp(-dt*5));
    a.phase+=dt*a.v*5;
    let pose=A.blend(ready(),A.locomotion(a.phase,a.v,1,0,0,0,false),clamp(a.v/1.2,0,1));
    if(g&&g.actor===i){
      const u=clamp((l.clock-g.start)/.65,0,1);
      const p=g.kind==='kick'?A.kick(ready(),u,.48,g.foot,.65,!g.air,false):A.control(ready(),u,.25,g.foot,g.air?1.15:.13,0);
      pose=A.blend(pose,p,Math.sin(Math.PI*u));
    }
    a.p.root.position.set(a.x,0,a.z);a.p.root.rotation.y=a.yaw;
    A.applyPose(a.p,pose,Math.max(dt,1/120));
  }
  if(g&&g.kind==='kick'&&!l.flight&&l.clock-g.start>=.31){
    const a=actors[g.actor],b=actors[g.target];
    l.flight={start:l.clock,duration:clamp(Math.hypot(b.tx-a.x,b.tz-a.z)/7,.45,2),sx:a.x+Math.sin(a.yaw)*.5,sz:a.z+Math.cos(a.yaw)*.5,ex:b.tx,ez:b.tz,target:g.target,air:g.air};
  }
  if(g&&l.clock-g.start>=.65)l.gesture=null;
  if(l.flight){
    const f=l.flight,u=clamp((l.clock-f.start)/f.duration,0,1),b=actors[f.target];
    ball.position.set(lerp(f.sx,b.x,u),RADIUS+(f.air?1.5*4*u*(1-u):0),lerp(f.sz,b.z,u));
    if(u>=1){l.owner=f.target;l.flight=null;l.passes++;l.wait=random(.45,1.5);l.gesture={kind:'receive',start:l.clock,actor:l.owner,foot:Math.random()<.5?'L':'R',air:f.air};}
  }else{
    const a=actors[l.owner];ball.position.set(a.x+Math.sin(a.yaw)*.5,RADIUS,a.z+Math.cos(a.yaw)*.5);
    l.wait-=dt;
  }
  ballShadow.position.set(ball.position.x,.02,ball.position.z);
  const focus=new THREE.Vector3(ball.position.x,.82,ball.position.z);
  cameraTarget.lerp(focus,1-Math.exp(-dt*2));
  camera.position.set(cameraTarget.x,cameraTarget.y+cameraDistance*.5,cameraTarget.z+cameraDistance*.866);camera.lookAt(cameraTarget);
  $('phase').textContent='Échanges libres · '+l.passes+' passes · '+actors.length+' participants';
  $('time').textContent=l.clock.toFixed(1)+' s';
}
function render(now) {
  requestAnimationFrame(render);
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if ($('variation').value === 'auto') {
    if(playing || !live) liveStep(playing?dt*speed:0);
    renderer.render(scene,camera);
    $('play').textContent=playing?'Pause':'Lecture';
    return;
  }
  if (playing) {
    time += dt * speed;
    if (time >= DURATION) {
      if ($('loop').checked) {
        time %= DURATION;
        cycle++;
        poseReset = true;
        for (const player of players) player.renderPose = null;
      } else { time = DURATION; playing = false; }
    }
  }
  const ballState = ballAt(time);
  ball.position.set(ballState.x, ballState.y, ballState.z);
  ballShadow.position.set(ballState.x, 0.02, ballState.z);
  ballShadow.material.opacity = 0.3 / (1 + ballState.y * 0.7);
  const pA = positionAt(0,time), pB = positionAt(1,time);
  playerA.root.position.set(pA.x,0,pA.z);
  playerB.root.position.set(pB.x,0,pB.z);
  playerA.root.rotation.y = headingA(time) + (pB.z-pA.z)*0.035;
  playerB.root.rotation.y = headingB(time) - (pB.z-pA.z)*0.035;
  for (const e of extras) {
    if (!e.player.root.visible) continue;
    const n = e.index, side = e.team === 0 ? -1 : 1;
    const base = e.team === 0 ? pA : pB;
    const osc = Math.sin(time*1.15 + n*0.9 + e.team) * 0.52;
    const x = clamp(base.x + side*(2 + Math.ceil(n/2)*2.0) + osc,
      -FIELD_LENGTH/2+2, FIELD_LENGTH/2-2);
    const z = clamp(base.z + (n%2 ? 1 : -1)*(2.1+Math.floor(n/2)*1.4)
      + Math.sin(time*0.85+n)*0.5,-FIELD_WIDTH/2+2,FIELD_WIDTH/2-2);
    e.player.root.position.set(x,0,z);
    e.player.root.rotation.y = (e.team===0?Math.PI/2:-Math.PI/2)
      + Math.sin(time*0.5+n)*0.13;
    const velocity = 0.55+Math.abs(Math.cos(time*1.15+n*0.9))*0.65;
    A.applyPose(e.player,A.locomotion(time*5+n,velocity,1,0,0,0,false),poseReset?1:Math.max(dt*speed,1/120));
  }
  const poseDt = poseReset ? 1 : Math.max(dt * speed, 1 / 120);
  A.applyPose(playerA, composePose(0, time), poseDt);
  A.applyPose(playerB, composePose(1, time), poseDt);
  const focusX = (pA.x+pB.x)*0.5 + (ballState.x-(pA.x+pB.x)*0.5)*0.13;
  const focusZ = (pA.z+pB.z)*0.5 + (ballState.z-(pA.z+pB.z)*0.5)*0.22;
  const desired = new THREE.Vector3(focusX, 0.82, focusZ);
  const lerpFactor = poseReset ? 1 : 1-Math.exp(-dt*4);
  cameraTarget.lerp(desired,lerpFactor);
  camera.position.set(cameraTarget.x, cameraTarget.y+cameraDistance*0.50,
    cameraTarget.z+cameraDistance*0.866);
  camera.lookAt(cameraTarget);
  renderer.render(scene, camera);
  poseReset = false;
  $('timeline').value = time;
  $('time').textContent = time.toFixed(2) + ' s';
  $('phase').textContent = phaseLabel(time);
  $('play').textContent = playing ? 'Pause' : 'Lecture';
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  const close = $('camera-mode').value === 'close';
  const halfSpan = (close ? 5.1 : 8.5) + Math.max(0,Math.max(...counts)-2)*0.9;
  const radians = camera.fov*Math.PI/180;
  cameraDistance = Math.max(close ? 11.8 : 18.5,
    halfSpan / (Math.tan(radians/2)*camera.aspect));
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(render);

function seek(t) {
  live=null;
  time = clamp(t, 0, DURATION);
  poseReset = true;
  for (const player of players) player.renderPose = null;
}
$('play').onclick = () => { if (time >= DURATION) seek(0); playing = !playing; };
$('reset').onclick = () => { seek(0); playing = true; };
$('slow').onclick = () => { speed = 0.5; setSpeedButton('slow'); };
$('normal').onclick = () => { speed = 1; setSpeedButton('normal'); };
$('fast').onclick = () => { speed = 2; setSpeedButton('fast'); };
function setSpeedButton(id) {
  for (const name of ['slow', 'normal', 'fast']) $(name).classList.toggle('active', name === id);
}
$('timeline').oninput = (event) => { seek(+event.target.value); playing = false; };
document.querySelectorAll('#scenarios button').forEach((button) => {
  button.onclick = () => { seek(+button.dataset.at); playing = false; };
});


$('removeA').onclick = () => changeCount(0,-1);
$('addA').onclick = () => changeCount(0,1);
$('removeB').onclick = () => changeCount(1,-1);
$('addB').onclick = () => changeCount(1,1);
$('camera-mode').onchange = resize;
$('variation').onchange = () => { cycle=0; seek(time); };
$('loop').onchange = () => { if (time >= DURATION && $('loop').checked) { seek(0); playing=true; } };
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
  } catch { /* Certains navigateurs iPad bloquent l'API plein écran : le canvas couvre déjà la fenêtre. */ }
};

window.__footballLabDiagnostics = () => ({
  field: { length: FIELD_LENGTH, width: FIELD_WIDTH },
  teams: [...counts],
  variation: variant(),
  live: live ? {passes:live.passes,owner:live.owner,participants:live.actors.length}:null,
  ball: live ? {x:ball.position.x,y:ball.position.y,z:ball.position.z}:ballAt(time),
  players: [positionAt(0,time), positionAt(1,time)],
  cameraDistance,
  time
});
