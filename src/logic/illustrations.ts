// Illustrationer af planens øvelser og mobilitetspunkter som tændstiksmænd. Hver øvelse er to
// stillinger (start og slut); figuren bevæger sig frem og tilbage mellem dem. Set fra siden,
// figuren vender mod højre. Gulvet er y = 150, lærredet 200 × 160.
import type { Angles, Joint, Point, Pose } from './figure';

/** Udstyr. Faste ting har koordinater; ting i hænderne følger et led. */
export type Prop =
  | { kind: 'barbell'; at?: Joint }
  | { kind: 'dumbbell'; hands?: 'begge' | 'naer' }
  | { kind: 'plate'; at: Joint }
  | { kind: 'bench'; x: number; y: number; w: number; h: number }
  | { kind: 'incline'; from: Point; to: Point }
  | { kind: 'wall'; x: number }
  | { kind: 'bar'; at: Point }
  | { kind: 'ball'; at: Joint; dx?: number; dy?: number; r: number; front?: boolean }
  | { kind: 'cable'; from: Point; to: Joint }
  | { kind: 'band'; a: Joint; b: Joint }
  | { kind: 'pad'; at: Joint }
  | { kind: 'press'; at: Joint; dx?: number };

export interface Illustration {
  from: Pose;
  to: Pose;
  props?: Prop[];
  /** Sekunder for en hel bevægelse frem og tilbage. */
  seconds?: number;
}

// Afslappet stående stilling; øvelserne ændrer kun det, de bruger.
const STAND: Angles = { torso: 180, uaN: 6, laN: 2, uaF: -6, laF: -2, thN: 3, shN: -2, thF: -3, shF: 2 };
const FOOT: Point = [100, 147];

const pose = (anchor: Joint, at: Point, angles: Partial<Pose>, base: Angles = STAND): Pose => ({ ...base, ...angles, anchor, at });
const standing = (angles: Partial<Pose>) => pose('ankleN', FOOT, angles);

// Liggende på ryggen med bøjede knæ (glute bridge, adduktorklem): skuldrene i gulvet.
const SUPINE: Angles = { torso: -96, head: 0, uaN: 100, laN: 95, uaF: 100, laF: 95, thN: 125, shN: 25, thF: 125, shF: 25 };

const curl: Illustration = {
  from: standing({ uaN: 2, laN: 4, uaF: 2, laF: 4 }),
  to: standing({ uaN: 10, laN: 138, uaF: 10, laF: 138 }),
  props: [{ kind: 'dumbbell' }],
  seconds: 2.4,
};

const calfRaise = (single: boolean): Illustration => ({
  from: pose('toeN', [114, 131], { ftN: 112, ftF: single ? 60 : 112, thF: single ? -12 : -2, shF: single ? -85 : 2 }),
  to: pose('toeN', [114, 131], { ftN: 62, ftF: single ? 60 : 62, thF: single ? -12 : -2, shF: single ? -85 : 2 }),
  props: [{ kind: 'bench', x: 106, y: 134, w: 44, h: 16 }, ...(single ? [{ kind: 'dumbbell', hands: 'naer' } as Prop] : [])],
  seconds: 3,
});

// Foden ca. 10 cm fra væggen, hælen i gulvet; knæet skubbes frem, til det rører væggen. Hænderne støtter på væggen.
const kneeToWall = (deep: boolean): Illustration => {
  const base = { torso: 172, uaN: 60, laN: 85, uaF: 60, laF: 85, thF: -20, shF: -40, ftF: 62 };
  return {
    from: pose('ankleN', [138, 147], { ...base, thN: deep ? 62 : 50, shN: 0, pins: { armN: [155, 70], armF: [155, 70], legF: [deep ? 76 : 79, 143] } }),
    to: pose('ankleN', [138, 147], { ...base, thN: deep ? 74 : 55, shN: -32, pins: { armN: [155, 74], armF: [155, 74], legF: [deep ? 76 : 79, 143] } }),
    props: [{ kind: 'wall', x: 160 }],
    seconds: 3,
  };
};

// Siddende 90/90 set fra siden: det bageste ben er nærmest (låret mod den, der kigger, skinnebenet bagud i gulvet),
// det forreste lår peger frem, og skinnebenet går på tværs.
const NINETY = { thN: 40, shN: -90, ftN: -90, thF: 86, shF: -75, ftF: -80, short: { thN: 0.25, shF: 0.3 } } satisfies Partial<Pose>;

// Samme stilling, hvor det er det forreste ben, der arbejder, så det er det, der tegnes tydeligt.
const NINETY_FRONT = { uaN: -30, laN: -10, uaF: -30, laF: -10, thN: 84, shN: -68, ftN: -88, thF: 40, shF: -90, ftF: -90, short: { thF: 0.25, shN: 0.35 } } satisfies Partial<Pose>;

// Benene lige bag hinanden, så begge fødder bliver i gulvet, når knæene bøjes.
const TOGETHER: Partial<Angles> = { thN: 2, shN: -2, thF: 2, shF: -2 };

// Siddende med hænderne i gulvet bag kroppen, set forfra.
const HANDS_BEHIND = { uaN: 50, laN: 20, uaF: -50, laF: -20, pins: { armN: [126, 136], armF: [74, 136] } } satisfies Partial<Pose>;

// Hænderne samlet foran brystet, set forfra.
const CLASPED: Partial<Angles> = { uaN: 42, laN: -125, uaF: -42, laF: 125 };

// Liggende med armene ud til siden (mod og væk fra den, der kigger).
const ARMS_OUT = { uaN: 50, laN: 60, uaF: 130, laF: 120, short: { uaN: 0.3, laN: 0.3, uaF: 0.3, laF: 0.3 } } satisfies Partial<Pose>;

