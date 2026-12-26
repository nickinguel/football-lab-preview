// Les 39 mouvements de la fiche Notion n° 54 (« Mouvements des joueurs à animer », inventaire de Claude du 25/12/2026)
// et leur état dans cette visionneuse. compte : gestes comptés dans le match (voir buildGestures dans main.js).
// État : « animé », « approché » (montré, mais pas comme dans la fiche), « manquant » (pas montré).
export const CATALOGUE = [
  { n: 1, court: "Position d'attente", nom: "Position d'attente", etat: 'animé' },
  { n: 2, court: "Marche", nom: 'Marche', etat: 'animé' },
  { n: 3, court: "Trot", nom: 'Trot', etat: 'animé' },
  { n: 4, court: "Course", nom: 'Course', etat: 'animé' },
  { n: 5, court: "Sprint", nom: 'Sprint', etat: 'animé' },
  { n: 6, court: "Départ", nom: 'Départ et accélération', etat: 'approché', note: "Buste penché à l'accélération ; pas de premiers appuis courts, ni de départ de côté ou de dos." },
  { n: 7, court: "Freinage", nom: 'Freinage et arrêt', etat: 'approché', note: "Buste en arrière au freinage ; pas de pas de freinage visibles." },
  { n: 8, court: "Changement de direction", nom: 'Changement de direction faible (≤ 45°)', etat: 'approché', note: 'Le corps tourne au rythme du moteur ; pas de pas d\'appui dédié.' },
  { n: 9, court: "Changement de direction", nom: 'Changement de direction moyen (60 à 135°)', etat: 'approché', note: "Pas d'avant-dernier pas de freinage ni de coupe latérale : le moteur ne les distingue pas." },
  { n: 10, court: "Demi-tour", nom: 'Demi-tour (pivot)', etat: 'approché', note: 'Pas de pivot sur un pied : le corps tourne sur place.' },
  { n: 11, court: "Course courbe", nom: 'Course courbe', etat: 'animé', note: 'Corps incliné vers l\'intérieur du virage.' },
  { n: 12, court: "Course arrière", nom: 'Course arrière', etat: 'animé' },
  { n: 13, court: "Pas chassés", nom: 'Pas chassés', etat: 'animé' },
  { n: 14, court: "Saut", nom: 'Saut et réception', etat: 'approché', note: "Montré pour les têtes sur ballon haut ; le moteur n'a pas de saut." },
  { n: 15, court: "Regard", nom: 'Regard autour de soi', etat: 'animé', note: 'Balayage de la tête loin du ballon, tête vers le ballon sinon.' },
  { n: 16, court: "Conduite de balle", nom: 'Conduite de balle', etat: 'animé' },
  { n: 17, court: "Protection du ballon", nom: 'Protection du ballon', etat: 'animé' },
  { n: 18, court: "Feinte de corps", nom: 'Feintes', etat: 'approché', note: 'Une seule feinte de corps générique ; le moteur ne transmet pas le type de feinte au rendu.', compte: ['feint'] },
  { n: 19, court: "Contrôle", nom: 'Contrôle et première touche', etat: 'animé', note: 'Pied, cuisse, poitrine ou tête selon la hauteur du ballon.', compte: ['control', 'miscontrol'] },
  { n: 20, court: "Passe de l'intérieur", nom: "Passe de l'intérieur du pied", etat: 'animé', compte: ['pass'] },
  { n: 21, court: "Passe longue", nom: 'Passe longue et centre', etat: 'animé', compte: ['long'] },
  { n: 22, court: "Tir du cou-de-pied", nom: 'Frappe du cou-de-pied (tir)', etat: 'animé', compte: ['shot'] },
  { n: 23, court: "Volée", nom: 'Volée et tir en première intention', etat: 'approché', note: 'Volée montrée si le ballon est en l\'air ; le moteur ne transmet pas la variante.' },
  { n: 24, court: "Tête", nom: 'Tête', etat: 'animé', compte: ['header'] },
  { n: 25, court: "Dégagement", nom: 'Dégagement', etat: 'animé', compte: ['clear'] },
  { n: 26, court: "Rentrée de touche", nom: 'Rentrée de touche', etat: 'animé', compte: ['throwin'] },
  { n: 27, court: "Contenir le porteur", nom: 'Contenir le porteur', etat: 'animé' },
  { n: 28, court: "Coupe la passe", nom: 'Couper une passe, chercher un ballon libre', etat: 'animé', compte: ['lunge'] },
  { n: 29, court: "Tacle debout", nom: 'Tacle debout', etat: 'animé', compte: ['tackle'] },
  { n: 30, court: "Tacle glissé", nom: 'Tacle glissé', etat: 'manquant', note: "Absent du moteur (lacune 14.19 de 04.14)." },
  { n: 31, court: "Contact d'épaule", nom: "Contact d'épaule et poussée", etat: 'manquant', note: 'Absent du moteur, hors séparation des corps.' },
  { n: 32, court: "Chute et relevé", nom: 'Chute et relevé', etat: 'animé', note: 'Après une faute subie ; déséquilibre après un tacle.', compte: ['fall', 'stagger'] },
  { n: 33, court: "Position du gardien", nom: 'Gardien : position de base', etat: 'animé' },
  { n: 34, court: "Pas chassés du gardien", nom: 'Gardien : déplacement latéral', etat: 'animé' },
  { n: 35, court: "Plongeon", nom: 'Gardien : plongeon (bas, mi-hauteur, haut)', etat: 'animé', compte: ['dive'] },
  { n: 36, court: "Se fait grand", nom: 'Gardien : se faire grand', etat: 'animé', compte: ['big'] },
  { n: 37, court: "Prise du ballon", nom: 'Gardien : prise du ballon, poings', etat: 'animé', compte: ['catch'] },
  { n: 38, court: "Relance à la main", nom: 'Gardien : relance (main ou pied)', etat: 'animé', compte: ['handthrow'] },
  { n: 39, court: "Tenir", nom: 'Tenir un adversaire ou être tenu', etat: 'manquant', note: 'Absent du moteur.' },
];

// Répartition réelle du temps de mouvement en Premier League, d'après la fiche n° 54 (source Claude-M05 de la collecte).
// Attention : le réel compte le temps de « mouvement volontaire » avec ses propres définitions ; la visionneuse compte le temps
// de jeu effectif avec des seuils de vitesse simples. La comparaison donne un ordre de grandeur, pas une mesure exacte.
export const REFERENCE_DEPLACEMENTS = {
  rows: [
    { key: 'arret', nom: 'Arrêt (< 0,3 m/s)', reel: '5 %' },
    { key: 'marche', nom: 'Marche (< 2 m/s)', reel: '14 %' },
    { key: 'trot', nom: 'Trot (2 à 4 m/s)', reel: '28 %' },
    { key: 'course', nom: 'Course (4 à 5,5 m/s)', reel: '11 % (course)' },
    { key: 'rapide', nom: 'Course rapide (5,5 à 7 m/s)', reel: '' },
    { key: 'sprint', nom: 'Sprint (> 7 m/s)', reel: '5 %' },
    { key: 'arriere', nom: 'Course arrière', reel: '7 % du temps à reculer' },
    { key: 'cote', nom: 'Pas chassés (de côté, < 4 m/s)', reel: '9 %' },
  ],
  note: "* Réel : Premier League, fiche Notion n° 54 (source Claude-M05). Le réel compte aussi 10 % de sautillements et 18 % d'autres mouvements, que le moteur ne produit pas. Définitions différentes : ordre de grandeur seulement.",
};
