// Visionneuse : rejoue un match calculé par le moteur football-core (sans rien y changer), en 3D, en accéléré.
import * as THREE from '../vendor/three.module.min.js';
import { interpolateClamped, interpolateAngle } from './interpolation.js?v=1';
import { LOOKS, buildPlayer, A } from './shared-runtime.js?v=2';
import {rotateBall} from './ball-visual.js';
import { CATALOGUE, REFERENCE_DEPLACEMENTS } from './catalogue.js?v=14';
import { parseReplay, GESTE, buildGestures, measure, distances, playerLabels, possession, sideOf } from './replay.js?v=14';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ Chargement du rejeu
async function fetchWithProgress(url, label) {
  $('loadmsg').textContent = `${label} : demande envoyée…`;
  const res = await Promise.race([fetch(url), new Promise((_, no) => setTimeout(() => no(new Error(`pas de réponse pour ${url}`)), 20000))]);
  if (!res.ok) throw new Error(`${url} : ${res.status}`);
  const total = +res.headers.get('Content-Length') || 0;
  const reader = res.body.getReader();
  const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    $('loadmsg').textContent = `${label} : ${(got / 1048576).toFixed(1)} Mo${total ? ' sur ' + (total / 1048576).toFixed(1) : ''}`;
  }
  return new Blob(chunks);
}

async function loadMatch(entry) {
  const meta = JSON.parse(await (await fetchWithProgress(entry.json, 'Événements')).text());
  const blob = await fetchWithProgress(entry.bin, 'Positions');
  $('loadmsg').textContent = 'Décompression…';
  await new Promise((r) => setTimeout(r, 30)); // laisse le message s'afficher
  let bytes = new Uint8Array(await blob.arrayBuffer());
  // Fichier compressé (gzip) : décompressé ici, en JavaScript, pour marcher sur tous les téléphones.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    let gunzipSync = null;
    try { ({ gunzipSync } = await import('../vendor/fflate.js')); } catch { /* bibliothèque non chargée : méthode du navigateur */ }
    if (gunzipSync) bytes = gunzipSync(bytes);
    else bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return parseReplay(meta, buf);
}

// ------------------------------------------------------------------ Scène : terrain, buts, tribunes
function pitchTexture(P) {
  const S = 20, W = Math.round((P.length + 8) * S), H = Math.round((P.width + 8) * S);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = (x) => (x + P.length / 2 + 4) * S, Y = (y) => (P.width / 2 + 4 - y) * S;
  g.fillStyle = '#2f7d32'; g.fillRect(0, 0, W, H);
  const bands = 18; // bandes de tonte
  for (let i = 0; i < bands; i++) if (i % 2) { g.fillStyle = '#358a38'; g.fillRect(X(-P.length / 2 + i * P.length / bands), Y(P.width / 2), P.length / bands * S, P.width * S); }
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 0.12 * S; g.fillStyle = 'rgba(255,255,255,0.92)';
  const L = P.length / 2, Wd = P.width / 2;
  g.strokeRect(X(-L), Y(Wd), P.length * S, P.width * S);
  g.beginPath(); g.moveTo(X(0), Y(Wd)); g.lineTo(X(0), Y(-Wd)); g.stroke();
  g.beginPath(); g.arc(X(0), Y(0), P.circle * S, 0, TAU); g.stroke();
  const spot = (x, y) => { g.beginPath(); g.arc(X(x), Y(y), 0.22 * S, 0, TAU); g.fill(); };
  spot(0, 0);
  for (const sgn of [-1, 1]) {
    const gx = sgn * L, pa = P.penaltyArea, ga = P.goalArea, half = P.goalWidth / 2;
    const box = (d, w) => { g.strokeRect(Math.min(X(gx), X(gx - sgn * d)), Y(w), d * S, 2 * w * S); };
    box(pa, half + 16.5); box(ga, half + 5.5);
    spot(gx - sgn * P.penaltySpot, 0);
    // Arc de la surface : partie du cercle de 9,15 m hors de la surface.
    const cx = X(gx - sgn * P.penaltySpot), r = P.circle * S, dx = (pa - P.penaltySpot) * S, a = Math.acos(dx / r);
    g.beginPath(); if (sgn > 0) g.arc(cx, Y(0), r, Math.PI - a, Math.PI + a); else g.arc(cx, Y(0), r, -a, a); g.stroke();
    for (const sy of [-1, 1]) { g.beginPath(); g.arc(X(gx), Y(sy * Wd), 1 * S, 0, TAU); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { tex: t, w: P.length + 8, h: P.width + 8 };
}

function buildStadium(scene, P) {
  const { tex, w, h } = pitchTexture(P);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(w + 30, h + 30), new THREE.MeshLambertMaterial({ color: 0x24622a }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.02; scene.add(apron);
  // Buts : poteaux, transversale, filets.
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const netMat = new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.35 });
  for (const sgn of [-1, 1]) {
    const gx = sgn * P.length / 2, half = P.goalWidth / 2, gh = P.goalHeight, depth = 2.0;
    const post = new THREE.CylinderGeometry(0.06, 0.06, gh, 10);
    for (const s of [-1, 1]) { const m = new THREE.Mesh(post, white); m.position.set(gx, gh / 2, -s * half); scene.add(m); }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, P.goalWidth + 0.12, 10), white);
    bar.rotation.x = Math.PI / 2; bar.position.set(gx, gh, 0); scene.add(bar);
    const pts = [];
    const bx = gx + sgn * depth;
    for (let z = -half; z <= half + 1e-6; z += 0.5) { pts.push(gx, gh, z, bx, gh * 0.85, z, bx, gh * 0.85, z, bx, 0, z); }
    for (let y = 0; y <= gh; y += 0.5) { pts.push(bx, y * 0.85 / 1, -half, bx, y * 0.85, half); }
    for (const s of [-1, 1]) for (let y = 0; y <= gh; y += 0.5) pts.push(gx, y, s * half, bx, y * 0.85, s * half);
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(ng, netMat));
  }
  // Tribunes simples : gradins sombres autour, panneaux publicitaires neutres.
  const standMat = new THREE.MeshLambertMaterial({ color: 0x23272e });
  const crowd = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#2a2f38'; g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `hsl(${Math.random() * 360},35%,${30 + Math.random() * 40}%)`; g.fillRect(Math.random() * 256, Math.random() * 64, 2, 2); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 3); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const crowdMat = new THREE.MeshLambertMaterial({ map: crowd });
  const boardMat = new THREE.MeshLambertMaterial({ color: 0x1f4e8c });
  const mk = (len, x, z, rot) => {
    const g = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.1), boardMat); board.position.y = 0.45; g.add(board);
    const stand = new THREE.Mesh(new THREE.PlaneGeometry(len + 20, 26), crowdMat);
    stand.position.set(0, 9, -12); stand.rotation.x = -0.6; g.add(stand);
    const base = new THREE.Mesh(new THREE.BoxGeometry(len + 20, 2, 2), standMat); base.position.set(0, 1, -2.5); g.add(base);
    g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  };
  mk(P.length + 10, 0, -(P.width / 2 + 7), 0);
  mk(P.length + 10, 0, P.width / 2 + 7, Math.PI);
  mk(P.width + 10, -(P.length / 2 + 7), 0, Math.PI / 2);
  mk(P.width + 10, P.length / 2 + 7, 0, -Math.PI / 2);
}

function ballTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#222';
  for (const [x, y] of [[16, 16], [48, 40], [80, 16], [112, 40], [16, 52], [80, 52], [48, 8], [112, 8]]) { g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------ Équipes et personnages
const KITS = [
  { shirt: 0x4fb3e8, shorts: 0x10223a, socks: 0x4fb3e8, ink: '#10223a' },
  { shirt: 0xe8452c, shorts: 0x141414, socks: 0xe8452c, ink: '#ffffff' },
];
const KEEPER_KITS = [
  { shirt: 0xd7e02a, shorts: 0x1a1a1a, socks: 0xd7e02a, ink: '#1a1a1a' },
  { shirt: 0x2bbf6a, shorts: 0x0f3d24, socks: 0x2bbf6a, ink: '#0f3d24' },
];

// ------------------------------------------------------------------ Application
const state = { R: null, G: null, t: 0, speed: 25, playing: true, cam: 'tele', follow: -1, players: [], ball: null, lastWall: 0, tickerAt: 0, evIndex: 0 };

// Écran d'accueil : choisir un match, Démarrer. Le bouton « Dernière version » ouvre la publication GitHub
// où le calcul automatique dépose l'appli construite avec le dernier moteur.
const RELEASE_URL = 'https://github.com/nickinguel/Football-App-One/releases/tag/visionneuse';
async function start() {
  window.__viewerStarted = true;
  $('loadmsg').textContent = 'Lecture de la liste des matchs…';
  let list;
  // La liste des matchs : rangée dans la page si elle y est ; sinon lue dans replays/index.json, avec une limite de 5 s
  // (une lecture restée sans réponse a été vue sur téléphone : on ne compte pas sur l'annulation du navigateur).
  const fallback = { matches: [{ label: 'Match 1', json: 'replays/match-1.json', bin: 'replays/match-1.bin' }] };
  if (window.__MATCHES) list = window.__MATCHES;
  else {
    const timeout = new Promise((r) => setTimeout(() => r(null), 5000));
    const read = fetch('replays/index.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    list = (await Promise.race([read, timeout])) || fallback;
  }
  state.list = list;
  $('engineinfo').textContent = list.engine || '';
  $('startengine').textContent = list.engine || '';
  $('matchlist').innerHTML = list.matches.map((m, i) => `<label><input type="radio" name="m" value="${i}" ${i === 0 ? 'checked' : ''}> ${escapeHtml(m.label)}</label>`).join('');
  $('match').innerHTML = list.matches.map((m, i) => `<option value="${i}">${escapeHtml(m.label)}</option>`).join('');
  $('match').onchange = () => openMatch(list.matches[+$('match').value]);
  $('matchesmode').onclick = () => {
    $('mode-menu').hidden = true;
    $('match-picker').hidden = false;
  };
  $('labmode').onclick = () => { window.location.href = 'lab.html'; };
  $('backmode').onclick = () => {
    $('match-picker').hidden = true;
    $('mode-menu').hidden = false;
  };
  $('startbtn').onclick = () => {
    const i = +(document.querySelector('#matchlist input:checked')?.value || 0);
    $('match').value = String(i);
    $('start').hidden = true;
    openMatch(list.matches[i]);
  };
  $('updatebtn').href = RELEASE_URL;
  $('loading').hidden = true;
  $('start').hidden = false;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

let renderer, scene, camera, ballMesh, ballShadow;
function initScene(P) {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1420);
  scene.fog = new THREE.Fog(0x0e1420, 120, 260);
  camera = new THREE.PerspectiveCamera(28, 1, 0.5, 600);
  scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x2d4a2a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-30, 60, 40); scene.add(sun);
  buildStadium(scene, P);
  ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.5 }));
  scene.add(ballMesh);
  ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
  scene.add(ballShadow);
  const resize = () => { const w = window.innerWidth, h = window.innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize); resize();
}

async function openMatch(entry) {
  $('loading').hidden = false;
  state.playing = false;
  const R = await loadMatch(entry);
  state.lastBallRotation = null; state.R = R; state.G = buildGestures(R); state.M = measure(R); state.D = distances(R); state.names = playerLabels(R); state.poss = possession(R);
  if (!renderer) initScene(R.meta.pitch);
  for (const p of state.players) scene.remove(p.j.root);
  state.players = R.meta.players.map((pl, i) => {
    // Quatre types de joueurs répartis dans chaque équipe ; la variante change peau et coiffure.
    const look = LOOKS[(i * 3 + pl.team) % 4];
    const variant = (i * 7 + pl.num) % 6;
    const kit = pl.gk ? KEEPER_KITS[pl.team] : KITS[pl.team];
    const j = buildPlayer(look, variant, kit, pl.num, pl.height);
    scene.add(j.root);
    return { j, pl, ph: Math.random() * TAU, faceS: 0, bank: 0, lastV: [0, 0], scan: Math.random() * TAU };
  });
  state.t = R.t0; state.evIndex = 0; state.seen = {}; state.ticker = []; state.stats = null; state.pstats = null; state.score = [0, 0];
  $('timeline').max = R.tEnd; $('timeline').value = R.t0;
  $('teams').textContent = `${R.meta.teams[0].name}  ·  ${R.meta.teams[1].name}`;
  fillFollow(R);
  fillCritique();
  $('loading').hidden = true;
  state.playing = true;
  state.lastWall = performance.now();
}

function fillFollow(R) {
  const s = $('follow');
  s.innerHTML = '<option value="-1">Porteur du ballon</option>' + R.meta.players.map((p, i) => `<option value="${i}">${escapeHtml(R.meta.teams[p.team].name)} ${p.num} (${escapeHtml(p.role)})</option>`).join('');
  s.onchange = () => { state.follow = +s.value; };
}

// ------------------------------------------------------------------ Boucle
function loop(now) {
  requestAnimationFrame(loop);
  if (!state.R) return;
  const wall = Math.min(0.1, (now - state.lastWall) / 1000); state.lastWall = now;
  const R = state.R;
  if (state.playing) { state.t = Math.min(R.tEnd, state.t + wall * state.speed); if (state.t >= R.tEnd) state.playing = false; }
  const fi = clamp((state.t - R.t0) / R.dt, 0, R.F - 1.001), f = Math.floor(fi), a = fi - f;
  updateBall(R, f, a);
  for (let i = 0; i < R.n; i++) updatePlayer(R, i, f, a, wall);
  updateCamera(R, f, a, wall);
  updateHud(R, f);
  renderer.render(scene, camera);
  updateLabels();
}

function lerpAngle(a, b, t) { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }
// Repère moteur (x le long du terrain, y en largeur, z en hauteur) -> three (X, Y haut, Z = -y).
function setPos(o, x, y, z = 0) { o.position.set(x, z, -y); }

