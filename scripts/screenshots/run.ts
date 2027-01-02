// Screenshots af alle skærme i 390 × 844, lys og mørk, til screenshots/.
//
//   npm run screenshots              # alle
//   npm run screenshots -- logning   # kun dem hvis navn indeholder "logning"
//
// Starter Vite i dev-tilstand og svarer selv på /api med data fra fixtures.ts (Simon, mandag i uge 6),
// så der hverken skal bruges Worker, D1 eller passkey. Uret står fast på fixtures.NOW.
// På Linux findes SF Pro ikke; Inter bruges som stedfortræder, hvis den er installeret. Bundens safe-area
// efterlignes (34 px). Toppen er 0: appen starter under iOS' faste statuslinje (status-bar-style default).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page, type Route } from 'playwright';
import { createServer } from 'vite';
import { dateOfDay } from '../../shared/resolve';
import * as f from './fixtures';

// SCREENSHOT_DIR: læg billederne et andet sted (fx for at sammenligne før og efter).
const OUT = path.resolve(process.env.SCREENSHOT_DIR ?? path.join(import.meta.dirname, '../../screenshots'));
const filter = process.argv.slice(2);

type Scenario = {
  name: string;
  full?: boolean;
  loggedOut?: boolean;
  /** Planen med en yogarutine mandag i uge 6. */
  yoga?: boolean;
  /** Planen med mobilitetsblokken som morgenrunde. */
  rounds?: boolean;
  /** Stigende morgenscorer og et morgenspørgsmål (fixtures.painRising). */
  rising?: boolean;
  /** Planen uden "mobilitet"-session (fixtures.planWithoutMobilitySession). */
  noMobilitySession?: boolean;
  /** Eksempelmål, milepæle og COROS-målinger (fixtures.goals …). */
  goals?: boolean;
  /** COROS: forbundet med daglige målinger og et løb fra uret, eller delvist hentet. */
  coros?: 'forbundet' | 'delvist' | 'udløbet';
  /** Withings: forbundet med vejninger, eller en server der ikke er sat op. Ellers klar til login. */
  withings?: 'forbundet' | 'opsætning';
  /** Ugen har ingen planlagte pas. */
  emptyWeek?: boolean;
  /** Lysken gul ved seneste session (fixtures.painYellow). */
  painYellow?: boolean;
  /** Morgenscoren efter ugens sidste løb er gul eller rød. */
  morning?: 'gul' | 'rød';
  /** Et forslag til planen venter på godkendelse. */
  proposal?: boolean;
  /** Atleten har ikke et COROS-ur. */
  noWatch?: boolean;
  viewport?: { width: number; height: number };
  /** Computer: 1440 × 900, mus i stedet for finger, ingen safe-area. */
  desktop?: boolean;
  run: (page: Page) => Promise<void>;
};

/** Starter yogarutinen og spoler `sec` sekunder frem (uret står ellers stille). */
async function playYoga(page: Page, sec: number, pause = false) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start yoga' }).click();
  await page.getByRole('button', { name: 'Start rutinen' }).click();
  await page.clock.setFixedTime(new Date(Date.parse(f.NOW) + sec * 1000));
  if (pause) await page.getByRole('button', { name: 'Pause' }).first().click();
  await page.waitForTimeout(400);
}

/** Åbner dagens mobilitetssession fra I dag. Tirsdag (løb): mobiliteten vises ikke på styrkedage. */
async function openMobility(page: Page) {
  await page.clock.setFixedTime(new Date(Date.parse(f.NOW) + 86_400_000));
  await page.goto('/');
  await page.getByRole('button', { name: /^Start mobilitet/ }).click();
  await page.getByRole('group', { name: 'Vis mobilitetsblokken som' }).waitFor();
}

