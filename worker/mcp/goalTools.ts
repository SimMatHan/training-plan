// MCP-værktøjer til mål og fremdrift (fase 6). Samme regler som de andre værktøjer: zod-validering, kompakte svar med
// danske feltnavne, datoer som YYYY-MM-DD, intet SQL her. Intet værktøj aktiverer et mål: ændringer er forslag
// (foreslaa_maal), og gem_coros_data skriver kun målinger.
import { z } from 'zod';
import { dayLabel, MILESTONE_EMOJI, type Goal, type GoalMilestone } from '../../shared/goals';
import { GoalOp, GoalProposalInput, MAX_COROS_BYTES, MAX_COROS_ROWS, MAX_GOAL_OPS, MAX_GOAL_OPS_BYTES, MetricKey } from '../../shared/goals.schema';
import { formatMetric, metricsForAthlete, SOURCE_LABEL, STALE_AFTER_DAYS, type PointSource } from '../../shared/metrics';
import { IsoDate } from '../../shared/plan.schema';
import { addDays, goalDetail, goalOverview, type GoalProgress, type GoalSummary, type PainNow, type ProgressData } from '../../shared/progress';
import { listMobilityTests, listMonitors } from '../services/athletes';
import { todayInCopenhagen } from '../services/clock';
import { NotFoundError } from '../services/errors';
import { getMetricSeries, loadProgressData } from '../services/goals';
import { createGoalProposal, listGoalProposals } from '../services/goals/proposals';
import { saveCorosData } from '../services/goals/snapshots';
import { findActivePlan } from '../services/plan';
import type { ToolContext, ToolDef } from './tools';

const tool = <S extends z.ZodObject>(def: ToolDef<S>) => def as unknown as ToolDef;

const kilde = (s: PointSource) => SOURCE_LABEL[s];

/** "Højre knæ gul siden 18. dec — fremdrift kommer efter". */
export const painText = (p: PainNow) => `${p.label} ${p.light} siden ${dayLabel(p.since, false)} — fremdrift kommer efter`;

const msOut = (m: GoalMilestone) => ({
  id: m.uuid,
  maalId: m.goal_uuid,
  type: m.kind,
  tegn: MILESTONE_EMOJI[m.kind],
  dato: m.date,
  slutdato: m.end_date,
  titel: m.title,
  kriterie: m.criteria,
  udfald: m.outcome,
});

function progressOut(goal: Goal, p: GoalProgress) {
  const key = goal.metric_key;
  const fmt = (v: number) => (key ? formatMetric(key, v, goal.unit ?? undefined) : String(v));
  return {
    kriterium: p.criterion?.text ?? 'uden tal (se procesmål)',
    baseline: p.baseline ? { vaerdi: p.baseline.value, tekst: fmt(p.baseline.value), dato: p.baseline.date } : null,
    seneste: p.latest
      ? { vaerdi: p.latest.value, tekst: fmt(p.latest.value), dato: p.latest.date, kilde: kilde(p.latest.source), dageGammel: p.latest.ageDays, gammel: p.latest.stale || null }
      : null,
    fremdrift: p.projection?.state ?? null,
    begrundelse: p.projection?.reason ?? null,
    kraevetPrUge: p.requiredPerWeek,
    dageTilbage: p.daysLeft,
    loebsresultat: p.raceResult ? { dato: p.raceResult.date, tid: formatMetric('loebstid_sek', p.raceResult.durationSec), km: p.raceResult.distanceKm } : null,
    noter: p.notes,
  };
}

const goalOut = ({ goal, progress }: GoalSummary) => ({
  id: goal.uuid,
  titel: goal.title,
  type: goal.kind,
  prioritet: goal.priority,
  dato: goal.target_date,
  status: goal.status,
  metricKey: goal.metric_key,
  oevelse: goal.exercise_id,
  ...progressOut(goal, progress),
});

function processOut(data: ProgressData, goal: Goal) {
  return data.goals
    .filter((g) => !g.deleted_at && g.parent_uuid === goal.uuid)
    .map((g) => {
      const d = goalDetail(data, g.uuid)!;
      return { id: g.uuid, titel: g.title, status: g.status, kriterium: d.progress.criterion?.text, fremdrift: d.progress.projection?.state, seneste: progressOut(g, d.progress).seneste?.tekst };
    });
}