function updateBall(R, f, a) {
  const g = f + 1;
  const p = Math.max(0, f - 1), n = Math.min(R.F - 1, f + 2);
  let x = interpolateClamped(R.bx[p], R.bx[f], R.bx[g], R.bx[n], a);
  let y = interpolateClamped(R.by[p], R.by[f], R.by[g], R.by[n], a);
  let z = interpolateClamped(R.bz[p], R.bz[f], R.bz[g], R.bz[n], a);
  // Ballon tenu par le gardien : contre sa poitrine.
  if (R.held[f]) {
    let best = -1, bd = 9;
    for (let i = 0; i < R.n; i++) if (R.meta.players[i].gk && (R.flags[f * R.n + i] & 1)) { const d = Math.hypot(R.px[f * R.n + i] - x, R.py[f * R.n + i] - y); if (d < bd) { bd = d; best = i; } }
    if (best >= 0) {
      const k = f * R.n + best, k2 = g * R.n + best, kp = p * R.n + best, kn = n * R.n + best;
      const px = interpolateClamped(R.px[kp], R.px[k], R.px[k2], R.px[kn], a);
      const py = interpolateClamped(R.py[kp], R.py[k], R.py[k2], R.py[kn], a);
      const fa = interpolateAngle(R.face[kp], R.face[k], R.face[k2], R.face[kn], a);
      x = px + Math.cos(fa) * 0.3; y = py + Math.sin(fa) * 0.3; z = 1.15;
    }
  }
  setPos(ballMesh, x, y, Math.max(0.11, z));
  setPos(ballShadow, x, y, 0.025);
  ballShadow.material.opacity = 0.35 / (1 + z * 0.6);
  // The replay does not export spin. Infer only ground roll from observed displacement.
  const last=state.lastBallRotation, elapsed=last?state.t-last.t:0;
  if(last && elapsed>0 && elapsed<3 && !R.held[f] && z<=.14 && last.z<=.14){
    const vx=(x-last.x)/elapsed,vy=(y-last.y)/elapsed;
    if(Math.hypot(vx,vy)<45)rotateBall(ballMesh,{x,y,z,vx,vy,vz:0},elapsed);
  }
  state.lastBallRotation={t:state.t,x,y,z};
  state.ballXY = [x, y, z];
}

// Geste en cours d'un joueur, s'il y en a un. Durée allongée en accéléré pour rester visible (0,4 s réelle minimum).
function currentGesture(i, t, engineDriven = false) {
  const list = state.G.per[i];
  if (!list.length) return null;
  let lo = 0, hi = list.length - 1, idx = -1;
  const look = 4 * Math.max(1, 0.4 * state.speed);
  while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].t <= t + look) { idx = m; lo = m + 1; } else hi = m - 1; }
  for (let k = idx; k >= 0 && k > idx - 6; k--) {
    const gst = list[k];
    // Avec MotionState v3, les événements ne servent qu'à préparer le geste avant son contact.
    if (engineDriven && t >= gst.t && !['fall', 'stagger'].includes(gst.type)) continue;
    const base = GESTE[gst.type];
    const dur = Math.max(base.dur, 0.4 * state.speed);
    const start = gst.t - base.c * dur;
    if (t >= start && t <= start + dur) return { g: gst, u: (t - start) / dur, c: base.c };
  }
  return null;
}

function currentMotionGesture(R, i, t) {
  const M = R.motion;
  if (!M || !M.extended || R.F < 2) return null;
  const f = clamp(Math.floor((t - R.t0) / R.dt), 0, R.F - 2);
  const a = clamp((t - R.time[f]) / Math.max(1e-6, R.dt), 0, 1);
  const k = f * R.n + i, k2 = k + R.n;
  const active = (idx) => M.gKind[idx] > 0 && (M.gStage[idx] & 15) > 0;
  const sample = active(k) && active(k2) ? (a < 0.5 ? k : k2) : active(k) ? k : active(k2) ? k2 : -1;
  if (sample < 0) return null;

  const frame = Math.floor(sample / R.n);
  const kind = R.meta.motion.gesture[M.gKind[sample]];
  const stage = R.meta.motion.stage[M.gStage[sample] & 15];
  const variant = R.meta.motion.variant[M.gVar[sample]];
  const surface = R.meta.motion.surface[M.gSurf[sample]];
  if (!kind || kind === 'None' || stage === 'None') return null;

  const contactAt = R.time[frame] + M.gIn[sample];
  const endAt = R.time[frame] + M.gEndDelta[sample];
  const approach = M.gApproach[sample];
  const anticipation = stage === 'Announced'
    ? clamp(0.32 + Math.abs(approach) * 0.18, 0.28, 0.68)
    : ({ ThrowIn: 0.72, Control: 0.16, Interception: 0.2, Tackle: 0.24, Header: 0.22, KeeperSave: 0.24, KeeperCatch: 0.18, KeeperPunch: 0.22, Feint: 0.18 }[kind] || 0.16);
  const follow = ({ Pass: 0.18, LongPass: 0.24, Cross: 0.24, Shot: 0.26, Volley: 0.24, Header: 0.24, Clearance: 0.25, ThrowIn: 0.42, Control: 0.18, Interception: 0.22, Tackle: 0.3, KeeperSave: 0.34, KeeperCatch: 0.3, KeeperPunch: 0.3, KeeperThrow: 0.3, KeeperKick: 0.25, Feint: 0.22 }[kind] || 0.2);
  const startAt = contactAt - anticipation;
  const finishAt = Math.max(endAt, contactAt + follow);
  if (t < startAt || t > finishAt) return null;
  const duration = Math.max(1e-4, finishAt - startAt);
  const u = clamp((t - startAt) / duration, 0, 1);
  const c = clamp((contactAt - startAt) / duration, 0.05, 0.95);

  const footCode = M.gStage[sample] >> 4;
  const frameIndex = frame * R.n + i;
  const localBallSide = -Math.sin(R.face[frameIndex]) * (R.bx[frame] - R.px[frameIndex])
    + Math.cos(R.face[frameIndex]) * (R.by[frame] - R.py[frameIndex]);
  const foot = footCode === 1 ? 'L' : footCode === 2 ? 'R' : localBallSide >= 0 ? 'L' : 'R';
  const directionDelta = lerpAngle(0, M.gDir[sample] - R.face[frameIndex], 1);
  const supportWorld = Math.atan2(M.gSupportY[sample] - R.py[frameIndex], M.gSupportX[sample] - R.px[frameIndex]);
  const supportAngle = lerpAngle(0, supportWorld - R.face[frameIndex], 1);
  const contactHeight = M.gContactZ[sample] || R.bz[frame];
  const side = sideOf(R, i, frame);
  const keeperDive = ['DiveLow', 'DiveMid', 'DiveHigh', 'FeetDive', 'Extension'].includes(variant);
  let type = ({
    Pass: 'pass', LongPass: 'long', Cross: 'long', Shot: 'shot', Volley: 'shot',
    Header: 'header', Clearance: 'clear', ThrowIn: 'throwin', Control: 'control',
    Tackle: 'tackle', Interception: contactHeight < 0.6 ? 'lunge' : 'control',
    KeeperCatch: keeperDive ? 'dive' : 'catch',
    KeeperSave: variant === 'Block' ? 'big' : keeperDive ? 'dive' : 'catch',
    KeeperPunch: keeperDive ? 'dive' : 'catch',
    KeeperThrow: 'handthrow', KeeperKick: 'long', Feint: 'feint',
  })[kind];
  if (!type) return null;
  const level = variant === 'DiveLow' || variant === 'FeetDive' ? 0 : variant === 'DiveHigh' || variant === 'Extension' ? 2 : 1;
  return {
    g: {
      type, foot, height: contactHeight, jump: M.gJump[sample] > 0.05,
      volley: kind === 'Volley' || variant === 'Volley' || contactHeight > 0.45,
      punch: kind === 'KeeperPunch', level, side, catchIt: kind === 'KeeperCatch',
      d: Math.sign(approach) || 1, power: clamp(M.gBallSpeed[sample] / 24, 0.35, 1),
      inside: surface === 'Inside', supportAngle, approachAngle: approach, directionDelta,
      t: contactAt, kind, variant, surface, supportX: M.gSupportX[sample], supportY: M.gSupportY[sample],
    },
    u, c,
  };
}

