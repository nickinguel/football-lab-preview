import * as THREE from '../vendor/three.module.min.js';
import { LOOKS, buildPlayer } from './character.js?v=15';
import * as A from './anim.js?v=16';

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
scene.fog = new THREE.Fog(0x101925, 28, 65);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
camera.position.set(0, 10, 15);
camera.lookAt(0, 0.7, 0);
scene.add(new THREE.HemisphereLight(0xe7f1ff, 0x28452d, 1.8));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(-5, 12, 8);
scene.add(sun);

const grass = new THREE.Mesh(new THREE.PlaneGeometry(20, 12), new THREE.MeshStandardMaterial({ color: 0x287638, roughness: 1 }));
grass.rotation.x = -Math.PI / 2;
scene.add(grass);
const lineMat = new THREE.LineBasicMaterial({ color: 0xe8f2e8, transparent: true, opacity: 0.7 });
function line(points) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(x, 0.012, z)));
  scene.add(new THREE.Line(geometry, lineMat));
}
line([[-9, -5], [9, -5], [9, 5], [-9, 5], [-9, -5]]);
line([[0, -5], [0, 5]]);
const circle = [];
for (let i = 0; i <= 64; i++) { const a = i / 64 * TAU; circle.push([Math.cos(a) * 1.2, Math.sin(a) * 1.2]); }
line(circle);

const KITS = [
  { shirt: 0x4fb3e8, shorts: 0x10223a, socks: 0x4fb3e8, ink: '#10223a' },
  { shirt: 0xe8452c, shorts: 0x141414, socks: 0xe8452c, ink: '#ffffff' },
];
const playerA = buildPlayer(LOOKS[1], 1, KITS[0], 7, 1.82);
const playerB = buildPlayer(LOOKS[2], 2, KITS[1], 10, 1.84);
scene.add(playerA.root, playerB.root);
const players = [playerA, playerB];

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
function ballAt(t) {
  // Aucune translation avant le contact ; vitesse de vol non interpolée
  // avec les phases de possession. Hauteur absolue du centre du ballon.
  const ground = (x, z = 0) => ({ x, y: RADIUS, z });
  const travel = (start, end, x0, x1, height = 0, arc = 0) => {
    const u = clamp((t - start) / (end - start), 0, 1);
    return { x: lerp(x0, x1, u), y: RADIUS + height * u + arc * 4 * u * (1 - u), z: 0 };
  };
  if (t < G.first[1]) return ground(2.62);
  if (t < G.receiveA[1]) return travel(G.first[1], G.receiveA[1], 2.62, -2.67);
  if (t < G.short[1]) return ground(aX(t) + 0.53);
  if (t < G.receiveB[1]) return travel(G.short[1], G.receiveB[1], -2.12, 2.62);
  if (t < G.long[1]) return ground(2.62);
  if (t < G.aerial[1]) return travel(G.long[1], G.aerial[1], 2.62, -2.30, 1.22, 1.05);
  const u = segment(t, G.aerial[1], 7.72);
  return { x: lerp(-2.30, -2.12, u), y: lerp(1.35, RADIUS, u), z: 0 };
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
function render(now) {
  requestAnimationFrame(render);
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (playing) {
    time += dt * speed;
    if (time >= DURATION) { time = DURATION; playing = false; }
  }
  const ballState = ballAt(time);
  ball.position.set(ballState.x, ballState.y, ballState.z);
  ballShadow.position.set(ballState.x, 0.02, ballState.z);
  ballShadow.material.opacity = 0.3 / (1 + ballState.y * 0.7);
  playerA.root.position.set(aX(time), 0, 0);
  playerB.root.position.set(3.2, 0, 0);
  playerA.root.rotation.y = headingA(time);
  playerB.root.rotation.y = headingB(time);
  const poseDt = poseReset ? 1 : Math.max(dt * speed, 1 / 120);
  A.applyPose(playerA, composePose(0, time), poseDt);
  A.applyPose(playerB, composePose(1, time), poseDt);
  poseReset = false;
  camera.lookAt(0, 0.7, 0);
  renderer.render(scene, camera);
  $('timeline').value = time;
  $('time').textContent = time.toFixed(2) + ' s';
  $('phase').textContent = phaseLabel(time);
  $('play').textContent = playing ? 'Pause' : 'Lecture';
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Sur tablette en portrait, conserver les deux joueurs dans le cadre.
  const portrait = h > w;
  camera.position.set(0, portrait ? 13 : 8.5, portrait ? 22 : 13);
  camera.lookAt(0, 0.7, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(render);

function seek(t) {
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

