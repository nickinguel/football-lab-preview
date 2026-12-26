// Personnages légers aux proportions humaines : un squelette de pivots (hanches, buste, cou, tête, bras, jambes)
// habillé de formes simples (cylindres effilés, sphères aplaties). Quatre types de joueurs : peau claire, peau noire,
// peau métisse, type asiatique, chacun avec ses coiffures. Le personnage regarde vers +Z dans son repère.
import * as THREE from '../vendor/three.module.min.js';

export const LOOKS = [
  { id: 'clair', label: 'Peau claire', skins: [0xf1c7a5, 0xe8b590], hairs: ['degrade', 'court', 'raie'], hairColors: [0x6b4a2b, 0xb08a4a, 0x3a2a1c] },
  { id: 'noir', label: 'Peau noire', skins: [0x5a3825, 0x6e4530], hairs: ['crepu', 'tresses', 'rase'], hairColors: [0x161210, 0x1e1712] },
  { id: 'metis', label: 'Peau métisse', skins: [0xb07850, 0xc08a60], hairs: ['boucles', 'chignon', 'crepu'], hairColors: [0x2a1d14, 0x4a3020, 0x8a6a40] },
  { id: 'asiatique', label: 'Type asiatique', skins: [0xe9c39a, 0xdcb088], hairs: ['frange', 'raie', 'court'], hairColors: [0x0e0d0c, 0x1c1814] },
];

const geoCache = new Map();
function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}
const matCache = new Map();
function mat(color, rough = 0.8) {
  const k = color + ':' + rough;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }));
  return matCache.get(k);
}

// Segment effilé dont le haut est au pivot et qui descend de len.
function limb(rTop, rBot, len, seg = 9) {
  return geo(`limb${rTop}:${rBot}:${len}`, () => {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, seg, 1);
    g.translate(0, -len / 2, 0);
    return g;
  });
}
function ball(r, sx = 1, sy = 1, sz = 1, seg = 10) {
  return geo(`ball${r}:${sx}:${sy}:${sz}`, () => {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 3));
    g.scale(sx, sy, sz);
    return g;
  });
}

// Buste : profil tourné (taille plus fine que la poitrine), aplati d'avant en arrière.
function torsoGeo() {
  return geo('torso', () => {
    const pts = [[0.0, 0], [0.145, 0.0], [0.15, 0.08], [0.165, 0.2], [0.19, 0.33], [0.2, 0.42], [0.17, 0.48], [0.07, 0.52], [0, 0.52]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, 12);
    g.scale(1, 1, 0.62);
    return g;
  });
}
function pelvisGeo() {
  return geo('pelvis', () => {
    const pts = [[0, -0.16], [0.13, -0.15], [0.17, -0.08], [0.165, 0.04], [0.15, 0.1], [0, 0.1]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, 12);
    g.scale(1, 1, 0.7);
    return g;
  });
}
function bootGeo() {
  return geo('boot', () => {
    const g = new THREE.BoxGeometry(0.095, 0.07, 0.27, 1, 1, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // pointe arrondie et plus basse
      const z = p.getZ(i);
      if (z > 0.1) { p.setX(i, p.getX(i) * 0.75); if (p.getY(i) > 0) p.setY(i, p.getY(i) * 0.4); }
    }
    g.computeVertexNormals();
    g.translate(0, -0.035, 0.07);
    return g;
  });
}

