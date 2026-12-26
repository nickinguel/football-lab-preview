// Données du rejeu : lecture du fichier, gestes tirés des événements, mesures pour critiquer. Sans affichage (testable).
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

export function parseReplay(meta, buf) {
  const n = meta.players.length, F = meta.frames, fb = meta.frameBytes;
  const dv = new DataView(buf);
  const R = {
    meta, n, F,
    time: new Float32Array(F), clock: new Float32Array(F), phase: new Uint8Array(F), period: new Uint8Array(F),
    bx: new Float32Array(F), by: new Float32Array(F), bz: new Float32Array(F), carrier: new Int8Array(F), held: new Uint8Array(F),
    px: new Float32Array(F * n), py: new Float32Array(F * n), face: new Float32Array(F * n), act: new Uint8Array(F * n), flags: new Uint8Array(F * n),
  };
  // Version 2 du rejeu : 18 octets de mouvement par joueur (MotionState du moteur), noms des valeurs dans meta.motion.
  const stride = 7 + (meta.motion ? meta.motion.bytesPerPlayer : 0);
  const M = meta.motion ? Object.fromEntries(['move', 'variant', 'gait', 'stance', 'trans', 'gKind', 'gStage', 'gVar', 'gSurf'].map((k) => [k, new Uint8Array(F * n)])
    .concat(['phase', 'step', 'lean', 'pitch', 'torso', 'head', 'gJump', 'gIn', 'gDir'].map((k) => [k, new Float32Array(F * n)]))) : null;
  if (M && meta.motion.bytesPerPlayer >= 41) {
    Object.assign(M, Object.fromEntries(['departure', 'brakeStepsLeft', 'intenseBraking'].map((k) => [k, new Uint8Array(F * n)])));
    Object.assign(M, Object.fromEntries(['turnAngle', 'gEndDelta', 'gContactX', 'gContactY', 'gContactZ', 'gBallSpeed', 'gSupportX', 'gSupportY', 'gApproach'].map((k) => [k, new Float32Array(F * n)])));
    M.contactWith = new Int8Array(F * n);
    M.gOther = new Int8Array(F * n);
    M.extended = true;
  }
  R.motion = M;
  for (let f = 0, o = 0; f < F; f++, o += fb) {
    R.time[f] = dv.getInt32(o, true) / 10; R.clock[f] = dv.getInt32(o + 4, true) / 10;
    R.phase[f] = dv.getUint8(o + 8); R.period[f] = dv.getUint8(o + 9);
    R.bx[f] = dv.getInt16(o + 10, true) / 100; R.by[f] = dv.getInt16(o + 12, true) / 100; R.bz[f] = dv.getInt16(o + 14, true) / 100;
    R.carrier[f] = dv.getInt8(o + 16); R.held[f] = dv.getUint8(o + 17);
    for (let i = 0, q = o + 18; i < n; i++, q += stride) {
      const k = f * n + i;
      R.px[k] = dv.getInt16(q, true) / 100; R.py[k] = dv.getInt16(q + 2, true) / 100;
      R.face[k] = dv.getUint8(q + 4) / 256 * TAU; R.act[k] = dv.getUint8(q + 5); R.flags[k] = dv.getUint8(q + 6);
      if (M) { // intelligence des mouvements donnée par le moteur (18 octets)
        const b = q + 7;
        M.move[k] = dv.getUint8(b); M.variant[k] = dv.getUint8(b + 1); M.gait[k] = dv.getUint8(b + 2); M.phase[k] = dv.getUint8(b + 3) / 256;
        M.stance[k] = dv.getUint8(b + 4); M.step[k] = dv.getUint8(b + 5) / 50; M.lean[k] = dv.getInt8(b + 6) / 100; M.pitch[k] = dv.getInt8(b + 7) / 100;
        M.torso[k] = dv.getUint8(b + 8) / 256 * TAU; M.head[k] = dv.getUint8(b + 9) / 256 * TAU; M.trans[k] = dv.getUint8(b + 10);
        M.gKind[k] = dv.getUint8(b + 11); M.gStage[k] = dv.getUint8(b + 12); M.gVar[k] = dv.getUint8(b + 13); M.gSurf[k] = dv.getUint8(b + 14);
        M.gJump[k] = dv.getUint8(b + 15) / 100; M.gIn[k] = dv.getInt8(b + 16) / 10; M.gDir[k] = dv.getUint8(b + 17) / 256 * TAU;
        if (M.extended) {
          let e = b + 18;
          M.departure[k] = dv.getUint8(e++);
          M.turnAngle[k] = dv.getInt16(e, true) / 1000; e += 2;
          M.brakeStepsLeft[k] = dv.getUint8(e++);
          M.intenseBraking[k] = dv.getUint8(e++);
          M.contactWith[k] = dv.getInt8(e++);
          M.gEndDelta[k] = dv.getInt16(e, true) / 10; e += 2;
          M.gContactX[k] = dv.getInt16(e, true) / 100; e += 2;
          M.gContactY[k] = dv.getInt16(e, true) / 100; e += 2;
          M.gContactZ[k] = dv.getInt16(e, true) / 100; e += 2;
          M.gBallSpeed[k] = dv.getUint16(e, true) / 100; e += 2;
          M.gSupportX[k] = dv.getInt16(e, true) / 100; e += 2;
          M.gSupportY[k] = dv.getInt16(e, true) / 100; e += 2;
          M.gApproach[k] = dv.getInt16(e, true) / 1000; e += 2;
          M.gOther[k] = dv.getInt8(e);
        }
      }
    }
  }
  // Temps des images : réguliers (1/fps), on garde le tableau pour la précision.
  R.t0 = R.time[0]; R.dt = 1 / meta.fps; R.tEnd = R.time[F - 1];
  return R;
}