export const ILLUSTRATIONS: Record<string, Illustration> = {
  // ─── Ben og hofte ─────────────────────────────────────────────────────────
  rdl: {
    from: standing({ uaN: 4, laN: 4, uaF: 4, laF: 4 }),
    to: standing({ torso: 100, thN: 16, shN: -4, thF: 16, shF: -4, uaN: 0, laN: 0, uaF: 0, laF: 0 }),
    props: [{ kind: 'barbell' }],
    seconds: 3.2,
  },
  'enbens-rdl': {
    from: standing({ uaN: 2, laN: 2, uaF: 2, laF: 2, thF: -6, shF: -14 }),
    to: standing({ torso: 100, thN: 14, shN: -4, thF: -78, shF: -80, ftF: 0, uaN: 0, laN: 0, uaF: 0, laF: 0 }),
    props: [{ kind: 'dumbbell' }],
    seconds: 3.2,
  },
  // Bageste vrist bliver på bænken, mens det forreste ben bærer ned og op.
  'bulgarian-split-squat': {
    from: pose('ankleN', [124, 147], { torso: 176, thN: 20, shN: 0, thF: -24, shF: -112, ftF: -90, uaN: 0, laN: 0, uaF: 0, laF: 0, pins: { legF: [56, 112] } }),
    to: pose('ankleN', [124, 147], { torso: 164, thN: 80, shN: -8, thF: 0, shF: -108, ftF: -90, uaN: 0, laN: 0, uaF: 0, laF: 0 }),
    props: [{ kind: 'bench', x: 18, y: 116, w: 48, h: 34 }, { kind: 'dumbbell' }],
    seconds: 3,
  },
  'step-down': {
    from: pose('ankleN', [92, 131], { thF: 14, shF: 6, uaN: 40, laN: 70, uaF: 40, laF: 70, pins: { legF: [112, 128] } }),
    to: pose('ankleN', [92, 131], { torso: 158, thN: 84, shN: -28, thF: 60, shF: 12, ftF: 110, uaN: 70, laN: 85, uaF: 70, laF: 85, pins: { legF: [124, 143] } }),
    props: [{ kind: 'bench', x: 62, y: 134, w: 44, h: 16 }],
    seconds: 3,
  },
  // På ét ben med hånden på en stol. Bækkenet drejes åbent: den frie arm går op, og den bageste fod peger ud til siden.
  'hip-airplane': {
    from: standing({ torso: 102, thN: 12, shN: -4, thF: -80, shF: -82, ftF: 0, uaN: 10, laN: 10, uaF: 10, laF: 10, pins: { armN: [136, 118] } }),
    to: standing({ torso: 102, thN: 12, shN: -4, thF: -80, shF: -82, ftF: -75, uaN: 10, laN: 10, uaF: 170, laF: 175, pins: { armN: [136, 118] } }),
    props: [{ kind: 'bench', x: 122, y: 122, w: 30, h: 28 }],
    seconds: 6,
  },
  'hofteflexor-march': {
    from: standing({ uaN: 20, laN: 30, uaF: -20, laF: -10 }),
    to: standing({ thF: 88, shF: 2, ftF: 92, uaN: -20, laN: -10, uaF: 20, laF: 30 }),
    props: [{ kind: 'band', a: 'ankleN', b: 'ankleF' }],
    seconds: 2.4,
  },
  adduktorklem: {
    from: pose('hip', [100, 141], { ...SUPINE, pins: { legN: [138, 147], legF: [138, 147] } }),
    to: pose('hip', [100, 141], { ...SUPINE, pins: { legN: [136, 147], legF: [136, 147] } }),
    props: [{ kind: 'ball', at: 'kneeN', dy: 1, r: 6, front: true }],
    seconds: 2.4,
  },
  // Kort vægtarm: det øverste knæ og skinneben ligger på bænken, det nederste ben hænger frit under. Hoften løftes til lige linje.
  'copenhagen-plank': {
    from: pose('elbowN', [44, 146], { torso: -99, head: 4, uaN: 0, laN: 90, uaF: 150, laF: 150, thN: 110, shN: 90, ftN: 120, thF: 76, shF: -86, ftF: -86 }),
    to: pose('elbowN', [44, 146], { torso: -87, head: -2, uaN: 0, laN: 90, uaF: 150, laF: 150, thN: 96.5, shN: 90, ftN: 120, thF: 68, shF: -80, ftF: -80 }),
    props: [{ kind: 'bench', x: 104, y: 123, w: 56, h: 8 }, { kind: 'bench', x: 146, y: 131, w: 7, h: 19 }],
    seconds: 3,
  },
  'nordic-hamstring-curl': {
    from: pose('kneeN', [118, 144], { torso: 180, thN: 0, shN: -90, ftN: 180, thF: 0, shF: -90, ftF: 180, uaN: 30, laN: 150, uaF: 30, laF: 150 }),
    to: pose('kneeN', [118, 144], { torso: 128, thN: -52, shN: -90, ftN: 180, thF: -52, shF: -90, ftF: 180, uaN: 105, laN: 100, uaF: 105, laF: 100 }),
    props: [{ kind: 'pad', at: 'ankleN' }],
    seconds: 3.6,
  },
  'glideskinne-leg-curl': {
    from: pose('shoulder', [50, 139], { torso: -66, head: -24, uaN: 78, laN: 90, uaF: 78, laF: 90, thN: 90, shN: 67, ftN: 160, thF: 90, shF: 67, ftF: 160, pins: { legN: [142, 143], legF: [142, 143] } }),
    to: pose('shoulder', [50, 139], { torso: -62, head: -28, uaN: 78, laN: 90, uaF: 78, laF: 90, thN: 110, shN: 8, ftN: 110, thF: 110, shF: 8, ftF: 110, pins: { legN: [110, 143], legF: [110, 143] } }),
    props: [{ kind: 'pad', at: 'ankleN' }],
    seconds: 3,
  },
  'hip-thrust': {
    from: pose('shoulder', [64, 112], { torso: -128, head: -25, thN: 130, shN: 20, thF: 130, shF: 20, uaN: 100, laN: 60, uaF: 100, laF: 60, pins: { legN: [132, 147], legF: [132, 147] } }),
    to: pose('shoulder', [64, 112], { torso: -92, head: -40, thN: 90, shN: 0, thF: 90, shF: 0, uaN: 120, laN: 70, uaF: 120, laF: 70, pins: { legN: [132, 147], legF: [132, 147] } }),
    props: [{ kind: 'bench', x: 14, y: 116, w: 52, h: 34 }, { kind: 'plate', at: 'hip' }],
    seconds: 2.8,
  },
  'enbens-hip-thrust': {
    from: pose('shoulder', [64, 112], { torso: -128, head: -25, thN: 130, shN: 20, thF: 150, shF: 60, uaN: 100, laN: 60, uaF: 100, laF: 60, pins: { legN: [132, 147] } }),
    to: pose('shoulder', [64, 112], { torso: -92, head: -40, thN: 90, shN: 0, thF: 140, shF: 70, uaN: 120, laN: 70, uaF: 120, laF: 70, pins: { legN: [132, 147] } }),
    props: [{ kind: 'bench', x: 14, y: 116, w: 52, h: 34 }],
    seconds: 2.8,
  },

  // ─── Læg og ankel ─────────────────────────────────────────────────────────
  'enbens-tahaev': calfRaise(true),
  'siddende-tahaev': {
    from: pose('hip', [90, 113], { torso: 176, thN: 90, shN: 0, ftN: 115, thF: 90, shF: 0, ftF: 115, uaN: 30, laN: 88, uaF: 30, laF: 88 }),
    to: pose('hip', [90, 113], { torso: 176, thN: 103, shN: 1.5, ftN: 68, thF: 103, shF: 1.5, ftF: 68, uaN: 30, laN: 100, uaF: 30, laF: 100 }),
    props: [{ kind: 'bench', x: 48, y: 117, w: 46, h: 33 }, { kind: 'plate', at: 'kneeN' }, { kind: 'bench', x: 122, y: 143, w: 26, h: 7 }],
    seconds: 2.6,
  },

  // ─── Ryg og træk ──────────────────────────────────────────────────────────
  rows: {
    from: pose('hip', [70, 133], { torso: 176, uaN: 92, laN: 92, uaF: 92, laF: 92, thN: 84, shN: 70, thF: 84, shF: 70, ftN: 170, ftF: 170 }),
    to: pose('hip', [70, 133], { torso: 186, uaN: -35, laN: 80, uaF: -35, laF: 80, thN: 84, shN: 70, thF: 84, shF: 70, ftN: 170, ftF: 170 }),
    props: [{ kind: 'cable', from: [192, 128], to: 'wristN' }],
    seconds: 2.8,
  },
  't-bar-row': {
    from: standing({ torso: 132, thN: 30, shN: -12, thF: 30, shF: -12, uaN: 0, laN: 0, uaF: 0, laF: 0 }),
    to: standing({ torso: 132, thN: 30, shN: -12, thF: 30, shF: -12, uaN: -55, laN: 25, uaF: -55, laF: 25 }),
    props: [{ kind: 'plate', at: 'wristN' }],
    seconds: 2.6,
  },
  'lat-pulldown': {
    from: pose('hip', [84, 114], { torso: 188, thN: 90, shN: 0, thF: 90, shF: 0, uaN: 172, laN: 176, uaF: 172, laF: 176 }),
    to: pose('hip', [84, 114], { torso: 194, thN: 90, shN: 0, thF: 90, shF: 0, uaN: 0, laN: 150, uaF: 0, laF: 150 }),
    props: [{ kind: 'bench', x: 60, y: 118, w: 46, h: 32 }, { kind: 'cable', from: [92, 4], to: 'wristN' }],
    seconds: 2.8,
  },
  'pull-up-elastik': {
    from: pose('wristN', [104, 8], { torso: 180, uaN: 176, laN: 178, uaF: 176, laF: 178, thN: 10, shN: -50, thF: 10, shF: -50, ftN: 20, ftF: 20 }),
    to: pose('wristN', [104, 8], { torso: 174, uaN: 25, laN: 170, uaF: 25, laF: 170, thN: 14, shN: -46, thF: 14, shF: -46, ftN: 20, ftF: 20 }),
    props: [{ kind: 'bar', at: [104, 8] }, { kind: 'cable', from: [104, 8], to: 'kneeN' }],
    seconds: 3,
  },
  // Uden hjælp: samme træk som med elastik, hagen over stangen.
  'pull-up': {
    from: pose('wristN', [104, 8], { torso: 180, uaN: 176, laN: 178, uaF: 176, laF: 178, thN: 10, shN: -50, thF: 4, shF: -62, ftN: 20, ftF: 20 }),
    to: pose('wristN', [104, 8], { torso: 174, uaN: 25, laN: 170, uaF: 25, laF: 170, thN: 14, shN: -46, thF: 8, shF: -58, ftN: 20, ftF: 20 }),
    props: [{ kind: 'bar', at: [104, 8] }],
    seconds: 3.4,
  },
  'prone-y-t': {
    from: pose('ankleN', [52, 147], { torso: 122, head: 10, thN: -54, shN: -54, thF: -54, shF: -54, uaN: 2, laN: 2, uaF: 2, laF: 2 }),
    to: pose('ankleN', [52, 147], { torso: 122, head: 10, thN: -54, shN: -54, thF: -54, shF: -54, uaN: 132, laN: 134, uaF: 132, laF: 134 }),
    props: [{ kind: 'incline', from: [70, 150], to: [146, 92] }],
    seconds: 3,
  },
  // Hænderne trækkes mod ansigtet med høje albuer.
  'face-pull': {
    from: standing({ uaN: 130, laN: 92, uaF: 130, laF: 92, pins: { armN: [141, 50], armF: [141, 50] } }),
    to: standing({ uaN: 200, laN: 120, uaF: 200, laF: 120, pins: { armN: [110, 36], armF: [110, 36] } }),
    props: [{ kind: 'cable', from: [192, 44], to: 'wristN' }],
    seconds: 2.6,
  },

  // ─── Skuldre og arme ──────────────────────────────────────────────────────
  skulderpres: {
    from: standing({ uaN: 98, laN: 176, uaF: 98, laF: 176 }),
    to: standing({ uaN: 160, laN: 168, uaF: 160, laF: 168 }),
    props: [{ kind: 'dumbbell' }],
    seconds: 2.6,
  },
  'baenkpres-eller-armstraekninger': {
    from: pose('hip', [118, 112], { torso: -90, head: 0, thN: 90, shN: 2, thF: 90, shF: 2, uaN: 30, laN: 180, uaF: 30, laF: 180, pins: { legN: [146, 147], legF: [146, 147] } }),
    to: pose('hip', [118, 112], { torso: -90, head: 0, thN: 90, shN: 2, thF: 90, shF: 2, uaN: 178, laN: 180, uaF: 178, laF: 180, pins: { legN: [146, 147], legF: [146, 147] } }),
    props: [{ kind: 'bench', x: 30, y: 116, w: 100, h: 34 }, { kind: 'barbell' }],
    seconds: 2.6,
  },
  'skraapres-haandvaegt': {
    from: pose('hip', [112, 112], { torso: -132, head: 6, thN: 82, shN: 2, thF: 82, shF: 2, uaN: -4, laN: 172, uaF: -4, laF: 172 }),
    to: pose('hip', [112, 112], { torso: -132, head: 6, thN: 82, shN: 2, thF: 82, shF: 2, uaN: 166, laN: 170, uaF: 166, laF: 170 }),
    props: [{ kind: 'bench', x: 92, y: 118, w: 36, h: 32 }, { kind: 'incline', from: [104, 120], to: [70, 86] }, { kind: 'dumbbell' }],
    seconds: 2.6,
  },
  'biceps-curl': curl,
  'hammer-curl': curl,
  'triceps-pushdown': {
    from: standing({ torso: 172, uaN: 4, laN: 140, uaF: 4, laF: 140 }),
    to: standing({ torso: 172, uaN: 4, laN: 6, uaF: 4, laF: 6 }),
    props: [{ kind: 'cable', from: [150, 4], to: 'wristN' }],
    seconds: 2.4,
  },
  'overhead-triceps-extension': {
    from: standing({ uaN: 156, laN: -25, uaF: 156, laF: -25 }),
    to: standing({ uaN: 158, laN: 165, uaF: 158, laF: 165 }),
    props: [{ kind: 'dumbbell' }],
    seconds: 2.6,
  },

  // ─── Core ─────────────────────────────────────────────────────────────────
  // Kabeltårnet står ved siden af figuren (bagved i billedet); hænderne presses lige frem, og kroppen må ikke dreje med.
  'pallof-press': {
    from: standing({ thN: 10, shN: -8, thF: 10, shF: -8, uaN: 18, laN: 128, uaF: 18, laF: 128 }),
    to: standing({ thN: 10, shN: -8, thF: 10, shF: -8, uaN: 90, laN: 90, uaF: 90, laF: 90 }),
    props: [{ kind: 'wall', x: 124 }, { kind: 'cable', from: [124, 82], to: 'wristN' }],
    seconds: 2.8,
  },
  // Hoften løftes fra gulvet til lige linje fra skulder til ankel.
  sideplanke: {
    from: pose('elbowN', [44, 146], { torso: -112, head: 6, uaN: 0, laN: 90, uaF: 120, laF: 160, thN: 82, shN: 82, ftN: 160, thF: 82, shF: 82, ftF: 160, pins: { legN: [141, 146], legF: [141, 146] } }),
    to: pose('elbowN', [44, 146], { torso: -102, uaN: 0, laN: 90, uaF: 120, laF: 160, thN: 78, shN: 78, ftN: 166, thF: 78, shF: 78, ftF: 166, pins: { legN: [141, 146], legF: [141, 146] } }),
    seconds: 3,
  },
  'dead-bug': {
    from: pose('hip', [96, 142], { torso: -90, head: 0, uaN: 180, laN: 180, uaF: 180, laF: 180, thN: 180, shN: 90, ftN: 180, thF: 180, shF: 90, ftF: 180 }),
    to: pose('hip', [96, 142], { torso: -90, head: 0, uaN: 265, laN: 265, uaF: 180, laF: 180, thN: 180, shN: 90, ftN: 180, thF: 98, shF: 94, ftF: 170 }),
    seconds: 3.6,
  },
  // Lille løft: skulderbladene slipper gulvet, lænden bliver nede. Ikke en fuld sit-up.
  crunch: {
    from: pose('hip', [96, 142], { torso: -90, head: 0, uaN: 104, laN: 98, uaF: 104, laF: 98, thN: 140, shN: 20, thF: 140, shF: 20, pins: { legN: [132, 147], legF: [132, 147] } }),
    to: pose('hip', [96, 142], { torso: -116, head: -22, curve: 5, uaN: 88, laN: 92, uaF: 88, laF: 92, thN: 140, shN: 20, thF: 140, shF: 20, pins: { legN: [132, 147], legF: [132, 147] } }),
    seconds: 3.2,
  },

  // ─── Mobilitet ────────────────────────────────────────────────────────────
  'knae-til-vaeg-hojre': kneeToWall(false),
  'knae-til-vaeg-venstre': kneeToWall(false),
  'soleus-straek': kneeToWall(true),
  'tahaev-trin-strakt': calfRaise(false),
  'psoas-release': {
    from: pose('hip', [96, 129], { torso: -95, head: 0, uaN: 10, laN: -90, uaF: 10, laF: -90, thN: 94, shN: 92, ftN: 175, thF: 94, shF: 92, ftF: 175 }),
    to: pose('hip', [96, 127], { torso: -96, head: 0, uaN: 10, laN: -90, uaF: 10, laF: -90, thN: 95, shN: 92, ftN: 175, thF: 95, shF: 92, ftF: 175 }),
    props: [{ kind: 'ball', at: 'hip', dx: -10, dy: 9, r: 8 }],
    seconds: 4,
  },
  'hip-cars': {
    from: standing({ uaN: 30, laN: 60, uaF: 30, laF: 60, thF: 92, shF: 6 }),
    to: standing({ uaN: 30, laN: 60, uaF: 30, laF: 60, thF: -40, shF: -110 }),
    seconds: 4.4,
  },
  // Set forfra med hænderne i gulvet bag kroppen: begge knæ falder til den ene side og derefter til den anden.
  'hofteskift-90-90': {
    from: pose('hip', [100, 139], { ...HANDS_BEHIND, torso: 180, thN: 95, shN: -40, ftN: 90, thF: -200, shF: -60, ftF: -90, pins: { ...HANDS_BEHIND.pins, legN: [123, 147], legF: [82, 147] }, short: { thN: 0.85, shN: 0.3, thF: 0.15, shF: 0.6 } }),
    to: pose('hip', [100, 139], { ...HANDS_BEHIND, torso: 180, thN: 200, shN: 60, ftN: 90, thF: -95, shF: 40, ftF: -90, pins: { ...HANDS_BEHIND.pins, legN: [118, 147], legF: [77, 147] }, short: { thN: 0.15, shN: 0.6, thF: 0.85, shF: 0.3 } }),
    seconds: 4.4,
  },
  // Siddende med begge knæ i 90 grader; overkroppen læner sig frem over det forreste skinneben.
  'hofte-90-90': {
    from: pose('hip', [84, 139], { ...NINETY, torso: 180, uaN: 30, laN: 20, uaF: 40, laF: 50 }),
    to: pose('hip', [84, 139], { ...NINETY, torso: 136, head: 6, uaN: 40, laN: 60, uaF: 60, laF: 70 }),
    seconds: 5,
  },
  // 90/90: det bageste ben er nærmest. Knæet bliver i gulvet, og foden løftes bag kroppen.
  'hofte-9090-indadrotation-loeft': {
    from: pose('hip', [84, 139], { ...NINETY, torso: 168, uaN: 30, laN: 20, uaF: 40, laF: 50, pins: { armN: [100, 144], armF: [113, 136] } }),
    to: pose('hip', [84, 139], { ...NINETY, torso: 168, shN: -128, ftN: -128, uaN: 30, laN: 20, uaF: 40, laF: 50, pins: { armN: [100, 144], armF: [113, 136] } }),
    seconds: 3.6,
  },
  // 90/90 set fra samme side, men med det forreste ben fremhævet: skinnebenet ligger på tværs og presses ned i gulvet
  // (pilen) uden at flytte sig.
  'hofte-9090-udadrotation-pres': {
    from: pose('hip', [84, 139], { ...NINETY_FRONT, torso: 184, pins: { armN: [68, 143], armF: [62, 140] } }),
    to: pose('hip', [84, 139], { ...NINETY_FRONT, torso: 170, head: 4, pins: { armN: [68, 143], armF: [62, 140] } }),
    props: [{ kind: 'press', at: 'ankleN', dx: 3 }],
    seconds: 4,
  },
  'glute-bridge': {
    from: pose('shoulder', [56, 142], { ...SUPINE, torso: -92, pins: { legN: [121, 147], legF: [121, 147] } }),
    to: pose('shoulder', [56, 139], { ...SUPINE, torso: -66, head: -22, uaN: 78, laN: 88, uaF: 78, laF: 88, pins: { legN: [121, 147], legF: [121, 147] } }),
    seconds: 3,
  },
  'bro-hold-mavevejrtraekning': {
    from: pose('shoulder', [56, 139], { ...SUPINE, torso: -66, head: -22, uaN: 78, laN: 88, uaF: 78, laF: 88, pins: { legN: [121, 147], legF: [121, 147] } }),
    to: pose('shoulder', [56, 139], { ...SUPINE, torso: -66, head: -22, curve: -2, uaN: 78, laN: 88, uaF: 78, laF: 88, pins: { legN: [121, 147], legF: [121, 147] } }),
    seconds: 5,
  },
  'baldestraek-figur-4': {
    from: pose('hip', [100, 141], { ...SUPINE, thN: 170, shN: 57, ftN: 150, pins: { legF: [138, 147] } }),
    to: pose('hip', [100, 141], { ...SUPINE, thN: 200, shN: 90, ftN: 180, thF: 160, uaN: 150, laN: 130, uaF: 150, laF: 130, pins: { legF: [142, 124] } }),
    seconds: 4,
  },
  'lyskestraek-sommerfugl': {
    from: pose('hip', [84, 140], { torso: 180, thN: 112, shN: -62, ftN: 100, thF: 112, shF: -62, ftF: 100, uaN: 30, laN: 70, uaF: 30, laF: 50 }),
    to: pose('hip', [84, 140], { torso: 156, thN: 104, shN: -62, ftN: 100, thF: 104, shF: -62, ftF: 100, uaN: 40, laN: 60, uaF: 20, laF: 40 }),
    seconds: 4.4,
  },
  'baglaarsstraek-elastik': {
    from: pose('hip', [96, 142], { torso: -90, head: 0, thF: 90, shF: 90, ftF: 180, thN: 140, shN: 140, ftN: -130, uaN: 150, laN: 160, uaF: 150, laF: 160 }),
    to: pose('hip', [96, 142], { torso: -90, head: 0, thF: 90, shF: 90, ftF: 180, thN: 172, shN: 172, ftN: -98, uaN: 160, laN: 172, uaF: 160, laF: 172 }),
    props: [{ kind: 'band', a: 'wristN', b: 'toeN' }],
    seconds: 4,
  },
  'aaben-bog': {
    from: pose('hip', [100, 142], { torso: -90, head: 0, thN: 150, shN: 60, thF: 150, shF: 60, uaN: 175, laN: 175, uaF: 175, laF: 175 }),
    to: pose('hip', [100, 142], { torso: -90, head: 0, thN: 150, shN: 60, thF: 150, shF: 60, uaN: 262, laN: 262, uaF: 175, laF: 175 }),
    seconds: 4.4,
  },
  'brystmuskelstraek-doeraabning': {
    from: pose('ankleF', [96, 147], { torso: 180, thN: 2, shN: -2, thF: -2, shF: 2, uaN: -90, laN: 180, uaF: 4, laF: 2 }),
    to: pose('ankleF', [96, 147], { torso: 172, thN: 26, shN: 0, thF: -14, shF: -14, uaN: -112, laN: 180, uaF: 4, laF: 2 }),
    props: [{ kind: 'wall', x: 75 }],
    seconds: 4,
  },
  // På alle fire med det fjerne ben strakt ud til siden (set fra siden skråt frem langs gulvet).
  // Hoften skubbes roligt tilbage mod hælen og frem igen; knæ og hænder bliver i gulvet.
  'adduktor-rock': {
    from: pose('kneeN', [96, 146], { torso: 100, head: 10, uaN: 20, laN: 0, uaF: 20, laF: 0, thN: 0, shN: -90, ftN: -90, thF: 62, shF: 62, ftF: 90, pins: { armN: [132, 147], armF: [132, 147] } }),
    to: pose('kneeN', [96, 146], { torso: 100, head: 10, uaN: 20, laN: 25, uaF: 20, laF: 25, thN: 34, shN: -90, ftN: -90, thF: 66, shF: 66, ftF: 90, pins: { armN: [132, 147], armF: [132, 147] } }),
    seconds: 4.4,
  },
  // Set forfra: på det ene knæ med det andet ben strakt ud til siden; armen over hovedet bøjer mod det strakte ben.
  'knaelende-sidestraek': {
    from: pose('kneeF', [90, 146], { torso: 180, head: 0, uaN: 25, laN: 30, uaF: 175, laF: 178, thN: 60, shN: 60, ftN: 150, thF: 0, shF: 178, ftF: 178, short: { shF: 0.15 } }),
    to: pose('kneeF', [90, 146], { torso: 158, head: 10, uaN: 35, laN: 40, uaF: 130, laF: 115, thN: 60, shN: 60, ftN: 150, thF: 0, shF: 178, ftF: 178, short: { shF: 0.15 } }),
    seconds: 5,
  },
  // Set forfra: på det ene knæ med den anden fod ude til siden. Hoften skubbes ud mod foden og tilbage.
  'knaelende-hofteskub': {
    from: pose('kneeF', [84, 146], { torso: 180, head: 0, uaN: 50, laN: -60, uaF: -50, laF: 60, thN: 90, shN: 0, ftN: 100, thF: -6, shF: 178, ftF: 178, pins: { legN: [122, 147] }, short: { shF: 0.15 } }),
    to: pose('kneeF', [84, 146], { torso: 178, head: 0, uaN: 50, laN: -60, uaF: -50, laF: 60, thN: 90, shN: 0, ftN: 100, thF: -44, shF: 178, ftF: 178, pins: { legN: [122, 147] }, short: { shF: 0.15 } }),
    seconds: 4.4,
  },
  // Maveliggende på psoas-værktøjet lige inden for hoftebenet, støttet på underarmene, med rolig vejrtrækning.
  'psoas-release-vaerktoej': {
    from: pose('hip', [96, 134], { torso: 106, head: 0, uaN: 0, laN: 90, uaF: 0, laF: 90, thN: -80, shN: -80, ftN: -90, thF: -80, shF: -80, ftF: -90 }),
    to: pose('hip', [96, 135], { torso: 104, head: 4, uaN: 2, laN: 90, uaF: 2, laF: 90, thN: -81, shN: -81, ftN: -90, thF: -81, shF: -81, ftF: -90 }),
    props: [{ kind: 'ball', at: 'hip', dx: 6, dy: 9, r: 7 }],
    seconds: 5,
  },
  'vaeg-engle': {
    from: pose('ankleN', [104, 147], { torso: 184, thN: -4, shN: 0, thF: -4, shF: 0, uaN: 118, laN: 184, uaF: 118, laF: 184 }),
    to: pose('ankleN', [104, 147], { torso: 184, thN: -4, shN: 0, thF: -4, shF: 0, uaN: 178, laN: 180, uaF: 178, laF: 180 }),
    props: [{ kind: 'wall', x: 93 }],
    seconds: 3.6,
  },

  // ─── Plan v12+ ────────────────────────────────────────────────────────────
  crosstrainer: {
    from: pose('hip', [100, 80], { torso: 176, uaN: 50, laN: 100, uaF: 20, laF: 80, thN: 28, shN: -12, ftN: 90, thF: -14, shF: -22, ftF: 80 }),
    to: pose('hip', [100, 80], { torso: 176, uaN: 20, laN: 80, uaF: 50, laF: 100, thN: -14, shN: -22, ftN: 80, thF: 28, shF: -12, ftF: 90 }),
    props: [
      { kind: 'bench', x: 66, y: 143, w: 78, h: 7 },
      { kind: 'incline', from: [140, 150], to: [146, 50] },
    ],
    seconds: 1.6,
  },
  'kropsvaegt-squat': {
    from: standing({ ...TOGETHER, uaN: 82, laN: 90, uaF: 82, laF: 90 }),
    to: standing({ torso: 150, thN: 92, shN: -22, thF: 92, shF: -22, uaN: 92, laN: 92, uaF: 92, laF: 92 }),
    seconds: 3,
  },
  'goblet-squat': {
    from: standing({ ...TOGETHER, uaN: 10, laN: 145, uaF: 10, laF: 145 }),
    to: standing({ torso: 156, thN: 88, shN: -20, thF: 88, shF: -20, uaN: 26, laN: 150, uaF: 26, laF: 150 }),
    props: [{ kind: 'bench', x: 58, y: 124, w: 34, h: 26 }, { kind: 'plate', at: 'wristN' }],
    seconds: 3,
  },
  // Set forfra med bred stand: ned over det ene ben, mens det andet strækkes, og tæerne peger op.
  'cossack-squat': {
    from: pose('hip', [100, 97], { torso: 180, ...CLASPED, thN: 40, shN: 30, ftN: 90, thF: -40, shF: -30, ftF: -90, pins: { legN: [140, 147], legF: [60, 147] } }),
    to: pose('hip', [121, 124], { torso: 172, ...CLASPED, thN: 100, shN: 0, ftN: 90, thF: -70, shF: -70, ftF: -165, pins: { legN: [140, 147], legF: [60, 147] } }),
    seconds: 3.6,
  },
  'wall-sit': {
    from: pose('hip', [74, 116], { torso: 180, uaN: 4, laN: 4, uaF: 4, laF: 4, thN: 90, shN: 0, thF: 90, shF: 0 }),
    to: pose('hip', [74, 116], { torso: 181, uaN: 4, laN: 4, uaF: 4, laF: 4, thN: 92, shN: 2, thF: 92, shF: 2 }),
    props: [{ kind: 'wall', x: 64 }],
    seconds: 5,
  },
  // Set forfra: armene er strakt frem mod den, der kigger, og trækkes ud til siderne, så elastikken rammer brystet.
  'band-pull-apart': {
    from: standing({ thN: 7, shN: 3, ftN: 88, thF: -7, shF: -3, ftF: -88, uaN: 80, laN: 90, uaF: -80, laF: -90, short: { uaN: 0.3, laN: 0.3, uaF: 0.3, laF: 0.3 } }),
    to: standing({ thN: 7, shN: 3, ftN: 88, thF: -7, shF: -3, ftF: -88, uaN: 90, laN: 92, uaF: -90, laF: -92 }),
    props: [{ kind: 'band', a: 'wristN', b: 'wristF' }],
    seconds: 2.6,
  },
  'siddende-benloeft': {
    from: pose('hip', [70, 142], { torso: 178, uaN: -12, laN: -6, uaF: -12, laF: -6, thN: 90, shN: 90, ftN: 180, thF: 90, shF: 90, ftF: 180 }),
    to: pose('hip', [70, 142], { torso: 176, uaN: -12, laN: -6, uaF: -12, laF: -6, thN: 102, shN: 102, ftN: 192, thF: 90, shF: 90, ftF: 180 }),
    seconds: 3,
  },
  'step-up': {
    from: pose('ankleN', [118, 125], { torso: 172, uaN: 2, laN: 2, uaF: 2, laF: 2, thN: 70, shN: -10, thF: -15, shF: -15, ftF: 80 }),
    to: pose('ankleN', [118, 125], { torso: 178, uaN: 2, laN: 2, uaF: 2, laF: 2, thN: 3, shN: -2, thF: -3, shF: 2 }),
    props: [{ kind: 'bench', x: 100, y: 128, w: 52, h: 22 }, { kind: 'dumbbell' }],
    seconds: 3,
  },
  'leg-curl': {
    from: pose('hip', [100, 110], { torso: -92, head: -20, uaN: -10, laN: 20, uaF: -10, laF: 20, thN: 90, shN: 90, ftN: 180, thF: 90, shF: 90, ftF: 180 }),
    to: pose('hip', [100, 110], { torso: -92, head: -20, uaN: -10, laN: 20, uaF: -10, laF: 20, thN: 92, shN: 215, ftN: 300, thF: 92, shF: 215, ftF: 300 }),
    props: [{ kind: 'bench', x: 34, y: 114, w: 100, h: 36 }, { kind: 'pad', at: 'ankleN' }],
    seconds: 3,
  },
  // Siddende på bænken, ét ben ad gangen: tåen på et trin, håndvægten på knæet. Hoften står fast, så
  // knæet løftes, når hælen går op; det andet ben hviler med foden i gulvet.
  'enbens-siddende-tahaev': {
    from: pose('hip', [90, 114], { torso: 165, uaN: 3, laN: 70, uaF: 3, laF: 70, thN: 90, shN: 0, ftN: 115, thF: 90, shF: -8, ftF: 90 }),
    to: pose('hip', [90, 114], { torso: 165, uaN: -3, laN: 93, uaF: -3, laF: 93, thN: 104, shN: 1.5, ftN: 68, thF: 90, shF: -8, ftF: 90 }),
    props: [{ kind: 'bench', x: 48, y: 112, w: 46, h: 38 }, { kind: 'bench', x: 122, y: 143, w: 26, h: 7 }, { kind: 'dumbbell', hands: 'naer' }],
    seconds: 2.6,
  },
  // Det ene knæ og den ene hånd på bænken (fjerne side), den anden fod i gulvet; håndvægten trækkes op mod hoften.
  'enarms-haandvaegtsrow': {
    from: pose('hip', [100, 84], { torso: 96, head: 10, uaN: 0, laN: 0, uaF: 15, laF: 15, thN: -6, shN: 6, thF: 0, shF: -90, ftF: -90 }),
    to: pose('hip', [100, 84], { torso: 96, head: 10, uaN: -75, laN: 5, uaF: 15, laF: 15, thN: -6, shN: 6, thF: 0, shF: -90, ftF: -90 }),
    props: [{ kind: 'bench', x: 50, y: 118, w: 106, h: 32 }, { kind: 'dumbbell', hands: 'naer' }],
    seconds: 2.8,
  },
  // Set forfra: står på det ene ben med en hånd på kabeltårnet; kablet sidder om den anden ankel, som føres ud til siden.
  'kabel-hofteabduktion': {
    from: pose('ankleF', [96, 147], { torso: 180, head: 0, uaN: 20, laN: 10, uaF: -70, laF: -80, thN: 3, shN: 3, ftN: 90, thF: -3, shF: -3, ftF: -90 }),
    to: pose('ankleF', [96, 147], { torso: 178, head: 0, uaN: 22, laN: 12, uaF: -70, laF: -80, thN: 35, shN: 35, ftN: 125, thF: -3, shF: -3, ftF: -90 }),
    props: [{ kind: 'wall', x: 56 }, { kind: 'cable', from: [56, 142], to: 'ankleN' }],
    seconds: 2.6,
  },
  // Går med én håndvægt i den nære hånd og holder kroppen lodret (benene skifter, hoften står fast).
  'suitcase-carry': {
    from: pose('hip', [100, 84], { torso: 180, head: 0, uaN: 2, laN: 2, uaF: -10, laF: -4, thN: 22, shN: 4, thF: -18, shF: -26 }),
    to: pose('hip', [100, 84], { torso: 180, head: 0, uaN: 2, laN: 2, uaF: 10, laF: 6, thN: -18, shN: -26, thF: 22, shF: 4 }),
    props: [{ kind: 'dumbbell', hands: 'naer' }],
    seconds: 1.6,
  },
  // Hofterne på puden, fødderne under rullen; overkroppen hænger ned og løftes til en lige linje med benene.
  'rygstraek-45': {
    from: pose('ankleN', [46, 122], { torso: 20, head: 0, uaN: 180, laN: 110, uaF: 180, laF: 110, thN: -45, shN: -45, ftN: 45, thF: -45, shF: -45, ftF: 45 }),
    to: pose('ankleN', [46, 122], { torso: 135, head: 0, uaN: 295, laN: 225, uaF: 295, laF: 225, thN: -45, shN: -45, ftN: 45, thF: -45, shF: -45, ftF: 45 }),
    props: [
      { kind: 'incline', from: [52, 132], to: [98, 86] },
      { kind: 'incline', from: [62, 150], to: [72, 122] },
      { kind: 'pad', at: 'ankleN' },
    ],
    seconds: 3.2,
  },
  // Brystet mod en skråbænk, armene hænger med håndvægtene og trækkes op langs siden.
  'skraabaenk-haandvaegtsrow': {
    from: pose('ankleN', [52, 147], { torso: 122, head: 10, thN: -54, shN: -54, thF: -54, shF: -54, uaN: 0, laN: 0, uaF: 0, laF: 0 }),
    to: pose('ankleN', [52, 147], { torso: 122, head: 10, thN: -54, shN: -54, thF: -54, shF: -54, uaN: -65, laN: 5, uaF: -65, laF: 5 }),
    props: [{ kind: 'incline', from: [70, 150], to: [146, 92] }, { kind: 'dumbbell' }],
    seconds: 2.8,
  },

  // ─── Yoga (shared/yoga.ts) ────────────────────────────────────────────────
  // Ko: svajet ryg og blikket op. Kat: rund ryg og hagen mod brystet. Hænder og knæ bliver i gulvet.
  'kat-ko': {
    from: pose('kneeN', [86, 146], { torso: 101, head: 45, curve: -8, uaN: 0, laN: 0, uaF: 0, laF: 0, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90, pins: { armN: [120, 147], armF: [120, 147] } }),
    to: pose('kneeN', [86, 146], { torso: 101, head: -60, curve: 10, uaN: 0, laN: 0, uaF: 0, laF: 0, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90, pins: { armN: [120, 147], armF: [120, 147] } }),
    seconds: 5,
  },
  'barnets-stilling': {
    from: pose('kneeN', [104, 146], { torso: 84, head: 8, uaN: 98, laN: 94, uaF: 98, laF: 94, thN: 60, shN: -90, ftN: -90, thF: 60, shF: -90, ftF: -90 }),
    to: pose('kneeN', [104, 146], { torso: 80, head: 12, uaN: 96, laN: 92, uaF: 96, laF: 92, thN: 64, shN: -90, ftN: -90, thF: 64, shF: -90, ftF: -90 }),
    seconds: 6,
  },
  // Hælene trædes skiftevis ned i gulvet.
  'nedadgaaende-hund': {
    from: pose('hip', [96, 92], { torso: 48, head: -8, uaN: 46, laN: 46, uaF: 46, laF: 46, thN: -20, shN: -32, ftN: 90, thF: -20, shF: -54, ftF: 45, pins: { armN: [149, 147], armF: [149, 147], legN: [62, 147], legF: [66, 140] } }),
    to: pose('hip', [96, 92], { torso: 48, head: -8, uaN: 46, laN: 46, uaF: 46, laF: 46, thN: -20, shN: -54, ftN: 45, thF: -20, shF: -32, ftF: 90, pins: { armN: [149, 147], armF: [149, 147], legN: [66, 140], legF: [62, 147] } }),
    seconds: 4,
  },
  // Den løftede arm føres ind under kroppen, til skulderen nærmer sig gulvet; den anden hånd støtter.
  'traad-naalen': {
    from: pose('kneeN', [86, 146], { torso: 100, head: 0, uaN: 20, laN: 0, uaF: 100, laF: 178, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90, pins: { armN: [126, 147], armF: [124, 67] } }),
    to: pose('kneeN', [86, 146], { torso: 66, head: 30, uaN: 60, laN: 0, uaF: 100, laF: -85, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90, pins: { armN: [134, 147], armF: [84, 144] } }),
    seconds: 5,
  },
  // Bageste knæ bliver på sit sted; hoften synker frem, og det forreste knæ går ud over tæerne med hælen i gulvet.
  'lavt-udfald': {
    from: pose('ankleN', [134, 147], { torso: 178, uaN: 170, laN: 176, uaF: 170, laF: 176, thN: 90, shN: 0, thF: -23, shF: -90, ftF: -90 }),
    to: pose('ankleN', [134, 147], { torso: 184, uaN: 176, laN: 180, uaF: 176, laF: 180, thN: 102, shN: -22, thF: -50, shF: -90, ftF: -90 }),
    seconds: 5,
  },
  'couch-straek': {
    from: pose('ankleN', [134, 147], { torso: 160, uaN: 40, laN: 30, uaF: 40, laF: 30, thN: 92, shN: 2, thF: -28, shF: 176, ftF: 178 }),
    to: pose('ankleN', [134, 147], { torso: 182, uaN: 10, laN: 20, uaF: 10, laF: 20, thN: 96, shN: 0, thF: -34, shF: 176, ftF: 178 }),
    props: [{ kind: 'wall', x: 78 }],
    seconds: 5,
  },
  'halv-split': {
    from: pose('kneeF', [80, 146], { torso: 150, uaN: 20, laN: 10, uaF: 20, laF: 10, thN: 60, shN: 60, ftN: 180, thF: 0, shF: -90, ftF: -90 }),
    to: pose('kneeF', [80, 146], { torso: 104, head: -10, uaN: 40, laN: 30, uaF: 40, laF: 30, thN: 60, shN: 60, ftN: 180, thF: 0, shF: -90, ftF: -90 }),
    seconds: 5,
  },
  'staaende-fremadboejning': {
    from: standing({ torso: 96, uaN: 10, laN: 10, uaF: 10, laF: 10, thN: 8, shN: -6, thF: 8, shF: -6 }),
    to: standing({ torso: 22, head: -10, uaN: 42, laN: 42, uaF: 42, laF: 42, thN: 14, shN: -10, thF: 14, shF: -10 }),
    seconds: 5,
  },
  due: {
    from: pose('hip', [92, 132], { torso: 176, uaN: 14, laN: 6, uaF: 14, laF: 6, thN: 100, shN: -70, ftN: -60, thF: -84, shF: -88, ftF: -90 }),
    to: pose('hip', [92, 134], { torso: 98, head: 10, uaN: 98, laN: 94, uaF: 98, laF: 94, thN: 100, shN: -70, ftN: -60, thF: -84, shF: -88, ftF: -90 }),
    seconds: 6,
  },
  firben: {
    from: pose('ankleN', [134, 147], { torso: 118, uaN: 6, laN: 0, uaF: 6, laF: 0, thN: 90, shN: 0, thF: -23, shF: -90, ftF: -90, pins: { armN: [133, 142], armF: [133, 142] } }),
    to: pose('ankleN', [134, 147], { torso: 96, head: 10, uaN: 0, laN: 92, uaF: 0, laF: 92, thN: 102, shN: -22, thF: -50, shF: -90, ftF: -90, pins: { armN: [156, 146], armF: [156, 146] } }),
    seconds: 5,
  },
  'glad-baby': {
    from: pose('hip', [104, 141], { torso: -90, head: 0, thN: 206, shN: 182, ftN: 90, thF: 206, shF: 182, ftF: 90, uaN: 160, laN: 186, uaF: 160, laF: 186 }),
    to: pose('hip', [104, 141], { torso: -96, head: 0, thN: 216, shN: 186, ftN: 96, thF: 216, shF: 186, ftF: 96, uaN: 168, laN: 192, uaF: 168, laF: 192 }),
    seconds: 4,
  },
  // Knæene er brede (lårene peger ud mod den, der kigger); hoften skubbes bagud.
  froe: {
    from: pose('elbowN', [140, 146], { torso: 92, head: 8, uaN: 0, laN: 92, uaF: 0, laF: 92, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90, short: { thN: 0.58, thF: 0.58 } }),
    to: pose('elbowN', [132, 146], { torso: 92, head: 8, uaN: 18, laN: 92, uaF: 18, laF: 92, thN: 20, shN: -90, ftN: -90, thF: 20, shF: -90, ftF: -90, short: { thN: 0.58, thF: 0.58 } }),
    seconds: 5,
  },
  'bred-fremadboejning': {
    from: pose('hip', [70, 142], { torso: 170, uaN: 30, laN: 50, uaF: 30, laF: 50, thN: 90, shN: 90, ftN: 180, thF: 90, shF: 90, ftF: 180 }),
    to: pose('hip', [70, 142], { torso: 120, head: -6, uaN: 104, laN: 96, uaF: 104, laF: 96, thN: 90, shN: 90, ftN: 180, thF: 90, shF: 90, ftF: 180 }),
    seconds: 5,
  },
  malasana: {
    from: pose('ankleN', [104, 147], { torso: 166, uaN: 30, laN: 150, uaF: 30, laF: 150, thN: 104, shN: -24, ftN: 90, thF: 104, shF: -24, ftF: 90 }),
    to: pose('ankleN', [104, 147], { torso: 168, uaN: 30, laN: 150, uaF: 30, laF: 150, thN: 116, shN: -32, ftN: 90, thF: 116, shF: -32, ftF: 90 }),
    seconds: 5,
  },
  // Som yogisquat, men hænderne holder fast i en dørkarm eller stol.
  'hukstilling-stoette': {
    from: pose('ankleN', [104, 147], { torso: 160, uaN: 60, laN: 90, uaF: 60, laF: 90, thN: 84, shN: -24, thF: 84, shF: -24, pins: { armN: [146, 88], armF: [146, 88] } }),
    to: pose('ankleN', [104, 147], { torso: 168, uaN: 60, laN: 90, uaF: 60, laF: 90, thN: 116, shN: -34, thF: 116, shF: -34, pins: { armN: [146, 94], armF: [146, 94] } }),
    props: [{ kind: 'wall', x: 150 }],
    seconds: 5,
  },
  diamantsiddende: {
    from: pose('kneeN', [112, 146], { torso: 180, uaN: 20, laN: 90, uaF: 20, laF: 90, thN: 62, shN: -90, ftN: -90, thF: 62, shF: -90, ftF: -90 }),
    to: pose('kneeN', [112, 146], { torso: 196, uaN: -30, laN: -20, uaF: -30, laF: -20, thN: 62, shN: -90, ftN: -90, thF: 62, shF: -90, ftF: -90 }),
    seconds: 5,
  },
  sfinks: {
    from: pose('hip', [96, 143], { torso: 118, head: 0, uaN: 0, laN: 90, uaF: 0, laF: 90, thN: -88, shN: -90, ftN: -90, thF: -88, shF: -90, ftF: -90, curve: -2, pins: { armN: [146, 146], armF: [146, 146] } }),
    to: pose('hip', [96, 143], { torso: 124, head: 10, uaN: 0, laN: 90, uaF: 0, laF: 90, thN: -88, shN: -90, ftN: -90, thF: -88, shF: -90, ftF: -90, curve: -5, pins: { armN: [146, 146], armF: [146, 146] } }),
    seconds: 5,
  },
  hvalp: {
    from: pose('kneeN', [80, 146], { torso: 70, head: 20, uaN: 94, laN: 92, uaF: 94, laF: 92, thN: 0, shN: -90, ftN: -90, thF: 0, shF: -90, ftF: -90 }),
    to: pose('kneeN', [80, 146], { torso: 52, head: 34, uaN: 98, laN: 94, uaF: 98, laF: 94, thN: 2, shN: -90, ftN: -90, thF: 2, shF: -90, ftF: -90 }),
    seconds: 5,
  },
  'koe-ansigt-arme': {
    from: standing({ uaN: 170, laN: -20, uaF: -14, laF: 150 }),
    to: standing({ uaN: 176, laN: -40, uaF: -24, laF: 170 }),
    seconds: 5,
  },
  nakkestraek: {
    from: standing({ head: -10, uaN: 150, laN: -100, uaF: -6, laF: -2 }),
    to: standing({ head: -40, uaN: 140, laN: -120, uaF: -6, laF: -2 }),
    seconds: 5,
  },
  'siddende-sidebojning': {
    from: pose('hip', [92, 142], { torso: 180, uaN: 20, laN: 60, uaF: 175, laF: 178, thN: 96, shN: -100, ftN: -60, thF: 96, shF: -100, ftF: -60 }),
    to: pose('hip', [92, 142], { torso: 168, uaN: 20, laN: 60, uaF: 150, laF: 140, thN: 96, shN: -100, ftN: -60, thF: 96, shF: -100, ftF: -60 }),
    seconds: 5,
  },
  // Fødderne bliver i gulvet, og knæene falder ned til siden (mod den, der kigger) og op igen. Armene ligger ud til siden.
  'liggende-twist': {
    from: pose('hip', [104, 141], { ...SUPINE, ...ARMS_OUT, pins: { legN: [134, 147], legF: [130, 147] } }),
    to: pose('hip', [104, 141], { ...SUPINE, ...ARMS_OUT, pins: { legN: [134, 147], legF: [130, 147] }, short: { ...ARMS_OUT.short, thN: 0.52, shN: 0.5, thF: 0.62, shF: 0.58 } }),
    seconds: 5,
  },
  'ben-op-ad-vaeggen': {
    from: pose('hip', [140, 141], { torso: -90, head: 0, ...ARMS_OUT, thN: 178, shN: 178, ftN: -100, thF: 178, shF: 178, ftF: -100 }),
    to: pose('hip', [140, 141], { torso: -90, head: 0, curve: -3, ...ARMS_OUT, thN: 178, shN: 178, ftN: -92, thF: 178, shF: 178, ftF: -92 }),
    props: [{ kind: 'wall', x: 148 }],
    seconds: 7,
  },
  savasana: {
    from: pose('hip', [104, 142], { torso: -90, head: 0, uaN: 88, laN: 88, uaF: 88, laF: 88, thN: 90, shN: 90, ftN: 160, thF: 90, shF: 90, ftF: 160 }),
    to: pose('hip', [104, 142], { torso: -92, head: 0, uaN: 86, laN: 86, uaF: 86, laF: 86, thN: 90, shN: 90, ftN: 160, thF: 90, shF: 90, ftF: 160 }),
    seconds: 8,
  },
};

