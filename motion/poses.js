// Football.Motion — gestes et poses numériques indépendants du moteur graphique.
// Extraction exacte depuis viewer/js/anim.js ; toute modification de geste doit se faire ICI.
// Ne pas importer Three.js, Unity ni une dépendance de scène dans ce module.
// Poses et mouvements des joueurs. Chaque pose donne des rotations (radians) aux pivots du personnage.
// Conventions (personnage tourné vers +Z, sa gauche en +X) :
//  - cuisse, bras : rotation.x négative = vers l'avant ; tibia : positive = genou plié ; avant-bras : négative = coude plié ;
//  - buste, tête : rotation.x positive = penché en avant ;
//  - écart (abduction) : rotation.z positive pour le côté gauche (L), négative pour le droit (R).
// Les numéros entre parenthèses renvoient aux 39 mouvements de la fiche n° 54.

const J = ['hips', 'spine', 'neck', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'thorax', 'shoulderL', 'shoulderR', 'toeL', 'toeR'];
export function zero() {
  const p = { hipsY: 0, body: [0, 0, 0], bodyPos: [0, 0, 0] };
  for (const k of J) p[k] = [0, 0, 0];
  return p;
}
export function blend(a, b, w) {
  if (w <= 0) return a;
  if (w >= 1) return b;
  const o = { hipsY: a.hipsY + (b.hipsY - a.hipsY) * w };
  for (const k of [...J, 'body', 'bodyPos']) {
    const x = a[k] ?? [0,0,0], y = b[k] ?? [0,0,0];
    o[k] = [x[0] + (y[0] - x[0]) * w, x[1] + (y[1] - x[1]) * w, x[2] + (y[2] - x[2]) * w];
  }
  return o;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// Interpolation par images clés [[u, valeur], ...]
function key(u, ks) {
  if (u <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (u <= ks[i][0]) {
    const [u0, v0] = ks[i - 1], [u1, v1] = ks[i];
    const t = smooth(0, 1, (u - u0) / (u1 - u0));
    return v0 + (v1 - v0) * t;
  }
  return ks[ks.length - 1][1];
}
const side = (k) => (k === 'L' ? 1 : -1);
const other = (k) => (k === 'L' ? 'R' : 'L');

/** Position d'attente (1) : genoux fléchis, buste un peu en avant, bras prêts. */
export function ready(p = zero(), low = 0) {
  p.hipsY = -0.03 - 0.08 * low;
  p.spine[0] = 0.1 + 0.15 * low;
  p.head[0] = -0.08 - 0.1 * low;
  for (const k of ['L', 'R']) {
    p['thigh' + k] = [-0.18 - 0.25 * low, 0, side(k) * (0.06 + 0.06 * low)];
    p['shin' + k] = [0.3 + 0.45 * low, 0, 0];
    p['foot' + k] = [-0.1 - 0.15 * low, 0, 0];
    p['arm' + k] = [-0.15 - 0.15 * low, 0, side(k) * (0.12 + 0.25 * low)];
    p['fore' + k] = [-0.55 - 0.2 * low, 0, 0];
  }
  return p;
}

/** Attente active : transfert de poids, flexion et contrepoids du buste. Temps en secondes. */
export function activeReady(t, anticipation=0, lateral=0) {
  const p=ready(zero(),0.18+0.45*anticipation);
  const shift=0.65*Math.sin(t*2.8)+0.35*Math.sin(t*4.7);
  const weight=clamp(shift*0.65+lateral*0.35,-1,1);
  p.hipsY+=0.018*Math.sin(t*5.6)-0.025*anticipation;
  p.bodyPos[0]=0.035*weight;
  p.hips[2]=-0.045*weight;
  p.spine[2]=0.055*weight;
  p.spine[0]+=0.06*anticipation;
  p.head[1]=0.08*Math.sin(t*1.8);
  for(const k of ['L','R']){
    const load=side(k)*weight;
    p['thigh'+k][0]-=0.07*load;
    p['shin'+k][0]+=0.13*load;
    p['arm'+k][0]+=0.06*load;
    p['arm'+k][2]+=side(k)*0.12*anticipation;
  }
  return p;
}

/**
 * Déplacements (2 à 13) : marche, trot, course, sprint, course arrière, pas chassés, selon la vitesse et le sens par rapport au corps.
 * ph : phase du cycle (radians) ; sp : vitesse (m/s) ; fwd, lat : part de la vitesse vers l'avant et vers la gauche (-1..1) ;
 * acc : accélération dans le sens de la course (m/s²) ; bank : inclinaison en virage (radians) ; carry : avec le ballon (16).
 */
export function locomotion(ph, sp, fwd, lat, acc, bank, carry) {
  const p = ready(zero(), 0);
  const g = clamp(sp / 8.5, 0, 1);
  const jog = smooth(1.3, 3.2, sp);
  if (sp < 0.25) return p;
  const wBack = smooth(-0.3, -0.7, fwd), wSide = smooth(0.55, 0.85, Math.abs(lat)) * (1 - wBack);
  const wFwd = 1 - Math.max(wBack, wSide);
  const s = Math.sin(ph), c = Math.cos(ph);
  const q = zero();
  // Avant : marche, trot, course, sprint. La cuisse monte plus devant qu'elle ne part derrière, et de plus en plus avec la
  // vitesse ; au sprint, genou haut, talon qui remonte sous la fesse, coudes à angle droit, buste penché (fiche n° 54, point 2).
  {
    const Af = (0.28 + 0.28 * jog + 0.75 * g) * (carry ? 0.75 : 1), Ab = 0.22 + 0.28 * g;
    const th = (x) => (x > 0 ? -Af * x : -Ab * x);
    const heel = (ph2) => 0.15 + (0.2 + 0.65 * jog + 1.25 * g * g) * Math.pow(Math.max(0, Math.sin(ph2 + Math.PI * 0.3)), 1.6);
    q.thighL = [th(s) - 0.05 * g, 0, 0.03];
    q.thighR = [th(-s) - 0.05 * g, 0, -0.03];
    q.shinL = [heel(ph), 0, 0];
    q.shinR = [heel(ph + Math.PI), 0, 0];
    q.footL = [-0.3 * s * g - 0.1, 0, 0]; q.footR = [0.3 * s * g - 0.1, 0, 0];
    const Aa = (0.12 + 0.28 * jog + 0.65 * g) * (carry ? 0.7 : 1);
    q.armL = [Aa * s - 0.05, 0, 0.1 + 0.04 * g]; q.armR = [-Aa * s - 0.05, 0, -0.1 - 0.04 * g];
    const elbow = -(0.2 + 0.65 * jog + 0.7 * g); // marche : bras presque tendus ; sprint : environ 90°
    q.foreL = [elbow - 0.25 * g * Math.max(0, -s), 0, 0]; q.foreR = [elbow - 0.25 * g * Math.max(0, s), 0, 0];
    q.spine = [0.03 + 0.2 * g * g + clamp(acc * 0.035, -0.22, 0.2) + (carry ? 0.05 : 0), -0.14 * g * s, 0];
    q.hips = [0, 0.16 * g * s + 0.06 * s, 0.04 * Math.sin(ph * 2) * (0.3 + g)];
    q.head = [-q.spine[0] * 0.8 + (carry ? 0.18 : 0), 0.05 * s * g, 0];
    q.hipsY = -0.015 - 0.05 * g + (0.025 + 0.045 * g + 0.035 * jog) * Math.abs(c);
  }
  // Course arrière (12) : pas courts et rapides, buste droit, regard vers le jeu.
  const b = zero();
  {
    const A = 0.32;
    b.thighL = [A * s - 0.15, 0, 0.05]; b.thighR = [-A * s - 0.15, 0, -0.05];
    b.shinL = [0.45 + 0.4 * Math.max(0, -s), 0, 0]; b.shinR = [0.45 + 0.4 * Math.max(0, s), 0, 0];
    b.armL = [-0.2 * s - 0.1, 0, 0.2]; b.armR = [0.2 * s - 0.1, 0, -0.2];
    b.foreL = [-0.9, 0, 0]; b.foreR = [-0.9, 0, 0];
    b.spine = [0.12, 0, 0]; b.head = [-0.1, 0, 0]; b.hipsY = -0.06;
  }
  // Pas chassés (13) : jambes qui s'écartent et se rejoignent, corps bas, bras ouverts.
  const l = zero();
  {
    const direction = Math.sign(lat) || 1;
    const lead = direction > 0 ? 'L' : 'R', trail = other(lead);
    const reach = 0.12 + 0.35 * smooth(0.25, 2.8, sp);
    const swingLead = Math.max(0, s), swingTrail = Math.max(0, -s);
    l['thigh'+lead] = [-0.23 - 0.14*swingLead, 0, direction*(0.10+reach*swingLead)];
    l['thigh'+trail] = [-0.23 - 0.14*swingTrail, 0, -direction*(0.12+reach*(1-swingTrail)*0.65)];
    l['shin'+lead] = [0.38+0.55*swingLead,0,0];
    l['shin'+trail] = [0.38+0.55*swingTrail,0,0];
    l.footL = [-0.12,0,0]; l.footR = [-0.12,0,0];
    l.armL = [-0.22+0.22*s,0,0.32]; l.armR = [-0.22-0.22*s,0,-0.32];
    l.foreL = [-0.85,0,0]; l.foreR = [-0.85,0,0];
    l.spine = [0.18,0,-direction*0.09]; l.head = [-0.12,0,direction*0.05];
    l.hips = [0,0,0.06*s]; l.hipsY = -0.07+0.035*Math.abs(c);
  }
  let o = blend(p, q, smooth(0.25, 1.0, sp) * wFwd + (1 - wFwd) * 0);
  if (wBack > 0) o = blend(o, b, wBack);
  if (wSide > 0) o = blend(o, l, wSide);
  return turnBalance(o, bank);
}

/** Transfert d'appui local, jamais de roulis du personnage entier. */
export function turnBalance(p, bank) {
  const lean = clamp(bank, -.18, .18);
  p.body[2] = 0;
  p.hips[2] += lean*.25;
  p.spine[2] += lean*.55;
  p.head[2] -= lean*.35;
  p.bodyPos[0] += lean*.22;
  p.hipsY -= Math.abs(lean)*.18;
  for (const k of ['L','R']) {
    const load=Math.max(0,side(k)*lean);
    p['thigh'+k][0] -= load*.65;
    p['shin'+k][0] += load*1.3;
    p['arm'+k][2] += side(k)*Math.abs(lean)*.5;
  }
  return p;
}

/** Phase Core : gauche à 0, droite à .5. Trajectoire de cheville pendant
 * l'appui puis le retour libre. Les longueurs correspondent au rig actuel
 * (0,44 m cuisse, 0,46 m tibia), pas à une nouvelle simulation de joueur.
 */
export function timedStride(p, phase, speed, stepLength, contactShare, forward = 1) {
  const w = smooth(.25, 1.1, speed) * smooth(.30, .85, forward);
  if (!w) return p;
  const share = clamp(contactShare, .20, .72);
  const travel = clamp(2 * stepLength * share, .09, 1.08);
  const reach = travel * .5;
  const lift = .085 + .20 * smooth(1.1, 7.5, speed);
  const base = 0.92 + p.hipsY;
  for (const k of ['L', 'R']) {
    const t = (phase + (k === 'R' ? .5 : 0) + 1) % 1;
    const swing = clamp((t - share) / (1 - share), 0, 1);
    const z = t < share ? reach * (1 - 2 * t / share) : reach * (2 * smooth(0, 1, swing) - 1);
    const ankleY = .07 + Math.sin(Math.PI * swing) ** 2 * lift;
    const down = Math.max(.2, base - ankleY);
    const d = clamp(Math.hypot(z, down), .10, .895);
    const upper = Math.acos(clamp((.44 ** 2 + d*d - .46 ** 2) / (.88*d), -1, 1));
    const knee = Math.PI - Math.acos(clamp((.44 ** 2 + .46 ** 2 - d*d) / (2*.44*.46), -1, 1));
    const thigh = -Math.atan2(z, down) - upper;
    const ankle = -thigh - knee + .28 * Math.sin(Math.PI * swing);
    p['thigh'+k][0] += (thigh - p['thigh'+k][0])*w;
    p['shin'+k][0] += (knee - p['shin'+k][0])*w;
    p['foot'+k][0] += (ankle - p['foot'+k][0])*w;
  }
  return p;
}

/** Poids continu, culminant exactement à l'instant de contact du Core. */
export function gestureWeight(u, c) {
  return smooth(0, Math.max(.001, c * .55), u) *
    (1 - smooth(c + (1-c)*.42, 1, u));
}

/** Accent d'une touche de conduite réellement enregistrée, sans déplacer le ballon. */
export function carryTouch(p, elapsed, foot, lateral, forward, surface='Instep', turnAngle=0) {
  const w = smooth(-.12, 0, elapsed) * (1-smooth(0,.17,elapsed));
  if (!w) return p;
  const sign=side(foot), support=other(foot);
  if(surface==='Sole') return soleCarry(p,w,foot,lateral,forward);
  if(surface==='Inside'||surface==='Outside') return sideCarry(p,w,foot,lateral,forward,surface,turnAngle);
  const target=clamp(forward,.10,.67);
  p['thigh'+foot][0] += (-.30-.55*target-p['thigh'+foot][0])*w*.85;
  p['shin'+foot][0] += (.24-p['shin'+foot][0])*w*.85;
  p['thigh'+foot][2] += clamp(lateral*1.2,-.35,.35)*w;
  p['foot'+foot][1] += sign*.26*w;
  p['foot'+foot][0] += (-.05-p['foot'+foot][0])*w;
  p['shin'+support][0] += .10*w;
  p.hipsY -= .025*w;
  p.bodyPos[0] -= sign*.045*w;
  p['arm'+support][2] += side(support)*.22*w;
  p.spine[0] += .05*w;
  return p;
}

/** Coupe partielle : même transfert d'appui pour intérieur / extérieur et les deux pieds.
 * Le Core fournit le pied, la surface et l'angle demandé ; aucun cap ni choix de geste inventé ici.
 * Cible locale approximative (rig du lab, en mètres), pas une collision pied-ballon résolue.
 */
function sideCarry(p,w,foot,lateral,forward,surface,turnAngle) {
  const sign=side(foot), support=other(foot), inside=surface==='Inside';
  const amount=clamp(Math.abs(turnAngle)/(Math.PI/2),.22,1);
  const turn=clamp(turnAngle,-Math.PI/2,Math.PI/2);
  const set=(k,i,v)=>{p[k][i]+=(v-p[k][i])*w;};
  // Charger l'appui opposé, abaisser le bassin et orienter les segments séparément.
  p.body[2]=0;
  p.hipsY+=(-.055-.065*amount-p.hipsY)*w;
  set('bodyPos',0,-sign*(.035+.04*amount));
  set('hips',1,.12*turn);
  set('spine',1,.09*turn);
  set('thorax',1,.05*turn);
  set('spine',0,.10+.04*amount);
  set('thorax',0,.04+.02*amount);
  set('spine',2,-.06*turn);
  set('head',0,-.11);
  // Approche de la face voulue du ballon : surface interne = cheville à l'extérieur,
  // surface externe = cheville à l'intérieur. Garder le genou fléchi et orienter le pied.
  const x=clamp(lateral+sign*(inside?.085:-.085)-sign*.095-p.bodyPos[0],-.34,.34);
  const z=clamp(forward-.10,-.10,.61);
  const down=Math.max(.20,.92+p.hipsY-.09);
  const vertical=Math.hypot(down,x);
  const d=clamp(Math.hypot(z,vertical),.10,.895);
  const upper=Math.acos(clamp((.44**2+d*d-.46**2)/(.88*d),-1,1));
  const knee=Math.PI-Math.acos(clamp((.44**2+.46**2-d*d)/(2*.44*.46),-1,1));
  const thigh=-Math.atan2(z,vertical)-upper;
  const hipYaw=sign*(inside?.12:-.10);
  set('thigh'+foot,0,thigh);
  set('thigh'+foot,1,hipYaw);
  set('thigh'+foot,2,Math.atan2(x,down));
  set('shin'+foot,0,knee);
  set('foot'+foot,0,-thigh-knee+(inside?.04:.10));
  set('foot'+foot,1,sign*(inside?.62:-.42)-hipYaw-.12*turn);
  set('foot'+foot,2,sign*(inside?-.06:.12));
  // Appui court et souple ; la jambe libre retrouve le cycle de course au relâchement.
  const supportThigh=-.23-.17*amount, supportKnee=.42+.30*amount;
  set('thigh'+support,0,supportThigh);
  set('thigh'+support,2,side(support)*(.12+.08*amount));
  set('shin'+support,0,supportKnee);
  set('foot'+support,0,-supportThigh-supportKnee);
  set('foot'+support,1,.14*turn);
  set('toe'+support,0,-.10*amount);
  set('shoulder'+support,2,side(support)*.07*amount);
  set('shoulder'+foot,2,sign*.04*amount);
  set('arm'+support,2,side(support)*(.30+.13*amount));
  set('arm'+foot,2,sign*(.23+.13*amount));
  set('arm'+support,0,-.18-.12*amount);
  set('arm'+foot,0,.12+.08*amount);
  return p;
}

/** Semelle : le pied libre monte au-dessus du ballon, l'appui opposé fléchit.
 * La cible est exprimée dans le repère du joueur (m), pas une trajectoire du ballon.
 * Longueurs du rig courant, approximation à deux segments ; aucun déplacement Core.
 */
function soleCarry(p,w,foot,lateral,forward) {
  const sign=side(foot), support=other(foot);
  p.hipsY -= .075*w;
  p.bodyPos[0] -= sign*.07*w;
  const z=clamp(forward,.04,.60), down=Math.max(.20,.92+p.hipsY-.29);
  const d=clamp(Math.hypot(z,down),.10,.895);
  const upper=Math.acos(clamp((.44**2+d*d-.46**2)/(.88*d),-1,1));
  const knee=Math.PI-Math.acos(clamp((.44**2+.46**2-d*d)/(2*.44*.46),-1,1));
  const thigh=-Math.atan2(z,down)-upper;
  p['thigh'+foot][0]+=(thigh-p['thigh'+foot][0])*w;
  p['shin'+foot][0]+=(knee-p['shin'+foot][0])*w;
  p['foot'+foot][0]+=(-thigh-knee-p['foot'+foot][0])*w;
  p['thigh'+foot][2]+=(clamp(lateral*1.35,-.42,.42)-p['thigh'+foot][2])*w;
  p['shin'+support][0]+=.20*w;
  p['thigh'+support][0]-=.10*w;
  p['arm'+support][2]+=side(support)*.26*w;
  p['arm'+foot][2]+=sign*.12*w;
  p.spine[0]+=.05*w;
  p.thorax[0]+=.03*w;
  p['shoulder'+support][2]+=side(support)*.05*w;
  p['toe'+support][0]-=.09*w;
  p.head[0]-=.05*w;
  return p;
}

// ---------------------------------------------------------------- Transitions d'appuis (fiche n° 54, mouvements 6 à 10)

/**
 * Changement de direction piloté par MotionState.
 * technique : 1 = coupe latérale, 2 = pas croisé, 3 = pivot.
 * stance : 1 = pied gauche posé, 2 = pied droit posé.
 */
export function cut(p, angle, technique, phase, stance, speed) {
  const sign = Math.sign(angle);
  if (!sign) return p;
  const amount = clamp(Math.abs(angle) / Math.PI, 0.12, 1);
  const wave = Math.sin(phase * Math.PI * 2);
  const lift = Math.max(0, Math.cos(phase * Math.PI * 2));
  const planted = stance === 1 ? 'L' : stance === 2 ? 'R' : (phase < 0.5 ? 'L' : 'R');
  const free = other(planted);
  const grounded = stance === 0 || stance === 3 ? 0.55 : 1;
  const load = amount * grounded;

  // Reference footage: load the planted leg, lower pelvis, then push out.
  // Phase is supplied by Core; no independent animation clock.
  const contact = planted === 'L' ? phase : (phase + .5) % 1;
  const loadPulse = 1 - smooth(.12,.55,contact);
  const push = smooth(.12,.38,contact)*(1-smooth(.38,.65,contact));
  p.hips[1] += sign * .10 * amount * loadPulse;
  p.spine[1] += sign * .08 * amount * loadPulse;
  p.thorax[1] += sign * .04 * amount * loadPulse;
  p['shoulder'+planted][2] += side(planted)*.05*amount*loadPulse;
  p['toe'+planted][0] -= .18*amount*push;
  p.spine[2] -= sign * .07 * amount * loadPulse;
  p.hipsY -= (.045 + .065*loadPulse) * amount;
  p.bodyPos[0] += side(planted)*.045*loadPulse*amount;
  p.armL[2] += .18*amount*loadPulse;
  p.armR[2] -= .18*amount*loadPulse;
  p['arm'+planted][0] += .18*push*amount;
  p['arm'+free][0] -= .18*push*amount;

  if (technique === 3) { // Pivot : appui fléchi, pied qui tourne, jambe libre qui passe autour.
    p.thighL[0] -= 0.12 * amount; p.thighR[0] -= 0.12 * amount;
    p['thigh' + planted][0] -= 0.32 * load;
    p['shin' + planted][0] += 0.62 * load;
    p['foot' + planted][1] += sign * 0.34 * load;
    p['thigh' + free][0] -= (0.22 + 0.28 * lift) * amount;
    p['thigh' + free][1] += sign * (0.22 + 0.24 * lift) * amount;
    p['shin' + free][0] += 0.38 * lift * amount;
    p['foot' + free][1] += sign * 0.16 * amount;
    p['arm' + planted][0] -= 0.12 * amount;
    p['arm' + free][0] += 0.18 * amount;
  } else if (technique === 2) { // Pas croisé : la jambe libre traverse devant le bassin.
    p['thigh' + planted][0] -= 0.18 * load;
    p['shin' + planted][0] += 0.42 * load;
    p['foot' + planted][1] += sign * 0.12 * load;
    p['thigh' + free][0] -= 0.38 * amount * (0.65 + 0.35 * lift);
    p['thigh' + free][1] += sign * 0.42 * amount;
    p['thigh' + free][2] -= sign * 0.18 * amount;
    p['shin' + free][0] += 0.52 * amount * lift;
    p['arm' + free][0] -= 0.22 * amount;
    p['arm' + planted][0] += 0.16 * amount;
  } else { // Coupe latérale : pousser sur l'appui opposé à la nouvelle direction.
    p['thigh' + planted][0] -= 0.34 * load;
    p['shin' + planted][0] += 0.68 * load;
    p['thigh' + planted][2] -= sign * 0.22 * amount;
    p['thigh' + free][0] -= 0.26 * amount * lift;
    p['thigh' + free][2] += sign * 0.30 * amount;
    p['shin' + free][0] += 0.46 * amount * lift;
    p['arm' + planted][2] -= sign * 0.24 * amount;
    p['arm' + free][2] += sign * 0.20 * amount;
  }
  p['shin'+planted][0] = clamp(p['shin'+planted][0] - .25*push*amount, .18, 1.45);
  p.spine[0] += (.10*loadPulse+.04*push)*amount;
  p.head[0] = -.65*p.spine[0];
  return p;
}

/** Freinage : centre de gravité abaissé, appui fléchi et buste qui résiste à l'élan. */
export function braking(p, stepsLeft, intense, phase) {
  const load = intense ? 1 : 0.65;
  const plant = phase < 0.5 ? 'L' : 'R';
  const free = other(plant);
  p.hipsY -= 0.055 * load;
  p.spine[0] -= 0.16 * load;
  p.head[0] += 0.08 * load;
  p['thigh' + plant][0] -= 0.3 * load;
  p['shin' + plant][0] += 0.72 * load;
  p['foot' + plant][0] -= 0.22 * load;
  p['thigh' + free][0] += 0.12 * load;
  p['armL'][2] += 0.18 * load;
  p['armR'][2] -= 0.18 * load;
  p.spine[2] += (stepsLeft > 1 ? 0.06 : 0.12) * load;
  return p;
}

// ---------------------------------------------------------------- Gestes avec ballon

/** Frappe : passe de l'intérieur (20), passe longue et centre (21), tir (22), dégagement (25). k : pied qui frappe. */
export function kick(p, u, c, k, power, inside, volley, supportAngle = 0, approachAngle = 0) {
  const S = other(k), sk = side(k);
  const pre = c - 0.17, post = c + 0.18;
  p['thigh' + k] = [key(u, [[0, -0.05], [pre, 0.55 * power + 0.15], [c, -0.35 * power - 0.1], [post, -0.9 * power - 0.25], [1, -0.1]]),
    inside ? key(u, [[0, 0], [pre, 0.4], [c, 0.75], [1, 0.1]]) * sk : 0,
    volley ? key(u, [[0, 0], [pre, 0.8], [c, 1.25], [post, 1.1], [1, 0.1]]) * sk : (inside ? 0.12 * sk : 0)];
  p['shin' + k] = [key(u, [[0, 0.25], [pre, 1.2 * power + 0.6], [c, 0.18], [post, 0.25], [1, 0.3]]), 0, 0];
  p['foot' + k] = [key(u, [[0, 0], [c - 0.05, 0.3], [c, inside ? 0 : 0.45], [1, 0]]), inside ? 0.6 * sk : 0, 0];
  p['thigh' + S] = [key(u, [[0, -0.1], [pre, -0.25], [c, -0.15], [post, 0.05], [1, -0.1]]), 0, -0.05 * sk];
  p['shin' + S] = [key(u, [[0, 0.3], [c, 0.45], [1, 0.3]]), 0, 0];
  // Le pied d'appui est orienté vers son emplacement réel, pas posé arbitrairement à côté du ballon.
  p['thigh' + S][1] += clamp(supportAngle, -0.8, 0.8) * 0.22;
  p['foot' + S][1] += clamp(supportAngle, -0.8, 0.8) * 0.32;
  p.hips[1] += clamp(approachAngle, -1.2, 1.2) * 0.08;
  // Bras opposé ouvert et en arrière (arc tendu), puis qui revient.
  p['arm' + S] = [key(u, [[0, 0], [c, 0.25], [1, 0]]), 0, side(S) * key(u, [[0, 0.15], [pre, 0.6 + 0.6 * power], [c, 0.9 * power + 0.4], [post, 0.5], [1, 0.15]])];
  p['fore' + S] = [-0.5, 0, 0];
  p['arm' + k] = [key(u, [[0, 0], [pre, -0.35], [post, 0.3], [1, 0]]), 0, side(k) * 0.3];
  p.spine = [key(u, [[0, 0.1], [pre, -0.05 * power], [c, 0.08 - 0.1 * power], [post, 0.25], [1, 0.1]]),
    key(u, [[0, 0], [pre, -0.35 * sk * power], [c, 0], [post, 0.25 * sk], [1, 0]]), volley ? -0.35 * sk * smooth(0, c, u) : 0];
  p.head = [0.2, 0, 0];
  // Petit saut après la frappe forte (accompagnement).
  p.bodyPos[0] -= sk*.07*gestureWeight(u,c);
  p.hipsY = (power > 0.8 && !inside ? 0.06 * Math.sin(Math.PI * clamp((u - c) / 0.25, 0, 1)) : 0) - 0.04;
  return p;
}

/** Tête (24), avec saut (14) si le ballon est haut : buste cambré puis fouetté vers l'avant. */
export function header(p, u, c, jump) {
  const h = jump ? 0.42 * Math.sin(Math.PI * clamp((u - (c - 0.3)) / 0.55, 0, 1)) : 0;
  p.hipsY = h + key(u, [[0, -0.02], [c - 0.32, -0.12], [c - 0.25, 0], [1, -0.02]]);
  p.spine[0] = key(u, [[0, 0.1], [c - 0.12, -0.38], [c, 0.25], [c + 0.15, 0.4], [1, 0.1]]);
  p.neck[0] = key(u, [[0, 0], [c - 0.12, -0.3], [c, 0.25], [1, 0]]);
  p.head[0] = key(u, [[0, -0.1], [c - 0.12, -0.25], [c, 0.2], [1, -0.05]]);
  for (const k of ['L', 'R']) {
    p['arm' + k] = [key(u, [[0, 0], [c - 0.12, -1.3], [c + 0.1, -0.6], [1, 0]]), 0, side(k) * key(u, [[0, 0.1], [c, 0.7], [1, 0.1]])];
    p['fore' + k] = [-0.9, 0, 0];
    p['thigh' + k] = [jump ? key(u, [[0, -0.1], [c, k === 'L' ? -0.5 : -0.1], [1, -0.1]]) : -0.1, 0, side(k) * 0.05];
    p['shin' + k] = [jump ? key(u, [[0, 0.3], [c, 0.9], [1, 0.3]]) : 0.3, 0, 0];
  }
  return p;
}

/** Contrôle et première touche (19) : pied, cuisse, poitrine ou tête selon la hauteur du ballon. */
export function control(p, u, c, k, height, directionDelta = 0, surface = null) {
  const sk = side(k), orient = clamp(directionDelta, -1.1, 1.1);
  if (['Inside','Outside','Instep','Sole'].includes(surface) || (!surface && height < 0.45)) { // amorti du pied, intérieur, puis touche orientée
    p['thigh' + k] = [key(u, [[0, -0.1], [c - 0.1, -0.45], [c + 0.1, -0.15], [1, -0.1]]), 0.5 * sk, 0.15 * sk];
    p['shin' + k] = [key(u, [[0, 0.3], [c - 0.1, 0.45], [c, 0.3], [1, 0.3]]), 0, 0];
    p['foot' + k] = [0, 0.7 * sk * smooth(0, c, u) * (1 - smooth(c + 0.1, 1, u)) + orient * 0.3, 0];
    p['thigh' + k][1] += orient * 0.18;
    if(surface==='Outside'){ p['foot'+k][1]*=-.65; p['thigh'+k][1]*=-.5; }
    if(surface==='Sole') p['foot'+k][0]=-.35*Math.sin(Math.PI*u);
    const load=smooth(0,c,u)*(1-smooth(c,1,u));
    p.bodyPos[0]-=sk*.065*load;
    p.hipsY-=.045*load;
    p['thigh'+other(k)][0]-=.12*load;
    p['shin'+other(k)][0]+=.24*load;
    p['arm'+other(k)][2]+=side(other(k))*.35*load;
    p.spine[0] = 0.22; p.spine[1] += orient * 0.12; p.head[0] = 0.35;
  } else if (surface === 'Thigh' || (!surface && height < 1.1)) { // amorti de la cuisse
    p['thigh' + k] = [key(u, [[0, -0.1], [c - 0.12, -1.25], [c + 0.08, -0.9], [1, -0.1]]), 0, 0.05 * sk];
    p['shin' + k] = [key(u, [[0, 0.3], [c - 0.12, 1.4], [1, 0.3]]), 0, 0];
    p.spine[0] = 0.12; p.head[0] = 0.45;
    p['arm' + other(k)][2] = side(other(k)) * 0.5;
  } else { // amorti de la poitrine (ou de la tête si très haut)
    p.spine[0] = key(u, [[0, 0.1], [c - 0.1, -0.35], [c + 0.12, 0.05], [1, 0.1]]);
    p.head[0] = (surface==='Head'||height > 1.8) ? key(u, [[0, 0], [c - 0.1, -0.35], [c, 0.1], [1, 0]]) : 0.35;
    p.hipsY = -0.06;
    for (const kk of ['L', 'R']) { p['arm' + kk] = [-0.25, 0, side(kk) * 0.75]; p['fore' + kk] = [-0.6, 0, 0]; p['shin' + kk] = [0.45, 0, 0]; }
  }
  return p;
}

/** Contrôle manqué : le ballon échappe, le joueur se penche et ouvre les bras. */
export function miscontrol(p, u, c, k) {
  const w = smooth(c - 0.1, c + 0.15, u) * (1 - smooth(0.75, 1, u));
  p.spine[0] += 0.3 * w; p.head[0] += 0.35 * w;
  p['arm' + k][2] += side(k) * 0.7 * w; p['arm' + other(k)][2] += side(other(k)) * 0.5 * w;
  p['thigh' + k][0] -= 0.4 * w; p['shin' + k][0] += 0.5 * w;
  return p;
}

/** Rentrée de touche (26) : ballon derrière la tête à deux mains, corps cambré, puis lancer. */
export function throwIn(p, u, c) {
  for (const k of ['L', 'R']) {
    p['arm' + k] = [key(u, [[0, -0.5], [c - 0.25, -2.9], [c, -2.2], [c + 0.15, -1.3], [1, -0.3]]), 0, side(k) * 0.25];
    p['fore' + k] = [key(u, [[0, -0.8], [c - 0.25, -1.5], [c, -0.6], [c + 0.15, -0.15], [1, -0.4]]), 0, 0];
  }
  p.spine[0] = key(u, [[0, 0.05], [c - 0.2, -0.35], [c, 0.1], [c + 0.2, 0.35], [1, 0.1]]);
  p.head[0] = key(u, [[0, 0], [c - 0.2, -0.3], [c, 0.1], [1, 0]]);
  p.thighL = [key(u, [[0, -0.1], [c, -0.45], [1, -0.2]]), 0, 0.05]; p.shinL = [0.35, 0, 0];
  p.thighR = [0.25, 0, -0.05]; p.shinR = [0.25, 0, 0]; p.footR = [0.45, 0, 0];
  return p;
}

/** Protection du ballon (17) : de profil, appuis larges, bras écarté vers l'adversaire. */
export function shield(p, armSide) {
  p.hipsY = -0.1; p.spine = [0.25, 0, 0]; p.head = [0.15, 0, 0];
  for (const k of ['L', 'R']) { p['thigh' + k] = [-0.35, 0, side(k) * 0.22]; p['shin' + k] = [0.7, 0, 0]; }
  p['arm' + armSide] = [-0.3, 0, side(armSide) * 0.9]; p['fore' + armSide] = [-0.3, 0, 0];
  p['arm' + other(armSide)] = [-0.2, 0, side(other(armSide)) * 0.3]; p['fore' + other(armSide)] = [-0.8, 0, 0];
  return p;
}

// ---------------------------------------------------------------- Défense et duels

/** Tacle debout (29) : fente, jambe tendue vers le ballon, jambe d'appui fléchie. Aussi : aller couper une passe (28). */
export function lunge(p, u, c, k, depth = 1) {
  const S = other(k), w = smooth(0, c, u) * (1 - smooth(c + 0.25, 1, u)) * depth;
  p.hipsY = p.hipsY * (1 - w) - 0.28 * w;
  p['thigh' + k] = [-1.0 * w + p['thigh' + k][0] * (1 - w), 0, side(k) * 0.25 * w];
  p['shin' + k] = [0.15 * w + p['shin' + k][0] * (1 - w), 0, 0];
  p['foot' + k] = [0, side(k) * 0.6 * w, 0];
  p['thigh' + S] = [0.35 * w + p['thigh' + S][0] * (1 - w), 0, 0];
  p['shin' + S] = [1.25 * w + p['shin' + S][0] * (1 - w), 0, 0];
  p.spine[0] = p.spine[0] * (1 - w) + 0.42 * w;
  p['arm' + k][2] = side(k) * 0.6 * w; p['arm' + S] = [-0.6 * w, 0, side(S) * 0.4 * w];
  return p;
}

/** Joueur bousculé ou dépossédé : déséquilibre bref. */
export function stagger(p, u) {
  const w = Math.sin(Math.PI * clamp(u, 0, 1));
  p.spine[0] += -0.2 * w; p.spine[2] += 0.25 * w; p.head[0] -= 0.2 * w;
  p.armL[2] += 0.7 * w; p.armR[2] -= 0.7 * w; p.armL[0] -= 0.4 * w; p.armR[0] -= 0.4 * w;
  return p;
}

/** Chute et relevé (32) : tombe en avant, mains au sol, reste un instant, puis se relève (mains, genou, pieds). */
export function fallAndRise(p, u) {
  const down = key(u, [[0, 0], [0.18, 1], [0.62, 1], [0.92, 0]]);
  const kneel = key(u, [[0.6, 0], [0.72, 1], [0.86, 1], [0.95, 0]]);
  p.body = [1.45 * down * (1 - kneel * 0.6), 0, 0.15 * down];
  p.hipsY = -0.75 * kneel * 0;
  for (const k of ['L', 'R']) {
    p['arm' + k] = [-2.0 * down, 0, side(k) * 0.45 * down];
    p['fore' + k] = [-0.6 * down, 0, 0];
    p['thigh' + k] = [0.1 * down - (k === 'L' ? 1.2 : 0.2) * kneel, 0, 0];
    p['shin' + k] = [0.3 * down + (k === 'L' ? 1.4 : 1.8) * kneel, 0, 0];
  }
  p.spine[0] = 0.1 * down + 0.4 * kneel; p.head[0] = -0.6 * down;
  p.bodyPos = [0, -0.35 * kneel, 0];
  return p;
}

// ---------------------------------------------------------------- Gardien

/** Position de base du gardien (33) : genoux fléchis, mains devant à hauteur de taille. */
export function keeperStance(p) {
  ready(p, 0.9);
  for (const k of ['L', 'R']) { p['arm' + k] = [-0.55, 0, side(k) * 0.45]; p['fore' + k] = [-0.7, 0, 0]; }
  return p;
}

/** Plongeon (35) : d = 1 vers sa gauche, -1 vers sa droite ; level 0 bas, 1 mi-hauteur, 2 haut ; catch : le ballon reste dans les mains. */
export function dive(p, u, c, d, level, catchIt) {
  const fly = key(u, [[0, 0], [c - 0.12, 0.05], [c, 1], [c + 0.2, 1], [0.78, 1], [0.97, 0]]);
  const up = level * 0.35 * Math.sin(Math.PI * clamp((u - (c - 0.15)) / 0.35, 0, 1));
  p.body = [0.15 * fly, 0, d * (1.25 - 0.1 * level) * fly];
  p.bodyPos = [d * 0.9 * smooth(c - 0.15, c + 0.1, u) * fly, up + 0.18 * fly, 0];
  p.hipsY = key(u, [[0, -0.12], [c - 0.15, -0.22], [c, 0], [1, -0.05]]);
  const reach = catchIt ? -1.9 : -2.7;
  for (const k of ['L', 'R']) {
    p['arm' + k] = [reach * fly + -0.55 * (1 - fly), 0, side(k) * (catchIt ? 0.2 : 0.35) * fly + side(k) * 0.45 * (1 - fly)];
    p['fore' + k] = [-0.25 * fly - 0.7 * (1 - fly), 0, 0];
    p['thigh' + k] = [-0.2, 0, side(k) * 0.1];
    p['shin' + k] = [0.4, 0, 0];
  }
  // Jambe du côté du plongeon : pas de côté puis poussée (pas croisé absent chez l'élite, fiche n° 54 point 4).
  const kk = d > 0 ? 'L' : 'R';
  p['thigh' + kk][2] = side(kk) * key(u, [[0, 0.1], [c - 0.15, 0.4], [c, 0.25], [1, 0.1]]);
  p.spine[0] = 0.1; p.head[0] = -0.2;
  return p;
}

/** Se faire grand (36) : bras et jambes écartés face au tireur. */
export function makeBig(p, u) {
  const w = Math.sin(Math.PI * clamp(u, 0, 1));
  p.hipsY = -0.12 * w;
  for (const k of ['L', 'R']) { p['arm' + k] = [-0.3 * w, 0, side(k) * 1.15 * w]; p['fore' + k] = [-0.2, 0, 0]; p['thigh' + k] = [-0.15, 0, side(k) * 0.35 * w]; p['shin' + k] = [0.35, 0, 0]; }
  p.spine[0] = 0.12;
  return p;
}

/** Prise du ballon debout (37) : bras devant, mains en corbeille, ballon ramené contre la poitrine. */
export function catchBall(p, u, c) {
  for (const k of ['L', 'R']) {
    p['arm' + k] = [key(u, [[0, -0.5], [c, -1.45], [1, -0.9]]), 0, side(k) * 0.2];
    p['fore' + k] = [key(u, [[0, -0.6], [c, -0.35], [1, -1.6]]), 0, 0];
  }
  p.spine[0] = key(u, [[0, 0.12], [c, 0.3], [1, 0.15]]); p.hipsY = -0.06;
  return p;
}

/** Ballon tenu dans les mains contre la poitrine. */
export function holdBall(p) {
  for (const k of ['L', 'R']) { p['arm' + k] = [-0.9, 0, side(k) * 0.15]; p['fore' + k] = [-1.6, 0, 0]; }
  return p;
}

/** Relance à la main (38) : lancer par-dessus l'épaule (bras droit). */
export function handThrow(p, u, c) {
  p.armR = [key(u, [[0, -0.9], [c - 0.2, 0.7], [c, -2.6], [c + 0.2, -1.2], [1, -0.2]]), 0, -0.3];
  p.foreR = [key(u, [[0, -1.5], [c - 0.2, -1.2], [c, -0.1], [1, -0.4]]), 0, 0];
  p.armL = [key(u, [[0, -0.9], [c - 0.2, -1.4], [c, -0.3], [1, 0]]), 0, 0.3];
  p.spine = [key(u, [[0, 0.1], [c - 0.2, -0.1], [c + 0.15, 0.3], [1, 0.1]]), key(u, [[0, 0], [c - 0.2, -0.6], [c + 0.15, 0.35], [1, 0]]), 0];
  p.thighL = [key(u, [[0, -0.1], [c, -0.5], [1, -0.1]]), 0, 0.05]; p.shinL = [0.3, 0, 0];
  return p;
}

/** Feinte de corps (18) : le haut du corps part d'un côté (épaule, tête, jambe en fente), puis le joueur repart de l'autre. */
export function feint(p, u, c, d = 1) {
  const w = key(u, [[0, 0], [c, 1], [c + 0.2, -0.6], [1, 0]]);
  p.spine[2] += -0.35 * d * w; p.spine[1] += 0.3 * d * w; p.head[2] += -0.2 * d * w;
  const k = d > 0 ? 'L' : 'R';
  p['thigh' + k][2] += side(k) * 0.35 * Math.max(0, w); p['shin' + k][0] += 0.3 * Math.max(0, w);
  p.hipsY -= 0.06 * Math.abs(w);
  return p;
}

/** Réception en rotation : regard, épaules, transfert d'appui et pied libre.
 * angle = direction du ballon relativement au bassin ; phase 0..1, contact à .65.
 */
export function turningReceive(t, phase, angle, foot) {
  const u=clamp(phase,0,1), k=foot, support=other(k), sign=side(k);
  const turn=clamp(angle,-1.65,1.65);
  const w=smooth(0,.28,u)*(1-smooth(.72,1,u));
  const lift=smooth(.18,.55,u)*(1-smooth(.65,.96,u));
  const p=activeReady(t,w,0);
  p.head[1]=turn*.55*w;
  p.spine[1]=turn*.34*w;
  p.hips[1]=turn*.16*w;
  p.bodyPos[0]=-sign*.075*w;
  p.hipsY-=.055*w;
  p.spine[2]=-sign*.13*w;
  p['thigh'+support][0]-=.15*w;
  p['shin'+support][0]+=.25*w;
  p['thigh'+k][0]-=.42*lift;
  p['thigh'+k][1]=turn*.45*lift+sign*.25*lift;
  p['thigh'+k][2]+=sign*.28*lift;
  p['shin'+k][0]+=.48*lift;
  p['foot'+k][1]=turn*.35*lift+sign*.45*lift;
  p['arm'+support][2]+=side(support)*.45*w;
  p['arm'+k][0]-=.28*w;
  return p;
}

/** Petits appuis alternés sur place, sans déplacement du centre du joueur. */
export function waitingSteps(t, anticipation=0, lateral=0) {
  const p=activeReady(t,anticipation,lateral);
  const phase=t*9;
  const activity=.35+.65*smooth(-.25,.65,Math.sin(t*1.4));
  for(const k of ['L','R']){
    const s=side(k), swing=Math.max(0,Math.sin(phase)*s)*activity;
    p['thigh'+k][0]-=.19*swing;
    p['shin'+k][0]+=.42*swing;
    p['foot'+k][0]-=.13*swing;
    p['arm'+k][0]+=.16*Math.sin(phase)*s*activity;
    p['fore'+k][0]-=.12*swing;
  }
  p.hipsY+=.018*Math.abs(Math.sin(phase))*activity;
  return p;
}