// ------------------------------------------------------------------ Événements -> gestes
// Chaque geste : type, joueur, temps du contact avec le ballon (temps simulé), durée de base (s) et part avant le contact.
export const GESTE = {
  pass: { dur: 0.8, c: 0.45 }, long: { dur: 1.0, c: 0.5 }, shot: { dur: 1.0, c: 0.5 }, clear: { dur: 0.9, c: 0.5 },
  header: { dur: 1.0, c: 0.55 }, throwin: { dur: 1.5, c: 0.65 }, control: { dur: 0.75, c: 0.35 }, miscontrol: { dur: 0.9, c: 0.3 },
  tackle: { dur: 1.0, c: 0.45 }, lunge: { dur: 0.8, c: 0.45 }, stagger: { dur: 0.7, c: 0.1 }, fall: { dur: 3.2, c: 0.05 },
  dive: { dur: 1.9, c: 0.3 }, feint: { dur: 0.9, c: 0.4 }, catch: { dur: 1.0, c: 0.4 }, big: { dur: 0.9, c: 0.5 }, handthrow: { dur: 1.2, c: 0.6 },
};

export function frameAt(R, t) { return clamp(Math.round((t - R.t0) / R.dt), 0, R.F - 1); }

export function buildGestures(R) {
  const per = Array.from({ length: R.n }, () => []);
  const counts = {};
  const add = (p, type, t, extra = {}) => {
    if (p < 0 || p >= R.n) return;
    per[p].push({ type, t, ...extra });
    counts[type] = (counts[type] || 0) + 1;
  };
  const players = R.meta.players;
  for (const e of R.meta.events) {
    const f = frameAt(R, e.t);
    let bz = R.bz[f];
    let foot = e.bp === 'LeftFoot' ? 'L' : 'R';
    // Le moteur décrit le geste (pied qui frappe, saut de la tête) : on le prend tel quel quand le rejeu le porte.
    if (R.motion && e.p >= 0 && e.p < R.n) {
      const k = f * R.n + e.p, st = R.meta.motion.stance[R.motion.gStage[k] >> 4];
      if (st === 'Left') foot = 'L'; else if (st === 'Right') foot = 'R';
      if (R.motion.gJump[k] > 0.05) bz = Math.max(bz, 2.0); // saut annoncé par le moteur
    }
    switch (e.ty) {
      case 'Pass':
        if (e.bp === 'Head') add(e.p, 'header', e.t, { jump: bz > 1.9 });
        else if (e.bp === 'Other' && players[e.p].gk) add(e.p, 'handthrow', e.t);
        else if (/longue/.test(e.d)) add(e.p, 'long', e.t, { foot, volley: bz > 0.45 });
        else add(e.p, 'pass', e.t, { foot, volley: bz > 0.45 });
        break;
      case 'Cross': add(e.p, e.bp === 'Head' ? 'header' : 'long', e.t, { foot, jump: bz > 1.9, volley: bz > 0.45 }); break;
      case 'Shot': add(e.p, e.bp === 'Head' ? 'header' : 'shot', e.t, { foot, jump: bz > 1.9, volley: bz > 0.45 }); break;
      case 'Clearance':
        if (e.bp === 'Head') add(e.p, 'header', e.t, { jump: bz > 1.9 });
        else if (players[e.p].gk && e.bp === 'Other') add(e.p, 'catch', e.t, { punch: true });
        else add(e.p, 'clear', e.t, { foot, volley: bz > 0.45 });
        break;
      case 'Throw': add(e.p, 'throwin', e.t); break;
      case 'Feint': add(e.p, 'feint', e.t, { d: Math.round(e.t * 10) % 2 ? 1 : -1 }); break;
      case 'BallReceived': case 'Recovery':
        if (e.bp === 'Head') add(e.p, 'header', e.t, { jump: bz > 1.9 });
        else add(e.p, 'control', e.t, { foot, height: bz });
        break;
      case 'Interception': add(e.p, bz < 0.6 ? 'lunge' : 'control', e.t, { foot, height: bz }); break;
      case 'ControlFailed': add(e.p, 'miscontrol', e.t, { foot }); break;
      case 'TackleWon': add(e.p, 'tackle', e.t, { foot }); add(e.o, 'stagger', e.t); break;
      case 'TackleMissed': add(e.p, 'tackle', e.t, { foot }); break;
      case 'Foul': if (e.o >= 0) add(e.o, 'fall', e.t + 0.05); break;
      case 'Save': {
        if (/grand/.test(e.d)) { add(e.p, 'big', e.t); break; }
        add(e.p, 'dive', e.t, { level: /pieds|bas/.test(e.d) ? 0 : /haut/.test(e.d) ? 2 : 1, side: sideOf(R, e.p, f), catchIt: false });
        break;
      }
      case 'KeeperCatch': {
        const m = /plongeon (bas|à mi-hauteur|haut)/.exec(e.d);
        if (m) add(e.p, 'dive', e.t, { level: m[1] === 'bas' ? 0 : m[1] === 'haut' ? 2 : 1, side: sideOf(R, e.p, f), catchIt: true });
        else add(e.p, 'catch', e.t);
        break;
      }
    }
  }
  for (const list of per) list.sort((a, b) => a.t - b.t);
  return { per, counts };
}
// Côté du ballon par rapport au gardien : 1 = à sa gauche, -1 = à sa droite.
export function sideOf(R, p, f) {
  const k = f * R.n + p, a = R.face[k];
  const dx = R.bx[f] - R.px[k], dy = R.by[f] - R.py[k];
  return (-Math.sin(a) * dx + Math.cos(a) * dy) >= 0 ? 1 : -1;
}