// Yogastillinger der er samme bevægelse som et mobilitetspunkt.
ILLUSTRATIONS['liggende-figur-4'] = ILLUSTRATIONS['baldestraek-figur-4'];
ILLUSTRATIONS['sommerfugl'] = ILLUSTRATIONS['lyskestraek-sommerfugl'];
ILLUSTRATIONS['liggende-baglaarsstraek'] = ILLUSTRATIONS['baglaarsstraek-elastik'];
ILLUSTRATIONS['brystaabner-vaeg'] = ILLUSTRATIONS['brystmuskelstraek-doeraabning'];
// Ankel-rocks mod væg er knæ-til-væg-bevægelsen gentaget.
ILLUSTRATIONS['ankel-rock'] = ILLUSTRATIONS['knae-til-vaeg-hojre'];
{
  // Knæ over tå uden væg: halvt knælende som i det lave udfald, med hænderne på det forreste knæ.
  const { from, to } = ILLUSTRATIONS['lavt-udfald'];
  const hands = { torso: 166, uaN: 20, uaF: 20 };
  ILLUSTRATIONS['ankel-udfald'] = {
    from: { ...from, ...hands, pins: { armN: [131, 112], armF: [131, 112] } },
    to: { ...to, ...hands, pins: { armN: [143, 114], armF: [143, 114] } },
    seconds: 3.4,
  };
}