const corosOut = (c: ReturnType<typeof goalOverview>['coros']) =>
  c === undefined ? undefined : c ? { dato: c.date, dageGammel: c.ageDays, ...(c.stale && { besked: `Nyeste COROS-måling er ${c.ageDays} dage gammel (over ${STALE_AFTER_DAYS})` }) } : 'ingen målinger fra COROS endnu';

const MetricKeyIn = MetricKey.describe('Nøgle fra list_metrikker, fx "vo2max", "km_uge" eller "e1rm:hip-thrust"');

export const GOAL_TOOLS: ToolDef[] = [
  tool({
    name: 'hent_maal',
    title: 'Mål',
    description:
      'Atletens mål og milepæle: smerte først (en gul eller rød monitor står øverst og går forud for al fremdrift), det næste A-mål, ' +
      'aktive mål efter prioritet med kriterium, baseline, seneste værdi (kilde og alder) og fremdrift (på sporet, tæt på, bagud, for lidt data, opnået), ' +
      'procesmål, pausede og afsluttede mål, milepæle (✅ checkpoint, 📏 test, 🏁 løb, ⛔ blokering, 📌 aftale) og ventende målforslag. ' +
      'Brug id\'erne her i foreslaa_maal. Gæt aldrig mål, tider eller datoer: findes et mål ikke her, så spørg eller foreslå det.',
    input: z.object({}),
    readOnly: true,
    async run({ db, now, athlete }) {
      const today = todayInCopenhagen(now);
      const [data, proposals] = await Promise.all([loadProgressData(db, athlete.id, today), listGoalProposals(db, athlete.id, { status: 'afventer' })]);
      const o = goalOverview(data);
      const withProcess = (s: GoalSummary) => ({ ...goalOut(s), procesmaal: processOut(data, s.goal) });
      return {
        dato: today,
        smerteFoerst: o.pain.map((p) => ({ monitor: p.label, lys: p.light, siden: p.since, besked: painText(p) })),
        corosSenest: corosOut(o.coros),
        naesteAMaal: o.next ? withProcess(o.next) : 'intet aktivt A-mål',
        aktive: o.active.filter((s) => s.goal.uuid !== o.next?.goal.uuid).map(withProcess),
        pauset: o.paused.map((s) => ({ id: s.goal.uuid, titel: s.goal.title, dato: s.goal.target_date })),
        afsluttede: o.closed.map((s) => ({ id: s.goal.uuid, titel: s.goal.title, status: s.goal.status, dato: s.goal.target_date })),
        milepaele: data.milestones.filter((m) => (m.end_date ?? m.date) >= addDays(today, -28)).map(msOut),
        ventendeMaalforslag: proposals.map((p) => ({ id: p.id, summary: p.summary, diff: p.diff, oprettet: p.createdAt.slice(0, 10) })),
      };
    },
  }),

  tool({
    name: 'hent_maalfremdrift',
    title: 'Fremdrift mod et mål',
    description:
      'Fremdriften mod ét mål: kriterium, baseline, seneste værdi med kilde og alder, den lineære tendens over de seneste 6 uger (mindst 4 punkter; ' +
      'punkterne og perioden står i svaret), fremskrivning til måldatoen, krævet takt pr. uge, procesmål, milepæle og for løbsmål km-rampen ' +
      '(planlagt mod faktisk pr. uge, loft +10 % af forrige uges faktiske km, lette uger markeret). Uden maalId: det næste A-mål. ' +
      'Smerte står først. Huller i data interpoleres aldrig.',
    input: z.object({ maalId: z.uuid().optional().describe('Id fra hent_maal. Udeladt: det næste A-mål') }),
    readOnly: true,
    async run({ db, now, athlete }, { maalId }) {
      const today = todayInCopenhagen(now);
      const data = await loadProgressData(db, athlete.id, today);
      const uuid = maalId ?? goalOverview(data).next?.goal.uuid;
      if (!uuid) return { maal: 'Intet aktivt A-mål. Angiv maalId fra hent_maal, eller spørg atleten og foreslå et mål med foreslaa_maal' };
      const d = goalDetail(data, uuid);
      if (!d) throw new NotFoundError('Målet findes ikke. Brug hent_maal');
      const key = d.goal.metric_key;
      const fmt = (v: number) => (key ? formatMetric(key, v, d.goal.unit ?? undefined) : String(v));
      return {
        smerteFoerst: d.pain.map(painText),
        maal: goalOut(d),
        tendens: d.progress.projection && {
          periode: { fra: d.progress.projection.from, til: d.progress.projection.to },
          punkter: d.progress.projection.points.map((p) => ({ dato: p.date, vaerdi: p.value, tekst: fmt(p.value) })),
          prUge: d.progress.projection.perWeek,
          paaMaaldatoen: d.progress.projection.projected != null ? fmt(d.progress.projection.projected) : null,
        },
        uenighed: d.series?.conflicts,
        procesmaal: processOut(data, d.goal),
        milepaele: d.milestones.map(msOut),
        kmRampe: d.ramp?.map((w) => ({
          uge: w.isoWeek,
          mandag: w.monday,
          planUge: w.planWeek,
          planlagt: w.planned,
          faktisk: w.actual,
          loft: w.ceiling,
          overLoft: w.over || null,
          letUge: w.light || null,
          detalje: w.detail,
        })),
        corosSenest: corosOut(d.coros),
      };
    },
  }),

  tool({
    name: 'hent_metrik',
    title: 'Tidsserie for en metrik',
    description:
      'Tidsserien for én metrik fra list_metrikker, gemt (ur, vægt eller indtastet) eller beregnet af Træningsnav, med kilde pr. punkt. ' +
      'Har to kilder forskellige værdier samme dag, vises begge og står i "uenighed" (for kropsvægt bruges den manuelle). ' +
      'For tærskelpuls kommer profilens tærskelpuls med, så en forskel kan ses. Standard: de seneste 26 uger.',
    input: z.object({
      metricKey: MetricKeyIn,
      fra: IsoDate.optional().describe('Fra og med dato. Standard: 26 uger tilbage'),
      til: IsoDate.optional().describe('Til og med dato. Standard: i dag'),
    }),
    readOnly: true,
    async run({ db, now, athlete }, { metricKey, fra, til }) {
      const today = todayInCopenhagen(now);
      const s = await getMetricSeries(db, athlete.id, metricKey, today, { from: fra ?? addDays(today, -182), to: til ?? today });
      const points = s.points.slice(-400);
      return {
        metrik: s.key,
        navn: s.name,
        enhed: s.unit,
        punkter: points.map((p) => ({ dato: p.date, vaerdi: p.value, tekst: formatMetric(s.key, p.value, s.unit), kilde: kilde(p.source), detalje: p.detail, rpe: p.rpe })),
        ...(s.points.length > points.length && { afkortet: `Viser de seneste ${points.length} af ${s.points.length} punkter` }),
        uenighed: s.conflicts,
        ...(s.profileThresholdHr !== undefined && { profilensTaerskelpuls: s.profileThresholdHr ?? 'ikke sat' }),
      };
    },
  }),

  tool({
    name: 'list_metrikker',
    title: 'Metrikker',
    description:
      'Alt mål og grafer kan bygge på: nøgle, navn, enhed, hvilken vej der er bedre, om den gemmes (målt: ur, vægt eller indtastet) ' +
      'eller beregnes af Træningsnav (gemmes aldrig), og hvilke måltyper den passer til. Metrikker med parameter skrives "nøgle:parameter", ' +
      'fx "e1rm:<exerciseId>", "smerte_groen_andel:<monitorId>" og "mobilitet_diff:<testId>"; gyldige parametre står i svaret.',
    input: z.object({}),
    readOnly: true,
    async run({ db, athlete }) {
      const [active, monitors, tests] = await Promise.all([findActivePlan(db, athlete.id), listMonitors(db, athlete.id), listMobilityTests(db, athlete.id)]);
      return {
        metrikker: metricsForAthlete(athlete.uses_coros === 1).map((m) => ({
          nøgle: m.param ? `${m.key}:<${{ exercise: 'exerciseId', mobilityTest: 'testId', monitor: 'monitorId' }[m.param]}>` : m.key,
          navn: m.name,
          enhed: m.unit || 'testens enhed',
          bedre: m.better === 'hoejere' ? 'højere' : m.better === 'lavere' ? 'lavere' : 'neutral (angiv retning)',
          gemmes: m.stored,
          kilde: m.from,
          interval: m.range,
          maaltyper: m.goalKinds,
        })),
        parametre: {
          oevelser: active?.plan.exercises.map((e) => ({ id: e.id, navn: e.name })) ?? [],
          monitors: monitors.filter((m) => m.active).map((m) => ({ id: m.id, navn: m.label })),
          tests: tests.filter((t) => t.active).map((t) => ({ id: t.id, navn: t.name, enhed: t.unit, prSide: t.per_side })),
        },
      };
    },
  }),

  tool({
    name: 'foreslaa_maal',
    title: 'Foreslå mål og milepæle',
    description:
      'Foreslår nye eller ændrede mål og milepæle. Forslaget bliver ALDRIG aktivt af sig selv: atleten godkender eller afviser det i appen, ' +
      'og svaret har en læsbar diff, som du viser. Operationer: opret_maal, ret_maal, saet_status, opret_milepael, ret_milepael, slet_milepael. ' +
      'Et mål har dato, prioritet A/B/C og et kriterium (metricKey + maal + retning); retning udledes af metrikken, undtagen for neutrale (kropsvægt, ' +
      'tærskelpuls), hvor den skal angives. Tider er sekunder (1:45:00 = 6300). Et styrkemål er bundet til én øvelse i den aktive plan (exerciseId). ' +
      'Et mål uden tal skal have et procesmål i samme forslag (type proces, parentRef), fx smerte_groen_andel:<monitorId> ≥ 0,85. ' +
      'Et løbsmål bør have en milepæl af typen løb på løbsdagen (den faktiske tid kommer fra det loggede løb den dag). ' +
      'Blokeringer (fx ferie) er milepæle uden mål med dato og slutdato. Mål oprettet i forslaget kan refereres med ref/goalRef/parentRef. ' +
      'Rører forslaget et mål, der er ændret, før det godkendes, bliver det forældet. Gæt aldrig mål, tider eller datoer: spørg atleten. ' +
      `Højst ${MAX_GOAL_OPS} operationer og ${MAX_GOAL_OPS_BYTES / 1000} KB.`,
    input: z.object({
      summary: GoalProposalInput.shape.summary.describe('Kort titel, fx "10 km under 50 min som A-mål"'),
      rationale: GoalProposalInput.shape.rationale.describe('Hvorfor, ud fra det atleten har sagt og data'),
      ops: z.array(GoalOp).min(1).max(MAX_GOAL_OPS),
    }),
    readOnly: false,
    async run({ db, now, athlete }, input) {
      const p = await createGoalProposal(db, athlete.id, input, todayInCopenhagen(now), now.toISOString());
      return { id: p.id, status: p.status, diff: p.diff, besked: 'Forslaget venter på godkendelse i appen. Intet er ændret endnu.' };
    },
  }),

  tool({
    name: 'gem_coros_data',
    title: 'Gem målinger fra COROS',
    description:
      'Gemmer målinger hentet fra COROS (VO2max, løbsprognoser, tærskeltempo og -puls, hvilepuls, HRV, søvn, træningsbelastning, vægt). ' +
      'Kun metrikker med gemmes = true i list_metrikker, i metrikkens enhed (tider i sekunder, tempo i sek/km, søvn i minutter); beregnede metrikker afvises. ' +
      'Idempotent: samme metrik og dato igen opdaterer kun, hvis værdien er ændret. Rækkerne tjekkes enkeltvis; svaret tæller nye, opdaterede, ' +
      'uændrede og afviste med grund. Skriver kun målinger, aldrig mål eller løb (løb logges med log_lob og corosActivityId). ' +
      `Kræver atletens egen forbindelse. Højst ${MAX_COROS_ROWS} rækker og ${MAX_COROS_BYTES / 1000} KB pr. kald. Hent fra dagen efter corosSenest i hent_status. Er corosDirekte "forbundet", henter Træningsnav selv, og værktøjet er kun nødvendigt, når der bliver bedt om det.`,
    // Rækkerne valideres enkeltvis i saveCorosData (CorosRow), så én forkert række ikke afviser hele kaldet.
    input: z.object({
      maalinger: z
        .array(z.unknown())
        .min(1)
        .max(MAX_COROS_ROWS)
        .describe(
          'Rækker { date: "YYYY-MM-DD", metricKey, value, unit, meta? }, fx [{ "date": "2026-12-20", "metricKey": "hvilepuls", "value": 47, "unit": "bpm" }]. ' +
            'meta er valgfri nøgle/værdi-par (fx kilde i COROS).',
        ),
    }),
    readOnly: false,
    ownerOnly: true,
    claudeCorosOnly: true,
    async run({ db, now, athlete }: ToolContext, input) {
      const r = await saveCorosData(db, athlete, input, todayInCopenhagen(now), now.toISOString());
      return { nye: r.nye, opdaterede: r.opdaterede, uaendrede: r.uaendrede, afviste: r.afviste, senest: r.senest };
    },
  }),
];