// ------------------------------------------------------------------ Mesures du match (pour critiquer)
export function measure(R) {
  const n = R.n, players = R.meta.players;
  const loco = { arret: 0, marche: 0, trot: 0, course: 0, rapide: 0, sprint: 0, arriere: 0, cote: 0 };
  let samples = 0;
  const ballSide = [0, 0, 0];
  const step = 5; // une image sur 5 suffit
  for (let f = step; f < R.F - step; f += step) {
    if (R.phase[f] !== R.meta.phases.indexOf('InPlay')) continue;
    const w = R.meta.pitch.width;
    ballSide[R.by[f] > w / 6 ? 0 : R.by[f] < -w / 6 ? 2 : 1]++;
    for (let i = 0; i < n; i++) {
      const k = f * n + i; if (!(R.flags[k] & 1) || players[i].gk) continue;
      const k2 = (f + 1) * n + i, k0 = (f - 1) * n + i;
      const vx = (R.px[k2] - R.px[k0]) / (2 * R.dt), vy = (R.py[k2] - R.py[k0]) / (2 * R.dt), sp = Math.hypot(vx, vy);
      samples++;
      if (sp < 0.3) { loco.arret++; continue; }
      const a = R.face[k], fw = (vx * Math.cos(a) + vy * Math.sin(a)) / sp, lt = (-vx * Math.sin(a) + vy * Math.cos(a)) / sp;
      if (fw < -0.5) { loco.arriere++; continue; }
      if (Math.abs(lt) > 0.75 && sp < 4) { loco.cote++; continue; }
      if (sp < 2) loco.marche++; else if (sp < 4) loco.trot++; else if (sp < 5.5) loco.course++; else if (sp < 7) loco.rapide++; else loco.sprint++;
    }
  }
  for (const k in loco) loco[k] = (100 * loco[k] / Math.max(1, samples));
  const tb = ballSide[0] + ballSide[1] + ballSide[2];
  return { loco, ballSide: ballSide.map((v) => (100 * v) / Math.max(1, tb)) };
}