function updatePlayer(R, i, f, a, wall) {
  const P = state.players[i], j = P.j, n = R.n, k = f * n + i, k2 = k + n;
  const on = R.flags[k] & 1;
  j.root.visible = !!on;
  if (!on) return;
  const kp0 = Math.max(0, f - 1) * n + i, kn0 = Math.min(R.F - 1, f + 2) * n + i;
  const x = interpolateClamped(R.px[kp0], R.px[k], R.px[k2], R.px[kn0], a);
  const y = interpolateClamped(R.py[kp0], R.py[k], R.py[k2], R.py[kn0], a);
  const fa = interpolateAngle(R.face[kp0], R.face[k], R.face[k2], R.face[kn0], a);
  setPos(j.root, x, y, 0);
  j.root.rotation.y = fa + Math.PI / 2;
  // Vitesse et accélération (images voisines).
  const kp = Math.max(0, f - 1) * n + i, kn = Math.min(R.F - 1, f + 2) * n + i;
  const span = (Math.min(R.F - 1, f + 2) - Math.max(0, f - 1)) * R.dt;
  const vx = (R.px[kn] - R.px[kp]) / span, vy = (R.py[kn] - R.py[kp]) / span, sp = Math.hypot(vx, vy);
  let fw = sp > 0.1 ? (vx * Math.cos(fa) + vy * Math.sin(fa)) / sp : 1;
  let lt = sp > 0.1 ? (-vx * Math.sin(fa) + vy * Math.cos(fa)) / sp : 0;
  // Données de mouvement du moteur (si le rejeu les porte) : allure, sens, foulée, inclinaisons, buste, tête, geste.
  const MO = R.motion, near = a < 0.5 ? k : k2;
  let mdir = null;
  if (MO) {
    mdir = R.meta.motion.direction[MO.gait[near] >> 4];
    if (mdir === 'Backward') { fw = -1; lt = 0; }
    else if (mdir === 'Sideways') { fw = 0; lt = lt >= 0 ? 1 : -1; }
    else if (mdir === 'Forward' && fw < 0.3) { fw = 1; lt = 0; }
  }
  const acc = (sp - Math.hypot(P.lastV[0], P.lastV[1])) / Math.max(0.016, wall * state.speed);
  P.lastV = [vx, vy];
  // Inclinaison en virage (11) : vitesse angulaire de la direction de course.
  const dirNow = Math.atan2(vy, vx);
  const turn = P.lastDir === undefined || sp < 2 ? 0 : (lerpAngle(P.lastDir, dirNow, 1) - P.lastDir) / Math.max(0.016, wall * state.speed);
  P.lastDir = dirNow;
  const bankWanted = MO ? -clamp(MO.lean[k] + (MO.lean[k2] - MO.lean[k]) * a, -0.45, 0.45) : clamp(-turn * sp * 0.025, -0.3, 0.3);
  P.bank += (bankWanted - P.bank) * 0.25;
  // Cadence des appuis : environ 4,6 pas par seconde au sprint (fiche n° 54), moins au trot ; limitée à l'écran en accéléré.
  // Longueur de foulée (2 pas) qui grandit avec la vitesse : environ 3,8 m au sprint (pas de 1,86 à 1,98 m, fiche n° 54) ;
  // la cadence vient de la vitesse et de la foulée, pour que les pieds ne glissent pas.
  const strideLen = Math.min(3.9, 0.8 + 0.33 * sp), strideHz = sp < 0.25 ? 0 : sp / strideLen;
  // En accéléré, les cadences sont ralenties à l'écran d'un même facteur pour tous : le sprinteur garde des pas plus rapides.
  const slow = Math.min(1, 3.0 / (2.35 * state.speed));
  const shownHz = strideHz * state.speed * slow;
  P.ph = (P.ph + TAU * shownHz * wall) % TAU;
  // La phase du moteur est la référence à toutes les vitesses : elle garde les appuis cohérents avec les transitions.
  let motionPhase = (P.ph / TAU + 1) % 1;
  if (MO && sp > 0.25) {
    let p0 = MO.phase[k], p1 = MO.phase[k2]; if (p1 < p0 - 0.5) p1 += 1;
    motionPhase = (p0 + (p1 - p0) * a) % 1;
    P.ph = TAU * motionPhase + Math.PI / 2;
  }
  const carrier = R.carrier[f] === i;
  const act = R.meta.actions[R.act[k]];
  let pose;
  const gk = P.pl.gk;
  const ballD = Math.hypot(state.ballXY[0] - x, state.ballXY[1] - y);
  if (gk && sp < 2.5 && ballD < 40) pose = A.keeperStance(A.zero());
  else {
    pose = A.locomotion(P.ph, sp, fw, lt, acc, P.bank, carrier);
    if(MO) {
      const share=.62-.30*clamp((sp-1.2)/5,0,1);
      A.timedStride(pose,motionPhase,sp,(MO.step[k]+(MO.step[k2]-MO.step[k])*a)||sp/(1.7+.32*sp),share,fw);
    }
  }
  // Transitions de mouvement calculées par Football-Core : les pieds, et pas seulement le bassin, participent au virage.
  if (MO && MO.extended) {
    const transition = MO.trans[near] & 0x0f, technique = MO.trans[near] >> 4;
    const angle = MO.turnAngle[k] + (MO.turnAngle[k2] - MO.turnAngle[k]) * a;
    if (transition === 3) pose = A.cut(pose, angle, technique, motionPhase, MO.stance[near], sp);
    else if (transition === 2) pose = A.braking(pose, MO.brakeStepsLeft[near], !!MO.intenseBraking[near], motionPhase);
  }
  // Postures selon l'action du moteur. shown : numéro du mouvement de la fiche n° 54 montré à cet instant.
  let shown = null;
  if (sp > 0.3) {
    if (fw < -0.5) shown = 12;
    else if (Math.abs(lt) > 0.75 && sp < 4) shown = gk ? 34 : 13;
    else if (sp > 7) shown = Math.abs(P.bank) > 0.12 ? 11 : 5;
    else if (acc > 2.5 && sp > 3) shown = 6;
    else if (acc < -3.5 && sp > 2) shown = 7;
  }
  if (MO && MO.move[near] > 0) shown = MO.move[near];
  if (carrier && act === 'Shield') { pose = A.shield(pose, lt >= 0 ? 'L' : 'R'); shown = 17; }
  else if (carrier && sp > 0.5) shown = 16;
  // Contenir le porteur (27) : défenseur le plus proche du porteur adverse, à moins de 4 m.
  const cr = R.carrier[f];
  if (!carrier && cr >= 0 && R.meta.players[cr].team !== P.pl.team) {
    const dc = Math.hypot(R.px[f * n + cr] - x, R.py[f * n + cr] - y);
    if (dc < 4 && dc > 0.8 && sp < 4.5 && !gk) { pose = A.blend(pose, A.ready(A.zero(), 0.85), 0.6); shown = 27; }
  }
  if (act === 'Intercept' && ballD < 2.2 && R.carrier[f] < 0) { pose = A.lunge(pose, 0.5, 0.5, 'R', 0.6); shown = 28; }
  if (R.flags[k] & 4) { pose = A.stagger(pose, (state.t * 2) % 1); shown = 32; }
  // Gestes déclenchés par les événements, alignés sur l'instant du contact.
  const cg = currentMotionGesture(R, i, state.t) || currentGesture(i, state.t, !!MO?.extended);
  if (cg) {
    const { g, u, c } = cg, w = A.gestureWeight(u,c);
    let q = A.ready(A.zero());
    switch (g.type) {
      case 'pass': q = A.kick(q, u, c, g.foot, g.power ?? 0.55, g.inside ?? true, g.volley, g.supportAngle ?? 0, g.approachAngle ?? 0); shown = g.volley ? 23 : 20; break;
      case 'long': q = A.kick(q, u, c, g.foot, g.power ?? 0.85, g.inside ?? false, g.volley, g.supportAngle ?? 0, g.approachAngle ?? 0); shown = g.volley ? 23 : 21; break;
      case 'shot': q = A.kick(q, u, c, g.foot, g.power ?? 1.0, g.inside ?? false, g.volley, g.supportAngle ?? 0, g.approachAngle ?? 0); shown = g.volley ? 23 : 22; break;
      case 'clear': q = A.kick(q, u, c, g.foot, g.power ?? 1.0, g.inside ?? false, g.volley, g.supportAngle ?? 0, g.approachAngle ?? 0); shown = 25; break;
      case 'header': q = A.header(q, u, c, g.jump); shown = 24; break;
      case 'throwin': q = A.throwIn(q, u, c); shown = 26; break;
      case 'control': q = A.blend(pose, A.control(A.ready(A.zero()), u, c, g.foot, g.height, g.directionDelta ?? 0), 1); shown = 19; break;
      case 'miscontrol': q = A.miscontrol(A.control(A.ready(A.zero()), u, c, g.foot, 0.2, g.directionDelta ?? 0), u, c, g.foot); shown = 19; break;
      case 'tackle': q = A.lunge(A.ready(A.zero(), 0.5), u, c, g.foot, 1); shown = 29; break;
      case 'lunge': q = A.lunge(A.ready(A.zero(), 0.3), u, c, g.foot, 0.8); shown = 28; break;
      case 'stagger': q = A.stagger(A.locomotion(P.ph, sp, fw, lt, acc, 0, false), u); shown = 32; break;
      case 'fall': q = A.fallAndRise(A.ready(A.zero()), u); shown = 32; break;
      case 'dive': q = A.dive(A.keeperStance(A.zero()), u, c, g.side, g.level, g.catchIt); shown = 35; break;
      case 'catch': q = g.punch ? A.header(A.keeperStance(A.zero()), u, c, true) : A.catchBall(A.keeperStance(A.zero()), u, c); shown = 37; break;
      case 'big': q = A.makeBig(A.keeperStance(A.zero()), u); shown = 36; break;
      case 'handthrow': q = A.handThrow(A.ready(A.zero()), u, c); shown = 38; break;
      case 'feint': q = A.feint(A.locomotion(P.ph, sp, fw, lt, acc, 0, true), u, c, g.d); shown = 18; break;
    }
    // Pendant un geste, les jambes gardent la course si le joueur se déplace vite (passe en courant).
    const keepLegs = sp > 3 && g.type === 'header' && !g.jump;
    pose = A.blend(pose, q, w);
    if (keepLegs) { const l = A.locomotion(P.ph, sp, fw, lt, acc, P.bank, carrier); for (const kk of ['thighL', 'thighR', 'shinL', 'shinR']) pose[kk] = l[kk]; }
    if (!state.seen[i + ':' + g.t]) { state.seen[i + ':' + g.t] = 1; }
  }
  if (gk && R.held[f] && ballD < 1.5 && !cg) pose = A.holdBall(pose);
  if (MO) {
    // Buste et tête orientés comme le moteur le décrit : le buste se tourne vers la cible avant la frappe, la tête suit le ballon.
    const torso = lerpAngle(MO.torso[k], MO.torso[k2], a), head = lerpAngle(MO.head[k], MO.head[k2], a);
    pose.spine[1] += clamp(lerpAngle(0, torso - fa, 1), -1.3, 1.3);
    pose.head[1] += clamp(lerpAngle(0, head - torso, 1), -1.3, 1.3);
    pose.spine[0] += 0.6 * clamp(MO.pitch[k] + (MO.pitch[k2] - MO.pitch[k]) * a, -0.4, 0.4);
  } else if (!cg && ballD > 12) { // Regard (15) : balayage de la tête quand le joueur est loin du ballon.
    P.scan += wall * Math.min(state.speed, 3) * 0.9; pose.head[1] += 0.55 * Math.sin(P.scan);
  } else if (!cg) { // tourne la tête vers le ballon
    const ang = Math.atan2(state.ballXY[1] - y, state.ballXY[0] - x);
    pose.head[1] += clamp(lerpAngle(0, ang - fa, 1), -0.9, 0.9) * 0.7;
  }
  A.applyPose(j, pose, wall, !!MO && !cg && MO.stance[near] !== 3 && !(R.flags[k] & 4));
  const pivot=!!MO?.extended&&!cg&&(MO.trans[near]&15)===3&&(MO.trans[near]>>4)===3;
  A.anchorSupport(j,pivot&&MO.stance[near]===1?'L':pivot&&MO.stance[near]===2?'R':null,.75);
  // Nom de l'action montré au-dessus du joueur quand elle commence (demande de Nick : voir chaque action documentée).
  const gkey = cg ? i + ':' + cg.g.t : null;
  if (shown && (gkey ? gkey !== P.lastKey : shown !== P.shown)) {
    const now = performance.now();
    const loco = !cg;
    // Les postures continues (conduite, contenir…) ne s'affichent que près du ballon et pas plus d'une fois toutes les 3 s.
    // Étiquettes retirées à la demande de Nick (26/12, elles gênaient la vue) : showLabel n'est plus appelé.
  }
  P.lastKey = gkey;
  P.shown = shown;
}