function addHair(head, style, color) {
  const m = mat(color, 0.95);
  const add = (g, x = 0, y = 0, z = 0, rx = 0) => { const h = new THREE.Mesh(g, m); h.position.set(x, y, z); h.rotation.x = rx; head.add(h); return h; };
  switch (style) {
    case 'degrade': // dessus plus fourni, côtés courts
      add(ball(0.104, 1.0, 0.62, 1.05), 0, 0.055, -0.005);
      break;
    case 'court':
      add(ball(0.11, 0.98, 0.7, 1.02), 0, 0.035, -0.008);
      break;
    case 'raie': // cheveux plus longs sur le dessus, rabattus sur le côté
      add(ball(0.112, 1.0, 0.72, 1.04), 0, 0.04, -0.004);
      add(ball(0.06, 1.4, 0.5, 1.2), 0.035, 0.1, 0.03);
      break;
    case 'crepu': // volume court et rond
      add(ball(0.124, 1.0, 0.82, 1.05), 0, 0.045, -0.01);
      break;
    case 'tresses': // tresses plaquées vers l'arrière
      add(ball(0.11, 1.0, 0.7, 1.02), 0, 0.035, -0.01);
      for (let i = -2; i <= 2; i++) add(limb(0.012, 0.01, 0.13, 5), i * 0.03, 0.02, -0.09, -0.5);
      break;
    case 'rase':
      add(ball(0.108, 0.99, 0.6, 1.0), 0, 0.02, -0.006);
      break;
    case 'boucles': // boucles volumineuses sur le dessus
      add(ball(0.12, 1.02, 0.78, 1.05), 0, 0.05, -0.01);
      for (const [x, y, z] of [[0.06, 0.11, 0.04], [-0.06, 0.11, 0.03], [0, 0.13, -0.02], [0.07, 0.08, -0.06], [-0.07, 0.08, -0.06]]) add(ball(0.045), x, y, z);
      break;
    case 'chignon': // cheveux attachés en petit chignon
      add(ball(0.11, 1.0, 0.72, 1.02), 0, 0.035, -0.008);
      add(ball(0.045), 0, 0.12, -0.07);
      break;
    case 'frange': // cheveux raides avec frange
      add(ball(0.113, 1.0, 0.75, 1.04), 0, 0.03, -0.006);
      add(ball(0.07, 1.6, 0.35, 0.6), 0, 0.075, 0.075);
      break;
  }
}

function numberTexture(num, ink) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = ink; g.font = 'bold 46px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 32, 36);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Construit un joueur. kit : { shirt, shorts, socks, ink }. look : élément de LOOKS ; variant choisit peau et coiffure.
 * Rend { root, j } : root à placer sur le terrain ; j les pivots à orienter (rotations en radians).
 */