// Distance parcourue par chaque joueur depuis le début (m), image par image.
export function distances(R) {
  const n = R.n, D = new Float32Array(R.F * n);
  for (let f = 1; f < R.F; f++) for (let i = 0; i < n; i++) {
    const k = f * n + i, k0 = k - n;
    const step = (R.flags[k] & 1) && (R.flags[k0] & 1) ? Math.hypot(R.px[k] - R.px[k0], R.py[k] - R.py[k0]) : 0;
    D[k] = D[k0] + (step < 2 ? step : 0); // un saut de plus de 2 m en 0,1 s n'est pas une course (remise en place)
  }
  return D;
}

const ROLES = { GK: 'Gardien', FB: 'Latéral', CB: 'Défenseur central', DM: 'Milieu défensif', CM: 'Milieu central', AM: 'Milieu offensif', W: 'Ailier', WB: 'Piston', ST: 'Attaquant', CF: 'Avant-centre' };
// Nom et poste lisibles : « Domicile 9 · Ailier gauche ». Le côté vient de la position au coup d'envoi, vue dans le sens d'attaque.
export function playerLabels(R) {
  const P = R.meta.players, f = Math.min(R.F - 1, Math.round(5 / R.dt));
  return P.map((p, i) => {
    const k = f * R.n + i, team = R.meta.teams[p.team];
    let role = ROLES[p.role] || p.role;
    if (!p.gk && (R.flags[k] & 1) && ['FB', 'W', 'WB', 'CB', 'CM'].includes(p.role)) {
      const attackSign = (p.team === 0) === R.meta.homeAttacksPositiveXAtStart ? 1 : -1;
      const left = R.py[k] * attackSign; // à gauche quand on regarde le but adverse : y du côté positif si on attaque vers +x
      if (Math.abs(R.py[k]) > 3) role += left > 0 ? ' gauche' : ' droit';
    }
    return { short: `${team.name} ${p.num}`, role, full: `${team.name} ${p.num} · ${role}`, starter: !!(R.flags[k] & 1) };
  });
}

// Possession cumulée : nombre d'images où chaque équipe a le ballon au pied ou dans les mains, depuis le début.
export function possession(R) {
  const H = new Uint32Array(R.F), A = new Uint32Array(R.F);
  let lastTeam = -1, h = 0, a = 0;
  for (let f = 0; f < R.F; f++) {
    const c = R.carrier[f];
    if (c >= 0) lastTeam = R.meta.players[c].team;
    if (R.phase[f] === R.meta.phases.indexOf('InPlay') && lastTeam >= 0) { if (lastTeam === 0) h++; else a++; }
    H[f] = h; A[f] = a;
  }
  return { H, A };
}