// Noms courts des actions, d'après la fiche n° 54.
function labelFor(n, g) {
  if (n === 35 && g) return ['Plongeon bas', 'Plongeon mi-hauteur', 'Plongeon haut'][g.level] + (g.catchIt ? ' et prise' : '');
  if (n === 24 && g) return g.jump ? 'Tête en sautant' : 'Tête';
  if (n === 19 && g) return g.type === 'miscontrol' ? 'Contrôle manqué' : g.height < 0.45 ? 'Contrôle du pied' : g.height < 1.1 ? 'Amorti de la cuisse' : g.height < 1.8 ? 'Amorti de la poitrine' : 'Amorti de la tête';
  if (n === 37 && g && g.punch) return 'Dégagement des poings';
  if (n === 32 && g) return g.type === 'fall' ? 'Chute et relevé' : 'Déséquilibre';
  if (g && g.foot && [20, 21, 22, 23, 25].includes(n)) return (CATALOGUE.find((m) => m.n === n)?.court || '') + (g.foot === 'L' ? ' (gauche)' : ' (droit)');
  return CATALOGUE.find((m) => m.n === n)?.court || '';
}
const labelPool = [];
function showLabel(P, text) {
  if (!text) return;
  // Au plus 6 étiquettes à la fois : en accéléré, la plus ancienne laisse sa place.
  const busy = labelPool.filter((l) => l.busy);
  let el = busy.length >= 6 ? busy.reduce((a, b) => (a.until < b.until ? a : b)) : labelPool.find((l) => !l.busy);
  if (!el) { el = { div: document.createElement('div') }; el.div.className = 'act'; $('labels').appendChild(el.div); labelPool.push(el); }
  el.busy = true; el.P = P; el.until = performance.now() + 1600;
  el.div.textContent = text;
  el.div.classList.remove('blink'); void el.div.offsetWidth; el.div.classList.add('blink');
  el.div.style.display = 'block';
}
const tmpV = new THREE.Vector3();
function updateLabels() {
  const now = performance.now(), w = window.innerWidth, h = window.innerHeight;
  for (const l of labelPool) {
    if (!l.busy) continue;
    if (now > l.until || !l.P.j.root.visible) { l.busy = false; l.div.style.display = 'none'; continue; }
    tmpV.copy(l.P.j.root.position); tmpV.y += 2.25;
    tmpV.project(camera);
    if (tmpV.z > 1 || Math.abs(tmpV.x) > 1.1 || Math.abs(tmpV.y) > 1.1) { l.div.style.opacity = 0; continue; }
    l.div.style.opacity = Math.min(1, (l.until - now) / 400);
    l.div.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * w}px, ${(-tmpV.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
  }
}

// ------------------------------------------------------------------ Caméras
// Quatre angles connus de la télé et des jeux de foot. Aucun ne montre en permanence tout le terrain (Topic 5, 5.2) ;
// le ballon reste toujours dans le champ.
const CAMS = {
  tele: { label: 'Principale (tribune)' },
  but: { label: 'Derrière le but' },
  aerienne: { label: 'Aérienne (Spidercam)' },
  joueur: { label: 'Rapprochée (joueur)' },
};
const camState = { pos: new THREE.Vector3(0, 30, 70), look: new THREE.Vector3(), zoom: 1, yaw: 0 };
function updateCamera(R, f, a, wall) {
  const [bx, by, bz] = state.ballXY;
  const P = R.meta.pitch;
  const ball = new THREE.Vector3(bx, Math.max(0, bz), -by);
  let wantPos, wantLook, fov = 28;
  // Sens d'attaque de l'équipe en possession (pour la caméra derrière le but et la Spidercam).
  const cr = R.carrier[f];
  const team = cr >= 0 ? R.meta.players[cr].team : (state.lastTeam ?? 0);
  state.lastTeam = team;
  const homeRight = (R.period[f] % 2 === 1) === R.meta.homeAttacksPositiveXAtStart;
  const dir = (team === 0) === homeRight ? 1 : -1;
  if (state.cam === 'tele') {
    // Caméra principale : en tribune, au niveau de la ligne médiane ; elle pivote et zoome pour suivre l'action.
    const camX = clamp(bx * 0.35, -18, 18);
    wantPos = new THREE.Vector3(camX, 24, P.width / 2 + 38);
    wantLook = new THREE.Vector3(clamp(bx, -P.length / 2 + 6, P.length / 2 - 6), 0, clamp(-by, -P.width / 2 + 8, P.width / 2 - 4) * 0.8);
    const d = Math.abs(bx); fov = 24 + 6 * (1 - Math.min(1, d / 40)); // plus large au centre, plus serré près des buts
  } else if (state.cam === 'but') {
    wantPos = new THREE.Vector3(bx - dir * 30, 14, -by * 0.6);
    wantLook = new THREE.Vector3(bx + dir * 10, 0, -by);
    fov = 40;
  } else if (state.cam === 'aerienne') {
    wantPos = new THREE.Vector3(bx - dir * 16, 22, -by + 10);
    wantLook = new THREE.Vector3(bx + dir * 6, 0, -by);
    fov = 45;
  } else {
    const fi = state.follow >= 0 ? state.follow : (cr >= 0 ? cr : nearestToBall(R, f));
    const k = f * R.n + fi, x = R.px[k], y = R.py[k];
    // Derrière le joueur, côté opposé au ballon, assez haut pour garder le ballon visible.
    const tx = (x + bx) / 2, ty = (y + by) / 2;
    const away = new THREE.Vector2(x - bx, y - by); if (away.length() < 0.5) away.set(-dir, 0); away.normalize();
    wantPos = new THREE.Vector3(x + away.x * 9, 6.5, -(y + away.y * 9));
    wantLook = new THREE.Vector3(tx, 0.9, -ty);
    fov = 50;
  }
  // Ballon en l'air : le point visé monte avec lui et le champ s'élargit, pour qu'il ne sorte jamais de l'écran (Topic 5, 5.2).
  const high = Math.max(0, bz);
  wantLook.y += Math.min(high * 0.55, 9);
  fov += Math.min(high * 1.3, 16);
  wantPos.y *= camState.zoom; fov *= camState.zoom;
  // Rotation libre au doigt (glisser horizontalement), autour du point visé.
  if (camState.yaw) { const off = wantPos.clone().sub(wantLook); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), camState.yaw); wantPos = wantLook.clone().add(off); }
  const s = 1 - Math.pow(0.02, wall); // lissage
  camState.pos.lerp(wantPos, s); camState.look.lerp(wantLook, s * 1.4 > 1 ? 1 : s * 1.4);
  camera.position.copy(camState.pos); camera.lookAt(camState.look);
  camera.fov += (clamp(fov, 15, 70) - camera.fov) * s; camera.updateProjectionMatrix();
}
function nearestToBall(R, f) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < R.n; i++) { const k = f * R.n + i; if (!(R.flags[k] & 1)) continue; const d = Math.hypot(R.px[k] - R.bx[f], R.py[k] - R.by[f]); if (d < bd) { bd = d; best = i; } }
  return best;
}