export function buildPlayer(look, variant, kit, number, heightM) {
  const s = heightM / 1.83;
  const skin = mat(look.skins[variant % look.skins.length], 0.7);
  const hairStyle = look.hairs[variant % look.hairs.length];
  const hairColor = look.hairColors[(variant >> 1) % look.hairColors.length];
  const shirt = mat(kit.shirt, 0.85), shorts = mat(kit.shorts, 0.85), socks = mat(kit.socks, 0.9), boots = mat(0x111111, 0.5);

  const root = new THREE.Group();
  const body = new THREE.Group(); // tout le corps : pour les chutes et plongeons
  body.scale.setScalar(s);
  root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.98; body.add(hips);
  hips.add(new THREE.Mesh(pelvisGeo(), shorts));
  const spine = new THREE.Group(); spine.position.y = 0.08; hips.add(spine);
  spine.add(new THREE.Mesh(torsoGeo(), shirt));
  const back = new THREE.Mesh(geo('backplate', () => new THREE.PlaneGeometry(0.24, 0.24)), new THREE.MeshBasicMaterial({ map: numberTexture(number, kit.ink), transparent: true }));
  back.position.set(0, 0.29, -0.124); back.rotation.y = Math.PI; spine.add(back);
  const neck = new THREE.Group(); neck.position.y = 0.5; spine.add(neck);
  // (add renvoie le parent : la pièce du cou est placée à part, sinon c'est le cou entier qui descendait dans le buste)
  const neckMesh = new THREE.Mesh(limb(0.05, 0.058, 0.11), skin); neckMesh.position.y = 0.1; neck.add(neckMesh);
  const head = new THREE.Group(); head.position.y = 0.1; neck.add(head);
  const skull = new THREE.Mesh(ball(0.1, 0.9, 1.12, 1.0, 12), skin); skull.position.y = 0.1; head.add(skull);
  const face = new THREE.Group(); face.position.y = 0.1; head.add(face);
  const jaw = new THREE.Mesh(ball(0.07, 1.0, 0.8, 0.9), skin); jaw.position.set(0, -0.06, 0.03); face.add(jaw);
  const nose = new THREE.Mesh(geo('nose', () => new THREE.ConeGeometry(0.016, 0.04, 4)), skin); nose.position.set(0, 0.0, 0.1); nose.rotation.x = Math.PI / 2 - 0.3; face.add(nose);
  for (const x of [-0.035, 0.035]) {
    const e = new THREE.Mesh(ball(0.011, 1, 0.8, 0.6, 6), mat(0x1a1410, 0.4)); e.position.set(x, 0.025, 0.088); face.add(e);
    const ear = new THREE.Mesh(ball(0.022, 0.5, 1.1, 0.8, 6), skin); ear.position.set(x * 2.6, 0.0, 0.0); face.add(ear);
  }
  const hairHolder = new THREE.Group(); hairHolder.position.y = 0.1; head.add(hairHolder);
  addHair(hairHolder, hairStyle, hairColor);

  const j = { root, body, hips, spine, neck, head };
  for (const side of [-1, 1]) {
    const k = side > 0 ? 'L' : 'R'; // le joueur regarde vers +Z : sa gauche est en +X
    // Bras : épaule, manche courte, avant-bras, main.
    const sh = new THREE.Group(); sh.position.set(side * 0.205, 0.43, 0); spine.add(sh);
    sh.add(new THREE.Mesh(ball(0.065, 1, 1, 1, 8), shirt));
    const upper = new THREE.Group(); sh.add(upper);
    upper.add(new THREE.Mesh(limb(0.066, 0.058, 0.13), shirt));
    upper.add(new THREE.Mesh(limb(0.05, 0.042, 0.29), skin));
    const fore = new THREE.Group(); fore.position.y = -0.29; upper.add(fore);
    fore.add(new THREE.Mesh(ball(0.043, 1, 1, 1, 7), skin));
    fore.add(new THREE.Mesh(limb(0.042, 0.032, 0.26), skin));
    const hand = new THREE.Mesh(ball(0.042, 0.7, 1.25, 1.0, 7), skin); hand.position.y = -0.3; fore.add(hand);
    // Jambe : cuisse (short), genou, tibia (chaussette), chaussure.
    const thigh = new THREE.Group(); thigh.position.set(side * 0.095, -0.06, 0); hips.add(thigh);
    thigh.add(new THREE.Mesh(limb(0.1, 0.085, 0.2), shorts));
    thigh.add(new THREE.Mesh(limb(0.085, 0.058, 0.44), skin));
    const shin = new THREE.Group(); shin.position.y = -0.44; thigh.add(shin);
    shin.add(new THREE.Mesh(ball(0.058, 1, 1, 1, 7), skin));
    shin.add(new THREE.Mesh(geo('calf', () => { const g = new THREE.SphereGeometry(0.06, 8, 6); g.scale(0.9, 2.0, 1.0); g.translate(0, -0.15, -0.012); return g; }), socks));
    shin.add(new THREE.Mesh(limb(0.056, 0.04, 0.44), socks));
    const foot = new THREE.Group(); foot.position.y = -0.46; shin.add(foot);
    foot.add(new THREE.Mesh(bootGeo(), boots));
    j['shoulder' + k] = sh; j['arm' + k] = upper; j['fore' + k] = fore; j['thigh' + k] = thigh; j['shin' + k] = shin; j['foot' + k] = foot;
  }
  // Ombre au sol (disque sombre), pour lire la position sans ombres coûteuses.
  const shadow = new THREE.Mesh(geo('shadow', () => { const g = new THREE.CircleGeometry(0.42, 16); g.rotateX(-Math.PI / 2); return g; }),
    geo('shadowMat', () => new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })));
  shadow.position.y = 0.02; root.add(shadow);
  j.shadow = shadow;
  return j;
}

export const JOINTS = ['hips', 'spine', 'neck', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'shoulderL', 'shoulderR', 'body'];
