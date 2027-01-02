// Logikken bag det nye UI: kategorier til ikonfliser, vægttrin og talhjul, rekorder.
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import planJson from '../plan/plan.v1.json';
import { PlanSchema } from '../shared/plan.schema';
import { resolveStrengthSession } from '../shared/resolve';
import { CATEGORY_LABEL, categoryOf, exerciseCategory, sessionCategory, type Category } from '../src/logic/category';
import { blend, pingPong, segmentLength, solve } from '../src/logic/figure';
import { ILLUSTRATIONS, illustrationFor } from '../src/logic/illustrations';
import { roundTarget, sidesDiffer, toRounds } from '../src/logic/rounds';
import { bestScore, nearestIndex, setScore, weightStep, wheelValues } from '../src/logic/wheel';

const plan = PlanSchema.parse(planJson);

describe('kategorier', () => {
  it('følger fokusområdet, i den rigtige rækkefølge', () => {
    expect(categoryOf('Baglår, ryg')).toBe('legs');
    expect(categoryOf('Core, hofte')).toBe('core');
    expect(categoryOf('Øvre ryg')).toBe('back');
    expect(categoryOf('Postur')).toBe('back');
    expect(categoryOf('Skuldre')).toBe('arms');
    expect(categoryOf('Arme')).toBe('arms');
    expect(categoryOf('Højre achilles (soleus)')).toBe('calf');
    expect(categoryOf('Venstre lyske')).toBe('legs');
    expect(categoryOf(undefined, 'Sideplanke')).toBe('core');
    expect(categoryOf(undefined, 'Noget ukendt')).toBe('legs');
  });

  it('giver alle planens øvelser en kategori fra deres plads', () => {
    expect(exerciseCategory(plan, 'rdl')).toBe('legs');
    expect(exerciseCategory(plan, 'enbens-tahaev')).toBe('calf');
    expect(exerciseCategory(plan, 'face-pull')).toBe('back');
    expect(exerciseCategory(plan, 'biceps-curl')).toBe('arms');
    expect(exerciseCategory(plan, 'lat-pulldown')).toBe('back');
  });

  it('giver sessioner en kategori efter type', () => {
    expect(sessionCategory({ kind: 'løb', colorKey: 'run' })).toBe('cardio');
    expect(sessionCategory({ kind: 'mobilitet', colorKey: 'mobility' })).toBe('mobility');
    expect(sessionCategory({ kind: 'styrke', colorKey: 'B' })).toBe('back');
    expect(sessionCategory({ kind: 'styrke', colorKey: 'A' })).toBe('legs');
    expect(sessionCategory({ kind: 'styrke', colorKey: 'C' })).toBe('strength-c');
    expect(sessionCategory({ kind: 'styrke', colorKey: 'D' })).toBe('strength-d');
  });

  it('har en farve-token for hver kategori i lys, mørk (system) og mørk (tvunget)', () => {
    const css = readFileSync(path.resolve(import.meta.dirname, '../src/styles/tokens.css'), 'utf8');
    const [light, systemDark, forcedDark] = [css.indexOf(':root,'), css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf("[data-theme='dark'] {")];
    const blocks = { light: css.slice(light, systemDark), systemDark: css.slice(systemDark, forcedDark), forcedDark: css.slice(forcedDark) };
    for (const c of Object.keys(CATEGORY_LABEL) as Category[]) {
      expect(blocks.light, c).toContain(`--cat-${c}:`);
      // Ben følger brandfarven, som selv skifter i mørk.
      if (c !== 'legs') for (const dark of [blocks.systemDark, blocks.forcedDark]) expect(dark, c).toContain(`--cat-${c}:`);
    }
  });
});