// ------------------------------------------------------------------ Habillage : score, chrono, fil des événements
const RESTART = { ThrowIn: 'touche', GoalKick: 'six mètres', CornerKick: 'corner', DirectFreeKick: 'coup franc direct', IndirectFreeKick: 'coup franc indirect', PenaltyKick: 'penalty', KickOff: 'engagement', DropBall: 'balle à terre' };
function eventLine(e, R) {
  const P = R.meta.players, nm = (p) => (p >= 0 ? `${R.meta.teams[P[p].team].name} ${P[p].num}` : '');
  switch (e.ty) {
    case 'Goal': return { cls: 'goal', txt: `BUT ! ${nm(e.p)}` };
    case 'Shot': return { txt: `Tir de ${nm(e.p)}` };
    case 'Save': return { txt: `Parade de ${nm(e.p)}` };
    case 'KeeperCatch': return { txt: `${nm(e.p)} capte le ballon` };
    case 'Foul': return { txt: `Faute de ${nm(e.p)}` };
    case 'YellowCard': return { cls: 'yellow', txt: `Carton jaune : ${nm(e.p)}` };
    case 'RedCard': return { cls: 'red', txt: `Carton rouge : ${nm(e.p)}` };
    case 'Offside': return { txt: `Hors-jeu de ${nm(e.p)}` };
    case 'BallOut': return { txt: `Sortie${RESTART[e.r] ? ' : ' + RESTART[e.r] : ''}` };
    case 'Substitution': return { txt: 'Remplacement' };
    case 'PeriodStart': return { txt: `Début de la ${e.c < 2700 ? '1re' : '2e'} période` };
    case 'PeriodEnd': return { txt: 'Fin de la période' };
    case 'AddedTimeAnnounced': return { txt: e.d };
    case 'MatchEnd': return { cls: 'goal', txt: 'Fin du match' };
    default: return null;
  }
}
function updateHud(R, f) {
  const ev = R.meta.events;
  // Rejouer le fil depuis le début si on est revenu en arrière.
  if (state.evIndex > 0 && ev[state.evIndex - 1].t > state.t) { state.evIndex = 0; state.score = [0, 0]; state.stats = null; state.pstats = null; state.ticker = []; }
  if (!state.score) state.score = [0, 0];
  if (!state.stats) state.stats = { Pass: [0, 0], PassCompleted: [0, 0], Shot: [0, 0], BallOut: 0, Tackle: [0, 0], Foul: [0, 0], Cross: [0, 0], Header: [0, 0], LeftFoot: 0, RightFoot: 0 };
  const S = state.stats;
  if (!state.pstats) state.pstats = R.meta.players.map(() => ({ passes: 0, reussies: 0, tirs: 0, buts: 0, tacles: 0, gagnes: 0, fautes: 0, jaunes: 0, rouges: 0, perdus: 0, recup: 0, tetes: 0, horsjeu: 0 }));
  const PS = state.pstats;
  while (state.evIndex < ev.length && ev[state.evIndex].t <= state.t) {
    const e = ev[state.evIndex++], tm = e.tm, q = e.p >= 0 && e.p < PS.length ? PS[e.p] : null;
    if (q) switch (e.ty) {
      case 'Pass': case 'Cross': q.passes++; break;
      case 'PassCompleted': q.reussies++; break;
      case 'PassIncomplete': case 'ControlFailed': q.perdus++; break;
      case 'Shot': q.tirs++; break;
      case 'Goal': q.buts++; break;
      case 'TackleWon': q.tacles++; q.gagnes++; break;
      case 'TackleMissed': q.tacles++; break;
      case 'Foul': q.fautes++; break;
      case 'YellowCard': q.jaunes++; break;
      case 'RedCard': q.rouges++; break;
      case 'Interception': case 'Recovery': q.recup++; break;
      case 'Offside': q.horsjeu++; break;
    }
    if (q && e.bp === 'Head') q.tetes++;
    if (tm >= 0 && ['YellowCard', 'RedCard', 'Offside', 'Save'].includes(e.ty)) { S[e.ty] = S[e.ty] || [0, 0]; S[e.ty][tm]++; }
    if (e.ty === 'RestartAwarded' && e.r === 'CornerKick' && tm >= 0) { S.Corner = S.Corner || [0, 0]; S.Corner[tm]++; }
    if (e.ty === 'Goal') { const m = /\((\d+)-(\d+)\)/.exec(e.d); if (m) state.score = [+m[1], +m[2]]; }
    if (tm >= 0 && S[e.ty] && Array.isArray(S[e.ty])) S[e.ty][tm]++;
    if (tm >= 0 && (e.ty === 'TackleWon' || e.ty === 'TackleMissed')) S.Tackle[tm]++;
    if (tm >= 0 && e.bp === 'Head') S.Header[tm]++;
    if (e.ty === 'BallOut') S.BallOut++;
    if (['Pass', 'Cross', 'Shot', 'Clearance'].includes(e.ty)) { if (e.bp === 'LeftFoot') S.LeftFoot++; if (e.bp === 'RightFoot') S.RightFoot++; }
    const line = eventLine(e, R);
    if (line) { state.ticker.unshift({ ...line, clock: clockLabel(e.c) }); state.ticker.length = Math.min(state.ticker.length, 4); }
  }
  $('score').textContent = `${state.score[0]} - ${state.score[1]}`;
  $('clock').textContent = clockLabel(R.clock[f]);
  $('ticker').innerHTML = state.ticker.map((l) => `<div class="${l.cls || ''}"><b>${l.clock}</b> ${escapeHtml(l.txt)}</div>`).join('');
  if (!document.hidden && $('timeline') !== document.activeElement) $('timeline').value = state.t;
  if (!$('panel').hidden && (performance.now() - (state.statsAt || 0) > 500)) { state.statsAt = performance.now(); fillStats(); }
}
function clockLabel(c) { const m = Math.floor(c / 60), s = Math.floor(c % 60); return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; }