async function startSession(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.waitForURL(/\/session\//);
}

/** I dag på en løbedag (onsdag i uge 6), med eller uden dagens løb fra uret. */
async function runDay(page: Page, measured = true) {
  await page.clock.setFixedTime(new Date(Date.parse(f.NOW) + 2 * 86_400_000 + 9 * 3_600_000));
  await watchRuns(page, measured ? [f.todaysRun, ...f.corosActivities] : f.corosActivities);
  await page.goto('/');
}

/** Uret har målt `all`; som standard også et løb i dag (onsdag), der ikke er logget. */
async function watchRuns(page: Page, all = [f.todaysRun, ...f.corosActivities]) {
  await page.route('**/coros/activities*', (r) => {
    const date = new URL(r.request().url()).searchParams.get('date');
    return r.fulfill({ json: all.filter((a) => !date || a.date === date) });
  });
}

/** I dag med dagens styrke. Start skal kunne ses over fanebjælken uden at rulle. */
async function today(page: Page) {
  await page.goto('/');
  const start = page.getByRole('button', { name: 'Start session' });
  await start.waitFor();
  await page.waitForTimeout(600);
  const button = (await start.boundingBox())!;
  const bar = (await page.getByRole('navigation', { name: 'Hovedmenu' }).boundingBox())!;
  if (button.y + button.height > bar.y) throw new Error(`Start session ligger bag fanebjælken (${button.y + button.height} > ${bar.y})`);
}

/** I dag, `days` dage efter mandag i uge 6. */
async function atDay(page: Page, days: number, path = '/') {
  await page.clock.setFixedTime(new Date(Date.parse(f.NOW) + days * 86_400_000));
  await page.goto(path);
}

async function toFirstExercise(page: Page) {
  await startSession(page);
  await page.getByRole('heading', { name: /Rumænsk dødløft/ }).waitFor();
  // Sidste gangs tal er forslagene, ✓ gemmer: vent til de er indlæst.
  await page.getByText('50 kg × 8').first().waitFor();
}

/** Logningen med mobiliteten lavet før: første øvelse står lige under scenen, som i designet. */
async function readyToLift(page: Page) {
  await startSession(page);
  await page.getByRole('checkbox').first().waitFor({ state: 'attached' });
  for (const box of await page.getByRole('checkbox').all()) await box.check({ force: true });
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByText('50 kg × 8').first().waitFor();
}

/** Trykker ✓ på alle sæt, der mangler, og springer pauserne over. */
async function finishAllSets(page: Page) {
  const skip = page.getByRole('button', { name: 'Spring over' });
  for (;;) {
    const open = page.locator('button[aria-label$="færdigt"][aria-pressed="false"]');
    if ((await open.count()) === 0) break;
    await open.first().click();
    if (await skip.isVisible()) await skip.click();
  }
}

/** iPhones tastatur: den synlige viewport bliver 336 px lavere, mens et felt har fokus. */
const fakeKeyboard = `{
  const vv = window.visualViewport;
  const open = () => document.activeElement?.matches('input[type=text], textarea');
  Object.defineProperty(vv, 'height', { get: () => window.innerHeight - (open() ? 336 : 0) });
  for (const e of ['focusin', 'focusout']) document.addEventListener(e, () => setTimeout(() => vv.dispatchEvent(new Event('resize'))));
}`;

/** En øvelse på logningssiden (kortet), scrollet op under topbjælken. */
async function toExercise(page: Page, name: RegExp) {
  await toFirstExercise(page);
  const card = page.getByRole('article', { name });
  await card.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.evaluate('window.scrollBy(0, -128)');
  return card;
}

/** En ny bruger: ingen plan, logs, monitors, tests eller mål. */
async function newUser(page: Page, path: string) {
  const empty: Record<string, unknown> = { '/plan/active': null, '/plan/versions': [], '/sync/pull': { changes: {}, cursor: null }, '/profile': { ...f.profile, monitors: [], mobilityTests: [], thresholdHr: null, claudeCoros: false, usesCoros: false } };
  for (const [route, json] of Object.entries(empty)) await page.route(`**/api/a/simon${route}*`, (r) => r.fulfill({ json }));
  await page.goto(path);
}

const scenarios: Scenario[] = [
  { name: 'dev-ui', full: true, run: (p) => p.goto('/dev/ui').then(() => undefined) },
  {
    name: 'dev-figurer-udvalgt',
    full: true,
    run: (p) =>
      p.goto(`/dev/figurer?vis=${process.env.FIGURER ?? 'copenhagen-plank,sideplanke,glideskinne-leg-curl,step-down,pull-up-elastik,psoas-release'}`).then(() => p.getByText('Figurer').waitFor()),
  },
  { name: 'dev-figurer', full: true, run: (p) => p.goto('/dev/figurer').then(() => p.getByText('Figurer').waitFor()) },
  { name: '1-logning-mobilitet', run: startSession },
  { name: '2-logning', run: toFirstExercise },
  {
    name: '3-logning-pause',
    run: async (p) => {
      await toFirstExercise(p);
      await p.getByRole('button', { name: /Sæt 1.*færdigt/ }).first().click();
      await p.getByRole('timer').waitFor();
    },
  },
  { name: '2b-logning-klar', run: readyToLift },
  {
    // Som designet: første sæt er lavet, og pausen kører.
    name: '3b-logning-pause-klar',
    run: async (p) => {
      await readyToLift(p);
      await p.getByRole('button', { name: 'Sæt 1 færdigt' }).first().click();
      await p.clock.setFixedTime(new Date(Date.parse(f.NOW) + 20_000));
      await p.getByText('1:10').waitFor();
    },
  },
  {
    // Pausen dækker aldrig næste sæt, heller ikke som den store ring.
    name: '3c-logning-pause-stor',
    run: async (p) => {
      await readyToLift(p);
      await p.getByRole('button', { name: 'Sæt 1 færdigt' }).first().click();
      await p.getByRole('button', { name: /^Vis pausen stort/ }).click();
      // Kaster, hvis næste sæt ikke er rullet fri af pausen.
      await p.waitForFunction(`document.querySelector('[data-next-set]').getBoundingClientRect().bottom <= document.querySelector('[role=timer]').getBoundingClientRect().top`);
      await p.waitForTimeout(400);
    },
  },
  {
    name: '3d-logning-tastatur',
    run: async (p) => {
      await readyToLift(p);
      await p.evaluate(fakeKeyboard);
      await p.getByRole('button', { name: 'Sæt 1 færdigt' }).first().click();
      await p.getByRole('textbox', { name: 'Sæt 2, kg' }).first().click();
      await p.waitForTimeout(500);
      // Hvor tastaturet ligger på telefonen.
      await p.evaluate(`document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:auto 0 0;height:336px;background:#8e8e93;z-index:99"></div>')`);
    },
  },
  {
    name: '4-logning-rekord',
    run: async (p) => {
      const card = await toExercise(p, /Rumænsk dødløft/);
      await card.getByRole('textbox', { name: 'Sæt 1, kg' }).fill('55');
      await card.getByRole('button', { name: /Sæt 1.*færdigt/ }).click();
      await p.getByText('Ny rekord').waitFor();
      await p.getByRole('button', { name: 'Spring over' }).click();
      await card.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p.evaluate('window.scrollBy(0, -128)');
    },
  },
  {
    name: '4b-logning-runder',
    run: async (p) => {
      await toExercise(p, /Bulgarian split squat/);
    },
  },
  {
    name: '4c-logning-pr-side',
    run: async (p) => {
      const card = await toExercise(p, /Bulgarian split squat/);
      await card.getByRole('button', { name: /^Mere for/ }).click();
      await p.getByRole('switch', { name: /Forskellig vægt eller reps pr. side/ }).click();
      await p.getByRole('dialog').getByRole('button', { name: 'Luk' }).click();
      await card.getByRole('button', { name: /Sæt 1 venstre/ }).first().waitFor();
    },
  },
  {
    // En runde skal logge begge sider: en runde tæller først som lavet, når begge sider er det.
    name: '4d-runde-logger-begge-sider',
    run: async (p) => {
      const card = await toExercise(p, /Bulgarian split squat/);
      await card.getByRole('button', { name: /^Sæt 1 færdigt/ }).click();
      await p.getByRole('button', { name: 'Spring over' }).click();
      await p.getByText(/· 1 af 17 sæt/).waitFor();
      console.log('  runde logget på begge sider (1 af 17 sæt)');
    },
  },
  {
    name: '4e-illustration',
    run: async (p) => {
      await toFirstExercise(p);
      await p.getByRole('button', { name: /Se hvordan Rumænsk .* udføres/ }).click();
      await p.getByRole('dialog').waitFor();
    },
  },
  {
    name: '4f-hele-traeningen-logning',
    full: true,
    run: async (p) => {
      await toFirstExercise(p);
      await p.getByRole('button', { name: /^Sæt 1 færdigt/ }).first().click();
      await p.getByRole('button', { name: 'Spring over' }).click();
    },
  },
  {
    name: '4g-ekstra-saet',
    run: async (p) => {
      const card = await toExercise(p, /Rumænsk dødløft/);
      await card.getByRole('button', { name: 'Tilføj sæt' }).click();
      await card.getByText('ekstra').waitFor();
    },
  },
  {
    name: '4j-fjern-saet',
    run: async (p) => {
      const card = await toExercise(p, /Rumænsk dødløft/);
      const rows = card.getByRole('list', { name: /^Sæt,/ }).getByRole('listitem');
      const before = await rows.count();
      await card.getByRole('button', { name: /^Fjern sæt/ }).click();
      await card.getByRole('listitem').nth(before - 1).waitFor({ state: 'detached' });
    },
  },
  {
    name: '4k-flyt-oevelse',
    run: async (p) => {
      const card = await toExercise(p, /Rumænsk dødløft/);
      await card.getByRole('button', { name: /^Mere for/ }).click();
      await p.getByRole('dialog').getByText('Flyt ned', { exact: true }).click();
      await p.waitForTimeout(800);
    },
  },
  {
    name: '4l-eller-oevelse',
    run: async (p) => {
      await p.goto('/uge');
      await p.getByRole('link', { name: /Styrke B/ }).first().click();
      await p.getByRole('button', { name: 'Start session' }).click();
      const card = p.getByRole('article', { name: /Kabelrows/ }).first();
      await card.getByRole('button', { name: 'Håndvægtsrows', exact: true }).click();
      await card.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p.evaluate('window.scrollBy(0, -128)');
      await p.waitForTimeout(300);
    },
  },
  {
    name: '4i-saetur',
    run: async (p) => {
      const card = await toExercise(p, /Copenhagen plank/);
      await card.getByRole('button', { name: /Start uret, sæt 1/ }).first().click();
      await card.getByRole('timer').first().waitFor();
    },
  },
  {
    name: '4h-ekstra-oevelse',
    run: async (p) => {
      await toFirstExercise(p);
      await p.getByRole('button', { name: 'Tilføj øvelse' }).click();
      await p.getByRole('searchbox', { name: 'Søg i øvelser' }).fill('face');
      await p.getByRole('button', { name: /Face pull/ }).click();
      await p.getByRole('heading', { name: 'Face pull' }).waitFor();
      await p.waitForTimeout(600);
    },
  },
  {
    name: '6b-hele-traeningen-i-dag',
    run: async (p) => {
      await p.goto('/');
      await p.getByRole('button', { name: 'Se hele træningen' }).click();
      await p.getByRole('dialog').getByText('Rumænsk dødløft (RDL)').waitFor();
    },
  },
  { name: '5-logning-afslut', run: async (p) => {
      await startSession(p);
      await p.getByRole('button', { name: 'Afslut', exact: true }).click();
      await p.getByRole('heading', { name: 'Afslut Styrke A' }).waitFor();
    } },
  {
    // Alt er lavet, og ét sæt slog rekorden.
    name: '5b-logning-afslut-rekord',
    run: async (p) => {
      await readyToLift(p);
      await p.getByRole('article', { name: /Bulgarian split squat/ }).getByRole('textbox', { name: 'Sæt 1, kg' }).fill('14');
      await finishAllSets(p);
      await p.clock.setFixedTime(new Date(Date.parse(f.NOW) + 41 * 60_000));
      await p.getByRole('button', { name: 'Afslut', exact: true }).click();
      await p.getByRole('heading', { name: 'Styrke A er i hus' }).waitFor();
      await p.getByText('Ny rekord').waitFor();
      await p.waitForTimeout(900);
    },
  },
  {
    name: '5c-logning-afslut-valgt',
    full: true,
    run: async (p) => {
      await startSession(p);
      await p.getByRole('button', { name: 'Afslut', exact: true }).click();
      const plus = p.getByRole('button', { name: 'Én højere' });
      for (let i = 0; i < 4; i++) await plus.click();
      await p.getByRole('button', { name: 'RPE 7,5' }).click();
      await p.getByText(/^Gul:/).waitFor();
    },
  },
  {
    // Definition of done: en hel Styrke A logget med ✓ alene (sidste gangs tal), uden at tastaturet åbnes.
    name: '13-hel-styrke-a',
    run: async (p) => {
      await startSession(p);
      await p.getByRole('checkbox').first().waitFor({ state: 'attached' });
      await p.evaluate(`window.__keyboard = 0; addEventListener('focusin', (e) => { if (e.target.matches('input[type=text], textarea')) window.__keyboard++; });`);
      for (const box of await p.getByRole('checkbox').all()) await box.check({ force: true });
      await finishAllSets(p);
      await p.getByRole('button', { name: 'Afslut', exact: true }).click();
      await p.getByRole('group', { name: /venstre lyske under/ }).getByRole('button', { name: 'Én højere' }).click();
      await p.getByRole('button', { name: 'Gem og afslut' }).click();
      await p.waitForURL((u) => u.pathname === '/');
      await p.getByRole('button', { name: 'Vis session' }).waitFor();
      const keyboard = await p.evaluate('window.__keyboard');
      if (keyboard !== 0) throw new Error(`tastaturet blev åbnet ${keyboard} gange`);
      console.log('  hel Styrke A logget uden tastatur');
    },
  },
  { name: '14-ret-session', full: true, run: (p) => p.goto('/plan/styrke-a?uge=6').then(() => p.getByRole('heading', { name: 'Ret Styrke A' }).waitFor()) },
  {
    name: '14b-ret-oevelse',
    run: async (p) => {
      await p.goto('/plan/styrke-a?uge=6');
      await p.getByRole('button', { name: /Rumænsk dødløft/ }).click();
      await p.getByRole('button', { name: 'Sæt: flere', exact: true }).click();
      await p.getByRole('dialog').getByText('Pause').waitFor();
    },
  },
  {
    name: '14c-ret-aendringer',
    run: async (p) => {
      await p.goto('/plan/styrke-a?uge=6');
      await p.getByRole('button', { name: /Rumænsk dødløft/ }).click();
      await p.getByRole('button', { name: 'Sæt: flere', exact: true }).click();
      await p.getByRole('dialog').getByRole('button', { name: 'Luk' }).click();
      await p.getByRole('button', { name: 'Flyt 6 op' }).click();
      await p.getByText('Ændringer', { exact: true }).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    },
  },
  {
    name: '14d-tilfoej-oevelse',
    run: async (p) => {
      await p.goto('/plan/styrke-a?uge=6');
      await p.getByRole('button', { name: 'Tilføj øvelse' }).click();
      await p.getByRole('dialog').getByText('Ny øvelse').waitFor();
    },
  },
  { name: '6-i-dag', coros: 'forbundet', rounds: true, run: (p) => today(p) },
  { name: '6-i-dag-hele', full: true, run: (p) => p.goto('/').then(() => p.getByRole('button', { name: /Start session/ }).waitFor()) },
  // I dag i de tilstande, der ændrer siden.
  { name: '6c-i-dag-gul', coros: 'forbundet', rounds: true, morning: 'gul', run: (p) => today(p) },
  { name: '6d-i-dag-roed', coros: 'forbundet', rounds: true, morning: 'rød', run: (p) => today(p) },
  { name: '6e-i-dag-hviledag', coros: 'forbundet', rounds: true, run: (p) => atDay(p, 1).then(() => p.getByRole('heading', { name: 'Hviledag' }).waitFor()) },
  { name: '6f-i-dag-forslag', coros: 'forbundet', rounds: true, proposal: true, run: (p) => today(p) },
  { name: '6g-i-dag-uden-ur', noWatch: true, proposal: true, run: (p) => today(p) },
  { name: '6h-i-dag-loebedag', coros: 'forbundet', rounds: true, run: (p) => atDay(p, 2).then(() => p.getByRole('button', { name: 'Start session' }).waitFor()) },
  { name: '6i-i-dag-morgenscore', coros: 'forbundet', rounds: true, rising: true, run: (p) => p.goto('/').then(() => p.getByRole('group', { name: /i morges/ }).waitFor()) },
  { name: '7-historik', run: (p) => p.goto('/historik').then(() => p.getByText('Rumænsk dødløft (RDL)').first().waitFor()) },
  {
    name: '7-historik-uger',
    run: async (p) => {
      await p.goto('/historik');
      await p.getByRole('button', { name: 'Uger' }).click();
      await p.getByRole('button', { name: /^Uge 2/ }).click();
      await p.getByText(/Sprunget over · Kalender\/tid/).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    },
  },
  {
    name: '19-fremgang',
    full: true,
    run: async (p) => {
      await p.goto('/historik');
      await p.getByRole('button', { name: 'Fremgang' }).click();
      await p.getByText('Typisk fremgang siden første gang').waitFor();
    },
  },
  {
    name: '19b-oevelse-styrke',
    run: async (p) => {
      await p.goto('/historik/oevelse/enbens-rdl');
      await p.getByRole('button', { name: 'Styrke' }).click();
      await p.getByText(/Beregnet 1RM samler/).waitFor();
    },
  },
  { name: '8-historik-oevelse', run: (p) => p.goto('/historik/oevelse/enbens-rdl').then(() => p.getByText('Bedste resultat').waitFor()) },
  { name: '8b-historik-oevelse-valgt', run: (p) => p.goto('/historik/oevelse/enbens-rdl').then(() => p.getByRole('button', { name: /5\. oktober/ }).click()).then(() => p.evaluate('scrollTo(0, 0)')) },
  { name: '8-historik-oevelse-hele', full: true, run: (p) => p.goto('/historik/oevelse/enbens-rdl').then(() => p.getByText('Bedste resultat').waitFor()) },
  { name: '9-uge', run: (p) => p.goto('/uge').then(() => p.getByText('Styrke A').first().waitFor()) },
  { name: '9-uge-hele', full: true, run: (p) => p.goto('/uge').then(() => p.getByText('Styrke A').first().waitFor()) },
  { name: '9-uge-forrige', run: (p) => p.goto('/uge?uge=5').then(() => p.getByRole('heading', { name: /Uge 5/ }).waitFor()) },
  { name: '9b-uge-onsdag', coros: 'forbundet', run: (p) => atDay(p, 2, '/uge').then(() => p.getByText('Styrke A').first().waitFor()) },
  {
    name: '9c-uge-menu',
    run: async (p) => {
      await p.goto('/uge');
      await p.getByRole('button', { name: 'Flyt eller spring over: Styrke B' }).first().click();
      await p.getByRole('dialog').waitFor();
    },
  },
  // Et planlagt pas, der ikke er begyndt.
  { name: '9d-pas-styrke', run: (p) => p.goto('/session/styrke-b?uge=6&dag=4').then(() => p.getByRole('button', { name: 'Start session' }).waitFor()) },
  { name: '9e-pas-loeb', run: (p) => p.goto('/session/t2?uge=6&dag=3').then(() => p.getByRole('button', { name: 'Log løbet' }).waitFor()) },
  // Log: med et løb fra uret, uden ur, og uden plan.
  { name: '9j-pas-yoga', yoga: true, run: (p) => p.goto('/session/yoga?uge=6&dag=1').then(() => p.getByRole('heading', { name: 'Rutinen' }).waitFor()) },
  { name: '9k-pas-mobilitetsblok', run: (p) => p.goto('/session/styrke-b?uge=6&dag=4').then(() => p.getByRole('button', { name: /Mobilitetsblok/ }).click()) },
  { name: '9i-pas-loeb-meter', run: (p) => p.goto('/session/i-a?uge=9&dag=3').then(() => p.getByText('6 × 800 m').waitFor()) },
  { name: '9f-log', coros: 'forbundet', run: (p) => watchRuns(p).then(() => atDay(p, 2, '/log')).then(() => p.getByText('Log det').waitFor()) },
  { name: '9g-log-uden-ur', noWatch: true, run: (p) => p.goto('/log').then(() => p.getByRole('heading', { name: 'Kroppen' }).waitFor()) },
  { name: '9h-log-loeb', rounds: true, run: (p) => atDay(p, 2, '/log').then(() => p.getByRole('button', { name: /Løb/ }).first().click()).then(() => p.getByText('Planens løb i dag').waitFor()) },
  {
    name: '9l-log-spinning',
    run: async (p) => {
      await p.goto('/log');
      await p.getByRole('button', { name: /^Spinning/ }).click();
      await p.getByRole('button', { name: 'Start Spinning' }).click();
      await p.getByRole('button', { name: /Gem|Afslut/ }).first().waitFor();
    },
  },
  { name: '17-kalender', run: (p) => p.goto('/kalender').then(() => p.getByText('November i tal').waitFor()) },
  { name: '17b-kalender-forrige', full: true, run: (p) => p.goto('/kalender?m=2026-10').then(() => p.getByText('Oktober i tal').waitFor()) },
  {
    // Dagens overblik for en lavet styrkesession (første session i uge 5): sæt, vægt, RPE og smerte.
    name: '18-dag',
    full: true,
    run: async (p) => {
      const week = f.plan.weeks.find((w) => w.weekNo === 5)!;
      const s = week.sessions.find((x) => f.plan.sessions.find((y) => y.id === x.sessionId)?.kind === 'styrke')!;
      await p.goto(`/dag/${dateOfDay(week, s.day)}`);
      await p.getByRole('link', { name: 'Åbn' }).first().waitFor();
    },
  },
  { name: '18b-dag-i-dag', full: true, run: (p) => p.goto('/dag/2026-11-02').then(() => p.getByRole('button', { name: /^Start/ }).first().waitFor()) },
  {
    name: '20-morgenspoergsmaal',
    rising: true,
    run: async (p) => {
      await p.goto('/');
      const q = p.getByRole('group', { name: 'Hvordan er venstre lyske i morges?' });
      await q.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p.evaluate('window.scrollBy(0, -80)');
    },
  },
  { name: '20b-uge-tendens', rising: true, run: (p) => p.goto('/uge').then(() => p.getByText(/morgenscorerne stiger/).waitFor()) },
  {
    name: '20c-overvaagning',
    run: async (p) => {
      await p.goto('/indstillinger');
      const h = p.getByRole('heading', { name: 'Smerte', exact: true });
      await h.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await p.evaluate('window.scrollBy(0, -120)');
    },
  },
  { name: '10-indstillinger', full: true, run: (p) => p.goto('/indstillinger').then(() => p.getByText('Version 1').first().waitFor()) },
  { name: '11-mobilitet', run: (p) => p.goto('/mobilitet').then(() => p.getByText('Knee-to-wall').first().waitFor()) },
  {
    name: '15-yoga-i-dag',
    yoga: true,
    run: async (p) => {
      await p.goto('/');
      await p.getByRole('button', { name: 'Start yoga' }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    },
  },
  {
    name: '15b-yoga-oversigt',
    yoga: true,
    full: true,
    run: async (p) => {
      await p.goto('/');
      await p.getByRole('button', { name: 'Start yoga' }).click();
      await p.getByRole('button', { name: 'Start rutinen' }).waitFor();
    },
  },
  { name: '15c-yoga-afspiller', yoga: true, run: (p) => playYoga(p, 95) },
  { name: '15c2-yoga-naeste-oevelse', yoga: true, run: (p) => playYoga(p, 119) },
  { name: '15d-yoga-skift-side', yoga: true, run: (p) => playYoga(p, 192) },
  {
    name: '15e-yoga-cast',
    yoga: true,
    run: async (p) => {
      await playYoga(p, 95);
      await p.getByRole('button', { name: 'Vis på TV' }).click();
      await p.getByRole('button', { name: 'Start TV-visning' }).click();
      await p.getByText('TV’et er forbundet').waitFor();
    },
  },
  { name: '15f-yoga-lyd', yoga: true, run: async (p) => {
      await playYoga(p, 95);
      await p.getByRole('button', { name: 'Lyd' }).click();
      await p.getByRole('dialog').getByText('Lyde ved skift').waitFor();
    } },
  { name: '15g-yoga-liggende', yoga: true, viewport: { width: 844, height: 390 }, run: (p) => playYoga(p, 95) },
  { name: '15h-yoga-tv', yoga: true, viewport: { width: 1280, height: 720 }, run: (p) => p.goto(`/tv/${f.castToken}`).then(() => p.getByText('Tryk OK for lyd').waitFor()) },
  { name: '15i-yoga-tv-kode', viewport: { width: 1280, height: 720 }, run: (p) => p.goto('/tv').then(() => p.getByRole('textbox', { name: 'Kode fra telefonen' }).waitFor()) },
  { name: '15j-yoga-faerdig', yoga: true, run: (p) => playYoga(p, 1300) },
  // Mobilitetsblokken i en mobilitetssession: afspilleren som standard, tjeklisten kan vælges.
  {
    name: '16-mobilitet-tjekliste',
    run: async (p) => {
      // Afspilleren er standard; tjeklisten vælges inde i den.
      await openMobility(p);
      await p.getByRole('button', { name: 'Tjekliste', exact: true }).click();
      await p.getByRole('button', { name: 'Afspiller', exact: true }).waitFor();
    },
  },
  {
    name: '16b-mobilitet-afspiller-oversigt',
    full: true,
    run: async (p) => {
      await openMobility(p);
      await p.getByRole('button', { name: 'Afspiller' }).click();
      await p.getByRole('button', { name: 'Start rutinen' }).waitFor();
    },
  },
  {
    name: '16c-mobilitet-afspiller',
    run: async (p) => {
      await openMobility(p);
      await p.getByRole('button', { name: 'Afspiller' }).click();
      await p.getByRole('button', { name: 'Start rutinen' }).click();
      await p.clock.setFixedTime(new Date(Date.parse(f.NOW) + 86_400_000 + 20_000));
      await p.waitForTimeout(400);
    },
  },
  {
    name: '16d-mobilitet-morgenrunde-i-dag',
    rounds: true,
    run: async (p) => {
      await p.clock.setFixedTime(new Date(Date.parse(f.NOW) + 86_400_000));
      await p.goto('/');
      await p.getByRole('button', { name: /^Start mobilitet/ }).waitFor();
    },
  },
  {
    // En plan uden "mobilitet"-session (som version 25): kortet med afspilleren skal stadig være der.
    name: '16f-mobilitet-uden-session',
    noMobilitySession: true,
    run: async (p) => {
      await p.clock.setFixedTime(new Date(Date.parse(f.NOW) + 86_400_000));
      await p.goto('/');
      await p.getByRole('button', { name: /^Start mobilitet/ }).click();
      await p.getByRole('button', { name: 'Start rutinen' }).waitFor();
    },
  },
  {
    name: '16e-mobilitet-morgenrunde-afspiller',
    rounds: true,
    run: async (p) => {
      await openMobility(p);
      await p.getByRole('button', { name: 'Start rutinen' }).waitFor();
    },
  },
  // Øvelserne, uden at noget startes. Planen begynder først senere: mobiliteten kan stadig tages.
  { name: '16g-mobilitet-oevelser', rounds: true, full: true, run: (p) => p.goto('/session/mobilitet').then(() => p.getByRole('button', { name: 'Jeg har lavet den' }).waitFor()) },
  { name: '16h-mobilitet-foer-planen', run: (p) => atDay(p, -50).then(() => p.getByRole('button', { name: /^Start mobilitet/ }).waitFor()) },
  // ─── Mål (eksempeldata) ──────────────────────────────────────────────────
  { name: '30-maal-tom', run: (p) => p.goto('/maal').then(() => p.getByRole('heading', { name: 'Ingen mål endnu' }).waitFor()) },
  { name: '30a-maal', goals: true, full: true, run: (p) => p.goto('/maal').then(() => p.getByText('Næste A-mål').waitFor()) },
  { name: '30b-maal-smerte-foerst', goals: true, painYellow: true, run: (p) => p.goto('/maal').then(() => p.getByText(/fremdrift kommer efter/).waitFor()) },
  {
    name: '30c-maal-detalje',
    goals: true,
    full: true,
    run: async (p) => {
      await p.goto('/maal');
      await p.getByText('Næste A-mål').click();
      await p.getByRole('heading', { name: 'Tendens' }).waitFor();
    },
  },
  {
    name: '30d-maal-vaegt-detalje',
    goals: true,
    full: true,
    run: async (p) => {
      await p.goto('/maal/10000000-0000-4000-8000-000000000002');
      await p.getByRole('heading', { name: 'Graf' }).waitFor();
    },
  },
  {
    name: '30e-maal-proces',
    goals: true,
    full: true,
    run: async (p) => {
      await p.goto('/maal/10000000-0000-4000-8000-000000000004');
      await p.getByRole('heading', { name: 'Procesmål' }).waitFor();
    },
  },
  { name: '30f-maal-tidslinje', goals: true, full: true, run: (p) => p.goto('/maal/tidslinje').then(() => p.getByText('denne uge', { exact: false }).first().waitFor()) },
  { name: '30g-maal-graf-km', goals: true, run: (p) => p.goto('/maal/graf/km').then(() => p.getByText('Løbet', { exact: true }).first().waitFor()) },
  { name: '30h-maal-graf-taerskel', goals: true, run: (p) => p.goto('/maal/graf/taerskel').then(() => p.getByText(/profilen siger 172/).waitFor()) },
  {
    name: '30i-maal-vaegt-hjul',
    goals: true,
    run: async (p) => {
      await p.goto('/maal');
      await p.getByRole('button', { name: 'Indtast vægt' }).click();
      await p.getByRole('spinbutton', { name: 'Vægt i kg' }).waitFor();
    },
  },
  {
    name: '30j-maal-nyt',
    full: true,
    run: async (p) => {
      await p.goto('/maal/ny');
      await p.getByLabel('Metrik').first().selectOption('none');
      await p.getByRole('heading', { name: 'Procesmål' }).waitFor();
    },
  },
  { name: '30k-maal-forslag', goals: true, run: (p) => p.goto('/maal/forslag/30000000-0000-4000-8000-000000000001').then(() => p.getByRole('button', { name: 'Godkend' }).waitFor()) },
  { name: '30l-i-dag-maalforslag', goals: true, full: true, run: (p) => p.goto('/').then(() => p.getByRole('list', { name: 'Forslag fra Claude' }).waitFor()) },
  {
    name: '30m-indstillinger-coros',
    goals: true,
    run: async (p) => {
      await p.goto('/indstillinger');
      const s = p.locator('#coros');
      await s.getByText('Løb fra uret').waitFor();
      await s.evaluate((e) => e.scrollIntoView({ block: 'start' }));
    },
  },
  {
    name: '30n-maal-desktop',
    goals: true,
    full: true,
    viewport: { width: 1280, height: 900 },
    run: (p) => p.goto('/maal').then(() => p.getByRole('heading', { name: 'Tidslinje' }).waitFor()),
  },
  // COROS forbundet: kortene med data, tomme tilstande og Datakilder.
  { name: '50-i-dag-coros', coros: 'forbundet', goals: true, full: true, run: (p) => p.goto('/').then(() => p.getByText('Tid i pulszoner').waitFor()) },
  { name: '50b-i-dag-tom', full: true, run: (p) => p.goto('/').then(() => p.getByRole('button', { name: 'Forbind COROS' }).waitFor()) },
  { name: '50c-datakilder', coros: 'delvist', goals: true, full: true, run: (p) => p.goto('/datakilder?coros=ok').then(() => p.getByText(/Dage uden data/).waitFor()) },
  { name: '50h-datakilder-withings', coros: 'forbundet', withings: 'forbundet', goals: true, full: true, run: (p) => p.goto('/datakilder?withings=ok').then(() => p.getByRole('button', { name: 'Hent fra Withings nu' }).waitFor()) },
  { name: '50i-datakilder-withings-opsaetning', withings: 'opsætning', full: true, run: (p) => p.goto('/datakilder').then(() => p.getByText('WITHINGS_CLIENT_ID').waitFor()) },
  { name: '50j-graf-vaegt-withings', withings: 'forbundet', goals: true, full: true, run: (p) => p.goto('/maal/graf/vaegt').then(() => p.getByRole('heading', { name: 'Muskelmasse' }).waitFor()) },
  { name: '50k-fremgang-withings', withings: 'forbundet', goals: true, full: true, run: (p) => p.goto('/maal').then(() => p.getByText('Muskelmasse').waitFor()) },
  { name: '50d-datakilder-tom', full: true, run: (p) => p.goto('/datakilder').then(() => p.getByRole('button', { name: 'Forbind COROS' }).waitFor()) },
  { name: '50e-dag-loeb-splits', coros: 'forbundet', full: true, run: (p) => p.goto(`/dag/${f.corosActivities[0].date}`).then(() => p.getByRole('columnheader', { name: 'Tempo' }).waitFor()) },
  { name: '50f-desktop-i-dag-coros', desktop: true, coros: 'forbundet', goals: true, full: true, run: (p) => p.goto('/').then(() => p.getByText('Hvilepuls').first().waitFor()) },
  { name: '50g-i-dag-tom-uge-login-udloebet', coros: 'udløbet', emptyWeek: true, full: true, run: (p) => p.goto('/').then(() => p.getByRole('button', { name: 'Log ind på COROS' }).waitFor()) },
  { name: '40p-desktop-i-dag-foldet', desktop: true, coros: 'forbundet', run: (p) => p.goto('/').then(() => p.getByRole('button', { name: /^Øvelser/ }).click()) },
  // Dagens løb hentet fra uret (onsdag): på I dag, udfyldt i løbet, og når COROS ikke har det endnu.
  { name: '50l-i-dag-loeb-fra-uret', coros: 'forbundet', goals: true, run: (p) => runDay(p).then(() => p.getByRole('button', { name: 'Giv smerte og RPE' }).waitFor()) },
  {
    name: '50m-loeb-fra-uret',
    coros: 'forbundet',
    full: true,
    run: async (p) => {
      await runDay(p);
      await p.getByRole('button', { name: 'Giv smerte og RPE' }).click();
      await p.getByRole('heading', { name: 'Fra uret' }).waitFor();
    },
  },
  {
    name: '50n-loeb-mangler-paa-uret',
    coros: 'forbundet',
    full: true,
    run: async (p) => {
      await runDay(p, false);
      await p.getByRole('button', { name: 'Start session' }).click();
      await p.getByRole('button', { name: 'Hent fra uret' }).waitFor();
    },
  },
  // Fremgang uden mål (kun km, styrke og en tom vægt), valg af øvelser, forudfyldt mål og km gennem hele planen.
  { name: '60-fremgang-uden-maal', full: true, run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Vælg øvelser' }).waitFor()) },
  { name: '60b-fremgang-med-maal', goals: true, coros: 'forbundet', full: true, run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Vælg øvelser' }).waitFor()) },
  {
    name: '60h-loeb-kun-paa-uret',
    coros: 'forbundet',
    run: async (p) => {
      const extra = [{ ...f.corosActivities[0], id: '9', date: '2026-10-30', distanceM: 5400, workoutUuid: null }];
      await p.route('**/coros/activities', (r) => r.fulfill({ json: [...f.corosActivities, ...extra] }));
      await p.goto('/maal');
      await p.getByText('gange siden').first().waitFor();
      await p.getByRole('button', { name: 'Føj til loggen' }).scrollIntoViewIfNeeded();
    },
  },
  { name: '60c-vaelg-oevelser', run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Vælg øvelser' }).click()).then(() => p.getByRole('dialog').waitFor()) },
  { name: '60d-saet-maal', full: true, run: (p) => p.goto('/maal/ny?metrik=topsaet_kg%3Ahip-thrust').then(() => p.getByText(/^Seneste:/).waitFor()) },
  { name: '60e-km-hele-planen', run: (p) => p.goto('/maal/graf/km').then(() => p.getByRole('button', { name: 'Hele planen' }).or(p.getByRole('radio', { name: 'Hele planen' })).first().click()) },
  { name: '60f-desktop-fremgang', desktop: true, goals: true, full: true, run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Vælg øvelser' }).waitFor()) },
  { name: '60g-desktop-fremgang-uden-maal', desktop: true, full: true, run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Vælg øvelser' }).waitFor()) },
  { name: '12-login', loggedOut: true, run: (p) => p.goto('/').then(() => p.getByRole('button', { name: /Face ID/ }).waitFor()) },
  // Computer (1440 × 900): sidemenu og brede layouts.
  { name: '40-desktop-i-dag', desktop: true, goals: true, run: (p) => p.goto('/').then(() => p.getByRole('button', { name: /Start session/ }).waitFor()) },
  { name: '40b-desktop-uge', desktop: true, run: (p) => p.goto('/uge').then(() => p.getByText('Styrke A').first().waitFor()) },
  { name: '40c-desktop-maal', desktop: true, goals: true, run: (p) => p.goto('/maal').then(() => p.getByRole('heading', { name: 'Mål' }).first().waitFor()) },
  { name: '40d-desktop-kalender', desktop: true, run: (p) => p.goto('/kalender').then(() => p.getByText('November i tal').waitFor()) },
  { name: '40e-desktop-historik', desktop: true, run: (p) => p.goto('/historik').then(() => p.getByText('Rumænsk dødløft (RDL)').first().waitFor()) },
  { name: '40f-desktop-indstillinger', desktop: true, run: (p) => p.goto('/indstillinger').then(() => p.getByText('Version 1').first().waitFor()) },
  { name: '40g-desktop-logning', desktop: true, run: toFirstExercise },
  { name: '40h-desktop-dag', desktop: true, run: (p) => p.goto('/dag/2026-11-02').then(() => p.getByRole('button', { name: /^Start/ }).first().waitFor()) },
  { name: '40i-desktop-oevelse', desktop: true, run: (p) => p.goto('/historik/oevelse/enbens-rdl').then(() => p.getByText('Bedste resultat').waitFor()) },
  { name: '40j-desktop-mobilitet', desktop: true, run: (p) => p.goto('/mobilitet').then(() => p.getByText('Knee-to-wall').first().waitFor()) },
  {
    name: '40l-desktop-soeg',
    desktop: true,
    goals: true,
    run: async (p) => {
      await p.goto('/');
      await p.getByRole('navigation', { name: 'Hovedmenu' }).waitFor();
      await p.keyboard.press('Control+k');
      await p.getByRole('combobox').fill('dødl');
      await p.getByRole('option').first().waitFor();
    },
  },
  { name: '40m-desktop-fremgang', desktop: true, run: (p) => p.goto('/historik').then(() => p.getByRole('button', { name: 'Fremgang' }).click()).then(() => p.getByText('Typisk fremgang').first().waitFor()) },
  { name: '40n-desktop-uger', desktop: true, run: (p) => p.goto('/historik').then(() => p.getByRole('button', { name: 'Uger' }).click()).then(() => p.getByText('Uge 5').first().waitFor()) },
  { name: '40o-desktop-dialog', desktop: true, goals: true, run: (p) => p.goto('/maal').then(() => p.getByRole('button', { name: 'Indtast vægt' }).click()).then(() => p.getByRole('dialog').waitFor()) },
  { name: '41a-ny-i-dag', full: true, run: (p) => newUser(p, '/').then(() => p.getByText('Din første plan').waitFor()) },
  { name: '41b-ny-uge', run: (p) => newUser(p, '/uge').then(() => p.getByRole('heading', { name: 'Plan', exact: true }).waitFor()) },
  { name: '41g-ny-log', run: (p) => newUser(p, '/log').then(() => p.getByRole('heading', { name: 'Kroppen' }).waitFor()) },
  { name: '41c-ny-kalender', run: (p) => newUser(p, '/kalender').then(() => p.getByText('i tal').first().waitFor()) },
  { name: '41d-ny-historik', run: (p) => newUser(p, '/historik').then(() => p.getByRole('button', { name: 'Log træning' }).waitFor()) },
  {
    name: '41e-ny-log-loeb',
    run: async (p) => {
      await newUser(p, '/');
      await p.getByRole('button', { name: 'Log træning' }).click();
      await p.getByText('Løb', { exact: true }).click();
      await p.getByRole('button', { name: 'Start Løb' }).click();
      await p.getByLabel('Distance i km').waitFor();
    },
  },
  { name: '41f-ny-desktop', desktop: true, run: (p) => newUser(p, '/').then(() => p.getByText('Din første plan').waitFor()) },
  { name: '40k-desktop-login', desktop: true, loggedOut: true, run: (p) => p.goto('/').then(() => p.getByRole('button').first().waitFor()) },
];

async function api(route: Route, session: { pulled: boolean }, scenario: Scenario) {
  const { loggedOut, yoga, rounds, rising, noMobilitySession, goals, painYellow, morning, coros, emptyWeek, withings } = scenario;
  const url = new URL(route.request().url());
  const p = url.pathname.replace(/^\/api/, '').replace(/^\/a\/simon/, '');
  const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  // Cast til TV (yoga): opret, opdatér, TV'ets visning og kodeopslag.
  const now = Date.parse(f.NOW);
  if (p === '/cast' && route.request().method() === 'POST') return json({ token: f.castToken, code: '482913', expiresAt: f.NOW, serverNow: now });
  if (p.startsWith('/cast/kode/')) return json({ token: f.castToken });
  if (p.startsWith('/cast/') && route.request().method() === 'PUT') return json({ serverNow: now, tvSeenAt: now });
  if (p === `/cast/${f.castToken}`)
    return json({ title: 'Yoga · hofter og ankler', routine: f.yogaRoutine, state: { playing: true, elapsedMs: 95_000, tvSound: true }, stateAt: now, serverNow: now, tvSeenAt: now, ended: false });
  if (loggedOut) return json({ error: 'Ikke logget ind' }, 401);
  if (p === '/me') return json(f.me);
  if (p === '/plan/active') return json({ meta: f.meta, plan: emptyWeek ? f.planEmptyWeek : yoga ? f.planWithYoga : noMobilitySession ? f.planWithoutMobilitySession : rounds ? f.planWithRounds : f.plan });
  if (p === '/plan/versions' && route.request().method() === 'POST') return json({ meta: { ...f.meta, version: 2 }, plan: f.plan, diff: [] });
  if (p === '/plan/versions') return json([f.meta]);
  if (p === '/profile') return json(scenario.noWatch ? { ...f.profile, usesCoros: false, claudeCoros: false } : f.profile);
  if (p === '/sync/push') return json({});
  if (p === '/sync/pull') {
    if (url.searchParams.has('since') || session.pulled) return json({ changes: {}, cursor: null });
    session.pulled = true;
    return json({
      changes: {
        workouts: rising ? [...f.workouts, f.sundayRun] : f.workouts,
        set_logs: f.sets,
        exercise_notes: f.notes,
        pain_scores: rising ? f.painRising : painYellow ? f.painYellow : morning === 'gul' ? f.painYellowMorning : morning === 'rød' ? f.painRedMorning : f.pain,
        mobility_measurements: f.measurements,
        ...(coros && { metric_snapshots: f.dailySnapshots }),
        ...(goals && { goals: f.goals, goal_milestones: f.milestones, metric_snapshots: coros ? [...f.snapshots.filter((s) => !['hvilepuls', 'hrv_nat', 'traeningsbelastning_7d'].includes(s.metric_key)), ...f.dailySnapshots] : f.snapshots }),
        ...(withings === 'forbundet' && { metric_snapshots: [...(goals ? f.snapshots : []).filter((s) => s.metric_key !== 'kropsvaegt_kg' || s.source === 'manuel'), ...(coros ? f.dailySnapshots : []), ...f.bodySnapshots] }),
      },
      cursor: '2026-11-02T07:00:00.000Z',
    });
  }
  if (p.startsWith('/proposals')) return json(scenario.proposal ? f.planProposals : []);
  if (p.startsWith('/goal-proposals/')) return json(f.goalProposal);
  if (p === '/goal-proposals') return json(goals ? [f.goalProposal] : []);
  if (p === '/goals/timeline')
    return json({ from: url.searchParams.get('from'), to: url.searchParams.get('to'), blocks: [{ version: 1, title: f.plan.title, start: f.plan.weeks[0].startDate, end: '2027-01-03', goalUuid: goals ? f.goalRace.uuid : null, active: true }], goals: [], milestones: [] });
  if (p === '/coros')
    return json({ ...(goals ? f.corosOverview : { corosSenest: null, metrikker: [], loebFraUret: { antal: 0, senest: null } }), forbindelse: coros === 'delvist' ? f.corosPartial : coros === 'udløbet' ? f.corosExpired : coros ? f.corosConnected : f.corosNone });
  if (p === '/coros/activities') return json(coros ? f.corosActivities.filter((a) => !url.searchParams.has('date') || a.date === url.searchParams.get('date')) : []);
  if (p.startsWith('/withings')) return json(withings === 'forbundet' ? f.withingsConnected : withings ? f.withingsSetup : f.withingsReady);
  if (p === '/coros/sync') return json(f.corosPartial);
  if (p === '/calendar/goals') return json({ showGoals: true, showMilestones: true });
  if (p === '/sharing') return json(f.sharing);
  if (p === '/calendar') return json(f.calendar);
  if (p === '/mcp/audit') return json(f.audit);
  if (p === '/me/passkeys') return json(f.passkeys);
  if (p === '/admin/users') return json({ users: [{ id: 1, name: 'Simon', isAdmin: true, athletes: [{ slug: 'simon', role: 'ejer' }], passkeys: 1 }], invites: [] });
  return json({ error: `ikke mocket: ${p}` }, 404);
}

const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
// PW_CHROMIUM: en anden Chromium end Playwrights egen (fx en forudinstalleret).
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
mkdirSync(OUT, { recursive: true });

try {
  const jobs = scenarios
    .filter((s) => !filter.length || filter.some((x) => s.name.includes(x)))
    .flatMap((s) => (['light', 'dark'] as const).map((colorScheme) => ({ s, colorScheme })));
  // Flere sider ad gangen (hver sin browser-kontekst med eget lager), så hele sættet tager kortere tid.
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { s, colorScheme } = job;
      const context = await browser.newContext({
        baseURL: 'http://localhost:5199',
        viewport: s.viewport ?? (s.desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 }),
        deviceScaleFactor: 2,
        isMobile: !s.desktop,
        hasTouch: !s.desktop,
        colorScheme,
        locale: 'da-DK',
        timezoneId: 'Europe/Copenhagen',
        serviceWorkers: 'block',
      });
      await context.clock.setFixedTime(new Date(f.NOW));
      const session = { pulled: false };
      await context.route('**/api/**', (r) => api(r, session, s));
      // SF Pro findes ikke på Linux: Inter er den nærmeste stedfortræder. Chromium uden skærm kan ikke sløre over ca.
      // 12 px i 2× (teksten bag glasset står skarpt igennem, også i en tom testside); appens egne værdier er 20–32 px.
      await context.addInitScript({
        content: `addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = ':root { --font-sans: Inter, sans-serif !important; } * { caret-color: transparent; }${s.desktop ? '' : ' :root { --safe-bottom: 34px !important; }'} :root:not([data-solid]) :is(.glass-bar, .glass-float, .glass-sheet, .glass-hero) { backdrop-filter: blur(12px) saturate(180%) !important; }';
          document.head.append(style);
        });`,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', (e) => console.error(`  [${s.name}/${colorScheme}] ${e.message}`));
      try {
        await s.run(page);
        // Sidemenuen hentes for sig; uden den er skærmen ikke færdig.
        if (s.desktop && !s.loggedOut) await page.getByRole('navigation', { name: 'Hovedmenu' }).waitFor();
        await page.waitForTimeout(500);
        const file = path.join(OUT, `${s.name}-${colorScheme === 'light' ? 'lys' : 'moerk'}.png`);
        await page.screenshot({ path: file, fullPage: !!s.full });
        console.log(`✓ ${path.relative(process.cwd(), file)}`);
      } catch (e) {
        console.error(`✗ ${s.name}/${colorScheme}: ${(e as Error).message.split('\n')[0]}`);
        await page.screenshot({ path: path.join(OUT, `fejl-${s.name}-${colorScheme}.png`) }).catch(() => undefined);
      } finally {
        await context.close();
      }
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
} finally {
  await browser.close();
  await server.close();
}
