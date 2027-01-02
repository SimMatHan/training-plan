// Tændstiksmænd til øvelsesillustrationer. En stilling er vinkler for hvert kropsled (set fra
// siden, figuren vender mod højre) plus ét led, der står fast på et bestemt punkt (fx foden på
// gulvet). Animationen interpolerer vinklerne, så lemmerne bevarer deres længde, og det faste led
// bliver stående.
//
// Vinkler er absolutte i grader: 0 = lige ned, 90 = frem (mod højre), 180 = lige op, -90 = bagud.

export type Point = readonly [number, number];

export type Joint =
  | 'head'
  | 'neck'
  | 'shoulder'
  | 'spine'
  | 'hip'
  | 'elbowN'
  | 'wristN'
  | 'elbowF'
  | 'wristF'
  | 'kneeN'
  | 'ankleN'
  | 'toeN'
  | 'kneeF'
  | 'ankleF'
  | 'toeF';

/** Vinkler for én stilling. N = nærmeste side (tegnes tydeligt), F = fjerneste (tegnes svagt). */
export interface Angles {
  torso: number;
  /** Hovedets hældning i forhold til kroppen. */
  head?: number;
  uaN: number;
  laN: number;
  uaF: number;
  laF: number;
  thN: number;
  shN: number;
  ftN?: number;
  thF: number;
  shF: number;
  ftF?: number;
  /** Ryggens krumning midt på: positiv = rund ryg (kat), negativ = svaj (ko). 0 = ret. */
  curve?: number;
}

type Limb = 'armN' | 'armF' | 'legN' | 'legF';
export type Segment = 'uaN' | 'laN' | 'uaF' | 'laF' | 'thN' | 'shN' | 'thF' | 'shF';

export interface Pose extends Angles {
  /** Leddet der står fast, og hvor. */
  anchor: Joint;
  at: Point;
  /**
   * Håndled eller ankler, der skal stå på et bestemt punkt, også mens resten bevæger sig (foden på gulvet, hånden på
   * væggen). Albuen eller knæet lægges den vej, lemmets vinkler peger.
   */
  pins?: Partial<Record<Limb, Point>>;
  /** Forkortede led: 1 = fuld længde, mindre = ledet peger mod eller væk fra den, der kigger. */
  short?: Partial<Record<Segment, number>>;
}

export type Skeleton = Record<Joint, Point>;

// Segmentlængder i viewBox-enheder (200 × 160, gulvet ved y = 150).
export const LEN = { torso: 40, shoulder: 35, neck: 5, head: 8, upperArm: 21, forearm: 20, thigh: 33, shin: 31, foot: 10 } as const;

const rad = (deg: number) => (deg * Math.PI) / 180;
const step = ([x, y]: Point, deg: number, len: number): Point => [x + Math.sin(rad(deg)) * len, y + Math.cos(rad(deg)) * len];

/** Ledets længde i stillingen, efter evt. forkortning. */
export function segmentLength(pose: Pose, key: Segment): number {
  const full = { ua: LEN.upperArm, la: LEN.forearm, th: LEN.thigh, sh: LEN.shin }[key.slice(0, 2) as 'ua' | 'la' | 'th' | 'sh'];
  return full * (pose.short?.[key] ?? 1);
}

/** Leddenes placering, når hoften står i (0, 0). */
function fromHip(a: Pose): Skeleton {
  const hip: Point = [0, 0];
  const shoulder = step(hip, a.torso, LEN.shoulder);
  const neck = step(hip, a.torso, LEN.torso);
  const head = step(neck, a.torso + (a.head ?? 0), LEN.neck + LEN.head);
  const elbowN = step(shoulder, a.uaN, segmentLength(a, 'uaN'));
  const elbowF = step(shoulder, a.uaF, segmentLength(a, 'uaF'));
  const kneeN = step(hip, a.thN, segmentLength(a, 'thN'));
  const kneeF = step(hip, a.thF, segmentLength(a, 'thF'));
  const ankleN = step(kneeN, a.shN, segmentLength(a, 'shN'));
  const ankleF = step(kneeF, a.shF, segmentLength(a, 'shF'));
  // Midt på ryggen, forskudt på tværs af kroppen (bagud ved rund ryg).
  const middle = step(hip, a.torso, LEN.torso / 2);
  return {
    hip,
    spine: step(middle, a.torso + 90, a.curve ?? 0),
    shoulder,
    neck,
    head,
    elbowN,
    elbowF,
    wristN: step(elbowN, a.laN, segmentLength(a, 'laN')),
    wristF: step(elbowF, a.laF, segmentLength(a, 'laF')),
    kneeN,
    kneeF,
    ankleN,
    ankleF,
    toeN: step(ankleN, a.ftN ?? 90, LEN.foot),
    toeF: step(ankleF, a.ftF ?? 90, LEN.foot),
  };
}