// ------------------------------------------------------------------ Panneau « Critiquer »
function fillStats() {
  const S = state.stats, R = state.R, T = R.meta.teams, PS = state.pstats;
  if (!S || !PS) return;
  const f = clamp(Math.round((state.t - R.t0) / R.dt), 0, R.F - 1);
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + ' %' : '–');
  const two = (k) => (S[k] || [0, 0]);
  const poss = state.poss, ph = poss.H[f], pa = poss.A[f];
  $('pausehead').textContent = `${T[0].name} ${state.score[0]} - ${state.score[1]} ${T[1].name} · ${clockLabel(R.clock[f])}`;
  const rows = [
    ['Formation', T[0].formation, T[1].formation],
    ['Possession', pct(ph, ph + pa), pct(pa, ph + pa)],
    ['Tirs', S.Shot[0], S.Shot[1]],
    ['Arrêts du gardien', two('Save')[0], two('Save')[1]],
    ['Passes', S.Pass[0], S.Pass[1]],
    ['Passes réussies', pct(S.PassCompleted[0], S.Pass[0]), pct(S.PassCompleted[1], S.Pass[1])],
    ['Centres', S.Cross[0], S.Cross[1]],
    ['Corners', two('Corner')[0], two('Corner')[1]],
    ['Tacles', S.Tackle[0], S.Tackle[1]],
    ['Fautes', S.Foul[0], S.Foul[1]],
    ['Cartons jaunes / rouges', `${two('YellowCard')[0]} / ${two('RedCard')[0]}`, `${two('YellowCard')[1]} / ${two('RedCard')[1]}`],
    ['Hors-jeu', two('Offside')[0], two('Offside')[1]],
    ['Têtes', S.Header[0], S.Header[1]],
  ];
  $('stats').innerHTML = `<table><thead><tr><th></th><th>${escapeHtml(T[0].name)}</th><th>${escapeHtml(T[1].name)}</th></tr></thead><tbody>` +
    rows.map((r) => `<tr><td>${r[0]}</td><td>${escapeHtml(r[1])}</td><td>${escapeHtml(r[2])}</td></tr>`).join('') +
    `<tr><td>Ballons sortis</td><td colspan="2">${S.BallOut}</td></tr>` +
    `<tr><td>Frappes pied gauche / droit</td><td colspan="2">${S.LeftFoot} / ${S.RightFoot}</td></tr></tbody></table>`;
  // Feuille de match : chaque joueur, son poste et ses chiffres.
  const sheet = (team) => {
    const list = R.meta.players.map((p, i) => ({ p, i })).filter(({ p, i }) => p.team === team && (state.names[i].starter || state.D[f * R.n + i] > 0));
    return `<h3>${escapeHtml(T[team].name)} (${escapeHtml(T[team].formation)})</h3><div class="scroll"><table><thead><tr><th class="name">Joueur</th><th>Passes</th><th>Tirs</th><th>Tacles</th><th>Perdus</th><th>Récup.</th><th>Fautes</th><th>km</th></tr></thead><tbody>` +
      list.map(({ p, i }) => {
        const q = PS[i], nm = state.names[i], on = R.flags[f * R.n + i] & 1;
        const cards = (q.jaunes ? ' 🟨'.repeat(0) + ' (J)' : '') + (q.rouges ? ' (R)' : '');
        return `<tr class="${on ? '' : 'off'}"><td class="name"><b>${escapeHtml(nm.short)}</b><small>${escapeHtml(nm.role)}${q.buts ? ' · ' + q.buts + ' but' + (q.buts > 1 ? 's' : '') : ''}${escapeHtml(cards)}</small></td>` +
          `<td>${q.passes ? `${q.passes} (${pct(q.reussies, q.passes)})` : '0'}</td><td>${q.tirs}</td><td>${q.tacles ? `${q.tacles} (${q.gagnes} gagnés)` : '0'}</td><td>${q.perdus}</td><td>${q.recup}</td><td>${q.fautes}</td><td>${(state.D[f * R.n + i] / 1000).toFixed(1)}</td></tr>`;
      }).join('') + '</tbody></table></div>';
  };
  $('sheets').innerHTML = sheet(0) + sheet(1);
}
function fillCritique() {
  const M = state.M;
  const L = M.loco;
  const ref = REFERENCE_DEPLACEMENTS;
  const bar = (v) => `<span class="bar"><i style="width:${Math.min(100, v * 2)}%"></i></span>`;
  $('loco').innerHTML = `<table><thead><tr><th>Déplacement</th><th>Moteur</th><th>Réel*</th></tr></thead><tbody>` +
    ref.rows.map((r) => `<tr><td>${r.nom}</td><td>${bar(L[r.key])} ${L[r.key].toFixed(0)} %</td><td>${r.reel}</td></tr>`).join('') +
    `</tbody></table><p class="note">${escapeHtml(ref.note)}</p>` +
    `<p class="note">Ballon côté gauche / axe / droit (largeur en trois) : ${M.ballSide.map((v) => v.toFixed(0) + ' %').join(' / ')}</p>`;
}