// Øvelser i andre planer: genkendes på navnet, så de også får en figur.
const BY_NAME: [RegExp, string][] = [
  // Mobilitets- og yogapunkter (før de brede styrkeord, fx "udfald" og "squat").
  [/kat.?ko|cat.?cow/i, 'kat-ko'],
  [/nedad\w* hund|downward dog|downdog/i, 'nedadgaaende-hund'],
  [/lavt udfald|low lunge/i, 'lavt-udfald'],
  [/halv spagat|halv split|half split|hamstring.?pyramide/i, 'halv-split'],
  [/hukstilling.*støtte|supported.*squat/i, 'hukstilling-stoette'],
  [/hukstilling|yogisquat|malasana/i, 'malasana'],
  // 90/90 og hip airplane: de særlige udgaver før den almindelige.
  [/90\/90.*udad|90\/90.*external/i, 'hofte-9090-udadrotation-pres'],
  [/90\/90.*indad|90\/90.*internal/i, 'hofte-9090-indadrotation-loeft'],
  [/hofteskift|90\/90.*(skift|switch)/i, 'hofteskift-90-90'],
  [/90\/90/i, 'hofte-90-90'],
  [/hip airplane/i, 'hip-airplane'],
  [/weight.?shift|hofteskub/i, 'knaelende-hofteskub'],
  [/figur.?4|eye of the needle/i, 'liggende-figur-4'],
  [/tråd nålen|thread the needle/i, 'traad-naalen'],
  [/ben op ad væg|legs up the wall/i, 'ben-op-ad-vaeggen'],
  [/adduktorklem|adductor squeeze/i, 'adduktorklem'],
  [/adduktor.?rock|adductor.?rock|rock.?back/i, 'adduktor-rock'],
  [/psoas/i, 'psoas-release-vaerktoej'],
  [/lændevrid|liggende.*vrid|lumbar.*(twist|rotation)|knee.?drop/i, 'liggende-twist'],
  [/knælende sidestræk|sidestræk|side.?stretch|gate pose/i, 'knaelende-sidestraek'],
  [/suitcase|farmer'?s? (carry|walk)/i, 'suitcase-carry'],
  [/rygstræk|back extension|hyperextension/i, 'rygstraek-45'],
  [/ankel.?rock|ankle.?rock|knæ.?til.?væg|knee.?to.?wall|knæ over tæ/i, 'ankel-rock'],
  [/abduktion|abduction|abduktor/i, 'kabel-hofteabduktion'],
  [/siddende benløft|seated leg raise/i, 'siddende-benloeft'],
  [/barnets stilling|child'?s pose/i, 'barnets-stilling'],
  [/due\b|pigeon/i, 'due'],
  [/sommerfugl|butterfly/i, 'sommerfugl'],
  [/sfinks|sphinx/i, 'sfinks'],
  [/savasana|hvilestilling/i, 'savasana'],
  [/crosstrainer|cross.?trainer|elliptical/i, 'crosstrainer'],
  [/march/i, 'hofteflexor-march'],
  [/wall.?sit|vægsid/i, 'wall-sit'],
  [/pull.?apart/i, 'band-pull-apart'],
  [/enbens.*(rdl|dødløft)/i, 'enbens-rdl'],
  [/(rdl|dødløft)/i, 'rdl'],
  [/split squat|udfald/i, 'bulgarian-split-squat'],
  [/goblet/i, 'goblet-squat'],
  [/cossack/i, 'cossack-squat'],
  [/squat/i, 'kropsvaegt-squat'],
  [/step-?up/i, 'step-up'],
  [/step-?down/i, 'step-down'],
  [/hip thrust|hoftel(ø|o)ft/i, 'hip-thrust'],
  [/glute bridge|bækkenløft/i, 'glute-bridge'],
  [/nordic/i, 'nordic-hamstring-curl'],
  [/glideskinne|slider/i, 'glideskinne-leg-curl'],
  [/leg curl/i, 'leg-curl'],
  // Tåhæv med bøjet knæ er siddende, også når navnet ikke siger det.
  [/enbens.*tåhæv.*(bøjet|siddende)|(bøjet|siddende).*enbens.*tåhæv|single.?leg.*seated.*calf/i, 'enbens-siddende-tahaev'],
  [/siddende.*tåhæv|tåhæv.*bøjet knæ|bøjet knæ.*tåhæv|seated.*calf/i, 'siddende-tahaev'],
  [/enbens.*tåhæv|single.?leg.*calf/i, 'enbens-tahaev'],
  [/tåhæv|calf raise/i, 'tahaev-trin-strakt'],
  [/pulldown/i, 'lat-pulldown'],
  [/(pull|chin).?up.*(elastik|assist|hjælpemaskine)|(assisted|assisterede?).*(pull|chin)/i, 'pull-up-elastik'],
  [/(pull|chin).?up|kropshæv/i, 'pull-up'],
  [/t-bar/i, 't-bar-row'],
  [/(etarms|enarms|one.?arm|single.?arm).*row/i, 'enarms-haandvaegtsrow'],
  [/row.*(bryst|chest|skrå|incline)|(bryst|chest|skrå|incline).*row|chest.?supported/i, 'skraabaenk-haandvaegtsrow'],
  [/row/i, 'rows'],
  [/face pull/i, 'face-pull'],
  [/skulderpres|shoulder press/i, 'skulderpres'],
  [/skrå.*pres|incline.*press/i, 'skraapres-haandvaegt'],
  [/bænkpres|bench|armstræk|push-?up/i, 'baenkpres-eller-armstraekninger'],
  [/pushdown/i, 'triceps-pushdown'],
  [/triceps/i, 'overhead-triceps-extension'],
  [/curl/i, 'biceps-curl'],
  [/sideplank/i, 'sideplanke'],
  [/copenhagen/i, 'copenhagen-plank'],
  [/pallof/i, 'pallof-press'],
  [/dead ?bug/i, 'dead-bug'],
  [/crunch|mavebøjning|sit-?up/i, 'crunch'],
];

/** Illustrationen til en øvelse eller et mobilitetspunkt: på id, ellers på navnet. */
export function illustrationFor(id: string, name?: string): Illustration | undefined {
  if (ILLUSTRATIONS[id]) return ILLUSTRATIONS[id];
  const hit = name && BY_NAME.find(([re]) => re.test(name));
  return hit ? ILLUSTRATIONS[hit[1]] : undefined;
}