/** Mellemleddet (knæ eller albue) og endeleddet, når lemmet skal nå fra `root` til `target`. */
function reach(root: Point, target: Point, upper: number, lower: number, hint: number): [Point, Point] {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  // Er punktet for langt væk, strækkes lemmet helt ud mod det; længderne holdes altid.
  const d = Math.min(upper + lower - 1e-6, Math.max(Math.abs(upper - lower) + 1e-6, Math.hypot(dx, dy)));
  const dir = (Math.atan2(dx, dy) * 180) / Math.PI;
  const bend = (Math.acos(Math.min(1, Math.max(-1, (upper ** 2 + d ** 2 - lower ** 2) / (2 * upper * d)))) * 180) / Math.PI;
  const off = (deg: number) => 1 - Math.cos(rad(deg - hint));
  const angle = off(dir + bend) < off(dir - bend) ? dir + bend : dir - bend;
  return [step(root, angle, upper), step(root, dir, d)];
}

/** Skelettet for en stilling, flyttet så det faste led står på sit punkt, og med hænder og fødder på deres. */
export function solve(pose: Pose): Skeleton {
  const s = fromHip(pose);
  const [ax, ay] = s[pose.anchor];
  const dx = pose.at[0] - ax;
  const dy = pose.at[1] - ay;
  const out = Object.fromEntries(Object.entries(s).map(([k, [x, y]]) => [k, [x + dx, y + dy]])) as unknown as Skeleton;
  for (const side of ['N', 'F'] as const) {
    const arm = pose.pins?.[`arm${side}`];
    if (arm) [out[`elbow${side}`], out[`wrist${side}`]] = reach(out.shoulder, arm, segmentLength(pose, `ua${side}`), segmentLength(pose, `la${side}`), pose[`ua${side}`]);
    const leg = pose.pins?.[`leg${side}`];
    if (leg) {
      [out[`knee${side}`], out[`ankle${side}`]] = reach(out.hip, leg, segmentLength(pose, `th${side}`), segmentLength(pose, `sh${side}`), pose[`th${side}`]);
      out[`toe${side}`] = step(out[`ankle${side}`], pose[`ft${side}`] ?? 90, LEN.foot);
    }
  }
  return out;
}

const ANGLE_KEYS = ['torso', 'head', 'uaN', 'laN', 'uaF', 'laF', 'thN', 'shN', 'ftN', 'thF', 'shF', 'ftF', 'curve'] as const;
const DEFAULTS: Partial<Record<(typeof ANGLE_KEYS)[number], number>> = { head: 0, ftN: 90, ftF: 90 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const lerpPoint = (a: Point, b: Point, t: number): Point => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Stillingen en brøkdel t (0–1) af vejen fra a til b. Det faste led og de fastholdte hænder og fødder følger a. */
export function blend(a: Pose, b: Pose, t: number): Pose {
  const out = { anchor: a.anchor, at: lerpPoint(a.at, b.at, t) } as Pose;
  for (const k of ANGLE_KEYS) (out as unknown as Record<string, number>)[k] = lerp(a[k] ?? DEFAULTS[k] ?? 0, b[k] ?? DEFAULTS[k] ?? 0, t);
  if (a.pins) out.pins = Object.fromEntries(Object.entries(a.pins).map(([k, p]) => [k, lerpPoint(p, b.pins?.[k as Limb] ?? p, t)]));
  if (a.short || b.short) {
    const keys = Object.keys({ ...a.short, ...b.short }) as Segment[];
    out.short = Object.fromEntries(keys.map((k) => [k, lerp(a.short?.[k] ?? 1, b.short?.[k] ?? 1, t)]));
  }
  return out;
}

/** Blød frem-og-tilbage: 0 → 1 → 0 over én periode, med et lille ophold i hver ende. */
export function pingPong(phase: number): number {
  const p = phase % 1;
  const x = p < 0.5 ? p * 2 : (1 - p) * 2;
  const held = Math.min(1, Math.max(0, (x - 0.08) / 0.84));
  return (1 - Math.cos(Math.PI * held)) / 2;
}