// ------------------------------------------------------------------ Commandes
function bindUi() {
  $('play').onclick = () => {
    state.playing = !state.playing;
    if (state.R && state.t >= state.R.tEnd) state.t = state.R.t0;
    // À la pause : chiffres et feuille de match ; à la reprise, on referme.
    $('panel').hidden = state.playing;
    if (!state.playing) fillStats();
    $('play').textContent = state.playing ? '⏸' : '▶';
  };
  const speeds = [1, 2, 5, 10, 25];
  $('speeds').innerHTML = speeds.map((s) => `<button data-s="${s}" class="${s === state.speed ? 'on' : ''}">×${s}</button>`).join('');
  $('speeds').onclick = (e) => { const s = +e.target.dataset.s; if (!s) return; state.speed = s; for (const b of $('speeds').children) b.classList.toggle('on', +b.dataset.s === s); };
  $('cams').innerHTML = Object.entries(CAMS).map(([k, c]) => `<button data-c="${k}" class="${k === state.cam ? 'on' : ''}">${c.label}</button>`).join('');
  $('cams').onclick = (e) => { const c = e.target.dataset.c; if (!c) return; state.cam = c; camState.yaw = 0; camState.zoom = 1; for (const b of $('cams').children) b.classList.toggle('on', b.dataset.c === c); $('followbox').hidden = c !== 'joueur'; };
  $('timeline').oninput = (e) => { state.t = +e.target.value; };
  $('panelbtn').onclick = () => { $('panel').hidden = !$('panel').hidden; if (!$('panel').hidden) fillStats(); };
  $('closepanel').onclick = () => { $('panel').hidden = true; };
  $('menubtn').onclick = () => { state.playing = false; $('play').textContent = '▶'; $('panel').hidden = true; $('start').hidden = false; };
  $('full').onclick = async () => { try { if (!document.fullscreenElement) { await document.documentElement.requestFullscreen(); await screen.orientation?.lock?.('landscape'); } else await document.exitFullscreen(); } catch { /* refusé par l'appareil */ } };
  // Glisser pour tourner autour du point visé, pincer ou molette pour zoomer.
  const cv = $('view'); let drag = null, pinch = null;
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, yaw: camState.yaw }; });
  window.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointermove', (e) => { if (drag && !pinch) camState.yaw = drag.yaw + (e.clientX - drag.x) * 0.006; });
  cv.addEventListener('wheel', (e) => { camState.zoom = clamp(camState.zoom * (e.deltaY > 0 ? 1.08 : 0.92), 0.5, 1.8); e.preventDefault(); }, { passive: false });
  cv.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2) { pinch = null; return; }
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (!pinch) pinch = { d, z: camState.zoom }; else camState.zoom = clamp(pinch.z * pinch.d / d, 0.5, 1.8);
    e.preventDefault();
  }, { passive: false });
  cv.addEventListener('touchend', () => { pinch = null; });
}

bindUi();
requestAnimationFrame(loop);
start().catch((err) => { $('loadmsg').textContent = 'Erreur : ' + err.message; console.error(err); });