describe('talhjul', () => {
  it('bruger 2,5 kg for stang og kabel, 0,5 kg ellers', () => {
    expect(weightStep({ name: 'Rumænsk dødløft (RDL)' })).toBe(2.5);
    expect(weightStep({ name: 'Hip thrust' })).toBe(2.5);
    expect(weightStep({ name: 'Lat pulldown' })).toBe(2.5);
    expect(weightStep({ name: 'Enbens RDL' })).toBe(0.5);
    expect(weightStep({ name: 'Enbens hip thrust' })).toBe(0.5);
    expect(weightStep({ name: 'Skulderpres, håndvægt' })).toBe(0.5);
  });

  it('har plads over værdien og sætter en skæv værdi ind', () => {
    const v = wheelValues({ value: 13.75, step: 2.5 });
    expect(v[0]).toBe(0);
    expect(v).toContain(13.75);
    expect(v.at(-1)).toBeGreaterThanOrEqual(40);
    expect(v).toEqual([...v].sort((a, b) => a - b));
    expect(wheelValues({ value: 60, step: 2.5 }).at(-1)).toBe(120);
    expect(wheelValues({ value: null, step: 1, floor: 5 })).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('finder nærmeste index', () => {
    expect(nearestIndex([null, 2.5, 5, 7.5], 6)).toBe(2);
    expect(nearestIndex([null, 2.5, 5], null)).toBe(0);
    expect(nearestIndex([1, 2, 3], null)).toBe(0);
  });
});

describe('rekorder', () => {
  it('scorer vægt × reps, reps eller sekunder', () => {
    expect(setScore({ weight_kg: 16, reps: 8, seconds: null }, 'weight_reps')).toBe(128);
    expect(setScore({ weight_kg: null, reps: 8, seconds: null }, 'bodyweight_reps')).toBe(8);
    expect(setScore({ weight_kg: null, reps: null, seconds: 30 }, 'time')).toBe(30);
    expect(bestScore([], 'time')).toBeNull();
    expect(
      bestScore(
        [
          { weight_kg: 16, reps: 8, seconds: null },
          { weight_kg: 18, reps: 6, seconds: null },
        ],
        'weight_reps',
      ),
    ).toBe(128);
  });
});

describe('runder for ensidige øvelser', () => {
  const tahaev = resolveStrengthSession(plan, 'styrke-a', 6).slots.flatMap((s) => s.exercises).find((e) => e.exercise.id === 'enbens-tahaev')!;

  it('samler højre og venstre i én runde pr. sæt', () => {
    const rounds = toRounds(tahaev.rows);
    expect(tahaev.rows).toHaveLength(6);
    expect(rounds.map((r) => r.setNo)).toEqual([1, 2, 3]);
    expect(rounds[0].rows.map((r) => r.side)).toEqual(['H', 'V']);
  });

  it('viser forskellige mål pr. side', () => {
    expect(roundTarget(toRounds(tahaev.rows)[0], 'weight_reps')).toBe('12 H / 10 V reps');
    const same = toRounds([
      { setNo: 1, side: 'H', reps: { min: 8, max: 8 }, optional: false },
      { setNo: 1, side: 'V', reps: { min: 8, max: 8 }, optional: false },
    ]);
    expect(roundTarget(same[0], 'weight_reps')).toBe('8 reps');
  });

  it('opdager forskellige tal på siderne', () => {
    const log = (side: 'H' | 'V', weight_kg: number) => ({ set_no: 1, side, weight_kg, reps: 8, seconds: null });
    expect(sidesDiffer([log('H', 10), log('V', 10)])).toBe(false);
    expect(sidesDiffer([log('H', 10), log('V', 12)])).toBe(true);
    expect(sidesDiffer([log('H', 10)])).toBe(false);
  });
});

describe('øvelsesillustrationer', () => {
  const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it('findes for alle planens øvelser og mobilitetspunkter', () => {
    const missing = [...plan.exercises.map((e) => [e.id, e.name]), ...(plan.mobility?.items ?? []).map((i) => [i.id, i.name])].filter(
      ([id, name]) => !illustrationFor(id, name),
    );
    expect(missing).toEqual([]);
  });

  it('genkender øvelser fra andre planer på navnet', () => {
    expect(illustrationFor('ukendt-id', 'Goblet split squat')).toBe(ILLUSTRATIONS['bulgarian-split-squat']);
    expect(illustrationFor('ukendt-id', 'Skråbænkspres, håndvægt')).toBe(ILLUSTRATIONS['skraapres-haandvaegt']);
    expect(illustrationFor('ukendt-id', 'Dead bug')).toBe(ILLUSTRATIONS['dead-bug']);
    expect(illustrationFor('ukendt-id', 'Noget helt andet')).toBeUndefined();
  });

  it('genkender øvelser og mobilitetspunkter fra senere planer på navnet', () => {
    const expected: [string, string][] = [
      ['Crosstrainer', 'crosstrainer'],
      ['Hofteflexor-march, elastik/vægt', 'hofteflexor-march'],
      ['Squat, kropsvægt', 'kropsvaegt-squat'],
      ['Goblet squat til kasse', 'goblet-squat'],
      ['Wall sit', 'wall-sit'],
      ['Band pull-apart', 'band-pull-apart'],
      ['Siddende benløft, strakte ben', 'siddende-benloeft'],
      ['Step-up med håndvægte', 'step-up'],
      ['Leg Curl', 'leg-curl'],
      ['Tåhæv, begge ben', 'tahaev-trin-strakt'],
      ['Kat–ko på alle fire', 'kat-ko'],
      ['Nedadvendt hund med hælpres', 'nedadgaaende-hund'],
      ['Lavt udfald, knæ i gulvet', 'lavt-udfald'],
      ['Halv spagat (hamstring-pyramide)', 'halv-split'],
      ['Dyb hukstilling med støtte', 'hukstilling-stoette'],
      ['Tråd nålen (liggende figur-4)', 'liggende-figur-4'],
      ['Ben op ad væg med mavevejrtrækning', 'ben-op-ad-vaeggen'],
      ['Adduktorklem, liggende', 'adduktorklem'],
      ['Adduktor-rock på alle fire, venstre ben ud', 'adduktor-rock'],
      ['Enbens tåhæv, bøjet knæ (håndvægt på knæet)', 'enbens-siddende-tahaev'],
      ['Enbens tåhæv, stående', 'enbens-tahaev'],
      ['Siddende tåhæv (bøjet knæ)', 'siddende-tahaev'],
      ['Tåhæv, bøjet knæ', 'siddende-tahaev'],
      ['Håndvægtsrow, brystet mod skråbænk', 'skraabaenk-haandvaegtsrow'],
      ['Chest supported row', 'skraabaenk-haandvaegtsrow'],
      ['Kabelrows eller håndvægtsrows', 'rows'],
      ['Skråbænkspres, håndvægt', 'skraapres-haandvaegt'],
      ['Etarms håndvægtsrow', 'enarms-haandvaegtsrow'],
      ['One arm dumbbell row', 'enarms-haandvaegtsrow'],
      ['Hofteabduktion i kabel, stående', 'kabel-hofteabduktion'],
      ['Ankel-rocks mod væg (knæ over tæer)', 'ankel-rock'],
      ['Suitcase carry (skridt pr. side)', 'suitcase-carry'],
      ['Rygstræk på 45°-bænk', 'rygstraek-45'],
      ['Knælende sidestræk (side af ryggen)', 'knaelende-sidestraek'],
      ['Liggende lændevrid', 'liggende-twist'],
      ['Psoas release med psoas-værktøj', 'psoas-release-vaerktoej'],
      ['Bulgarsk split squat', 'bulgarian-split-squat'],
      // Særlige udgaver må ikke falde tilbage til den brede: cossack er ikke en almindelig squat, pull-up ikke en pulldown.
      ['Cossack squat', 'cossack-squat'],
      ['Pull-up uden hjælp', 'pull-up'],
      ['Pull-up på chin assist', 'pull-up-elastik'],
      ['Lat pulldown', 'lat-pulldown'],
      ['Mavebøjning (crunch)', 'crunch'],
      ['Hip airplane, opvarmning', 'hip-airplane'],
      ['90/90 hofteskift', 'hofteskift-90-90'],
      ['90/90 udadrotation, pres i gulvet', 'hofte-9090-udadrotation-pres'],
      ['90/90 indadrotation, fodløft', 'hofte-9090-indadrotation-loeft'],
      ['Abductor weight shift, knælende', 'knaelende-hofteskub'],
    ];
    for (const [name, id] of expected) expect(illustrationFor('ukendt-id', name), name).toBe(ILLUSTRATIONS[id]);
  });

  it('findes for alle øvelser og mobilitetspunkter i Simons plan (version 19–34)', () => {
    // [id, navn] som planen har dem (list_ovelser og mobility.items).
    const v19: [string, string][] = [
      ['adduktorklem', 'Adduktorklem'], ['hip-thrust', 'Hip thrust'], ['dead-bug', 'Dead bug'], ['lat-pulldown', 'Lat pulldown'],
      ['rows', 'Kabelrows eller håndvægtsrows'], ['face-pull', 'Face pull'], ['enbens-tahaev', 'Enbens tåhæv, stående'],
      ['pallof-press', 'Pallof press'], ['copenhagen-plank', 'Copenhagen plank, venstre side'], ['sideplanke', 'Sideplanke'],
      ['skraapres-haandvaegt', 'Skråbænkspres, håndvægt'], ['baenkpres-eller-armstraekninger', 'Bænkpres eller armstrækninger'],
      ['skulderpres', 'Skulderpres, håndvægt'], ['triceps-pushdown', 'Triceps pushdown'], ['prone-y-t', 'Prone Y-T på skråbænk'],
      ['hip-airplane', 'Hip airplane'], ['enbens-hip-thrust', 'Enbens hip thrust'], ['glideskinne-leg-curl', 'Glideskinne leg curl'],
      ['pull-up-elastik', 'Pull-up med elastik'], ['t-bar-row', 'T-bar row'], ['hammer-curl', 'Hammer curl'],
      ['overhead-triceps-extension', 'Overhead triceps extension'], ['siddende-tahaev', 'Siddende tåhæv (bøjet knæ)'],
      ['crosstrainer', 'Crosstrainer'], ['march-elastik', 'Hofteflexor-march, elastik/vægt'], ['leg-curl', 'Leg Curl'],
      ['glute-bridge', 'Bro (glute bridge)'], ['kropsvaegt-squat', 'Squat, kropsvægt'], ['tahaev-begge-ben', 'Tåhæv, begge ben'],
      ['band-pull-apart', 'Band pull-apart'], ['enbens-rdl-2', 'Enbens RDL'], ['goblet-squat', 'Goblet squat til kasse'],
      ['step-up', 'Step-up med håndvægte'], ['wall-sit', 'Wall sit'], ['siddende-benloeft', 'Siddende benløft, strakte ben'],
      ['enbens-siddende-tahaev', 'Enbens tåhæv, bøjet knæ (håndvægt på knæet)'],
      ['skraabaenk-haandvaegtsrow', 'Håndvægtsrow, brystet mod skråbænk'],
      ['yoga-kat-ko', 'Kat–ko på alle fire'], ['yoga-nedadvendt-hund', 'Nedadvendt hund med hælpres'],
      ['yoga-lavt-udfald', 'Lavt udfald, knæ i gulvet'], ['yoga-halv-spagat', 'Halv spagat (hamstring-pyramide)'],
      ['yoga-hukstilling', 'Dyb hukstilling med støtte'], ['yoga-traad-naalen', 'Tråd nålen (liggende figur-4)'],
      ['yoga-ben-op-ad-vaeg', 'Ben op ad væg med mavevejrtrækning'], ['daglig-adduktor-rock', 'Adduktor-rock på alle fire, venstre ben ud'],
      ['daglig-siddende-benloeft', 'Siddende benløft, strakte ben'], ['daglig-adduktorklem', 'Adduktorklem, liggende'],
      // Kommet til i version 23.
      ['kabel-hofteabduktion', 'Hofteabduktion i kabel, stående'], ['enarms-haandvaegtsrow', 'Etarms håndvægtsrow'],
      ['daglig-ankel-rock', 'Ankel-rocks mod væg (knæ over tæer)'],
      // Kommet til i version 25 (mod Prag).
      ['bulgarsk-split-squat', 'Bulgarsk split squat'], ['suitcase-carry', 'Suitcase carry (skridt pr. side)'],
      ['rygstraek-45', 'Rygstræk på 45°-bænk'], ['daglig-knaelende-sidestraek', 'Knælende sidestræk (side af ryggen)'],
      ['daglig-laendevrid', 'Liggende lændevrid'], ['daglig-psoas-release', 'Psoas release med psoas-værktøj'],
      // Kommet til frem mod version 34.
      ['cossack-squat', 'Cossack squat'], ['hip-airplane-opv', 'Hip airplane, opvarmning'], ['pull-up', 'Pull-up uden hjælp'],
      ['crunch', 'Mavebøjning (crunch)'], ['hofte-9090-udadrotation-pres', '90/90 udadrotation, pres i gulvet'],
      ['hofte-9090-indadrotation-loeft', '90/90 indadrotation, fodløft'], ['daglig-hofte-9090', '90/90 hofteskift'],
      ['daglig-abductor-weight-shift', 'Abductor weight shift, knælende'], ['daglig-hip-airplane', 'Hip airplane'],
    ];
    expect(v19.filter(([id, name]) => !illustrationFor(id, name)).map(([id]) => id)).toEqual([]);
  });

  it('bevarer lemmernes længde og det faste led gennem hele bevægelsen', () => {
    for (const ill of Object.values(ILLUSTRATIONS)) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const pose = blend(ill.from, ill.to, t);
        const s = solve(pose);
        expect(dist(s.hip, s.kneeN)).toBeCloseTo(segmentLength(pose, 'thN'), 6);
        expect(dist(s.kneeN, s.ankleN)).toBeCloseTo(segmentLength(pose, 'shN'), 6);
        expect(dist(s.shoulder, s.elbowF)).toBeCloseTo(segmentLength(pose, 'uaF'), 6);
        expect(dist(s.elbowF, s.wristF)).toBeCloseTo(segmentLength(pose, 'laF'), 6);
        expect(s[pose.anchor][0]).toBeCloseTo(pose.at[0], 6);
        expect(s[pose.anchor][1]).toBeCloseTo(pose.at[1], 6);
      }
    }
  });

  it('holder fastholdte hænder og fødder på deres punkt', () => {
    const { from, to } = ILLUSTRATIONS['bulgarian-split-squat'];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(dist(solve(blend(from, to, t)).ankleF, [56, 112])).toBeLessThan(0.01);
  });

  it('går aldrig gennem gulvet', () => {
    const below: string[] = [];
    for (const [id, ill] of Object.entries(ILLUSTRATIONS))
      for (const t of [0, 0.25, 0.5, 0.75, 1])
        for (const [joint, [, y]] of Object.entries(solve(blend(ill.from, ill.to, t))))
          // Gulvet er y = 150; stregen er 6 bred (midten højst 147) og hovedets radius 8. Halvanden enhed kan ikke ses.
          if (y > (joint === 'head' ? 143.5 : 148.5)) below.push(`${id} ${joint} ${t}`);
    expect(below).toEqual([]);
  });

  it('bevæger sig blødt frem og tilbage med ophold i enderne', () => {
    expect(pingPong(0)).toBe(0);
    expect(pingPong(0.5)).toBeCloseTo(1, 6);
    expect(pingPong(1)).toBe(0);
    expect(pingPong(0.25)).toBeGreaterThan(0.4);
  });
});

describe('reglerne for koden', () => {
  const src = path.resolve(import.meta.dirname, '../src');
  const files = globSync('**/*.{ts,tsx}', { cwd: src }).map((f) => [f, readFileSync(path.join(src, f), 'utf8')] as const);
  const using = (re: RegExp) => files.filter(([, code]) => re.test(code)).map(([f]) => f);

  it('bruger kun de ikontykkelser, der er med i buildet (slimIcons i vite.config.ts)', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(using(/weight[=:][^\n]*['"](thin|light|duotone)['"]/)).toEqual([]);
  });

  it('har intet glas uden for tokens og utilities', () => {
    expect(using(/backdropFilter|backdrop-blur|\[backdrop-filter/)).toEqual([]);
  });
});
