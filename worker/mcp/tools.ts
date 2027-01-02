// MCP-værktøjerne. Tynde lag over worker/services: hvert værktøj validerer input med zod,
// kalder services og formaterer et kompakt JSON-svar med danske feltnavne og datoer som
// YYYY-MM-DD. Ingen SQL her. Alt input behandles som utroværdigt.
//
// Fase 5: en forbindelse gælder præcis én atlet (/mcp/<slug>). Konteksten bærer atleten, og
// hvert svar starter med "atlet", så Claude altid kan se, hvis data det er.
// Ingen værktøjer sletter, aktiverer planversioner, godkender forslag eller ændrer logs.
import { corosConnection } from '../services/coros/sync';
import { withingsConnection } from '../services/withings/sync';
import { z, ZodError } from 'zod';
import type { Role } from '../../shared/athletes';
import { DEFAULT_REMINDER_DAYS, measurementDue } from '../../shared/mobility';
import { formatDuration, formatPace } from '../../shared/pace';
import { IsoDate, Slug, type Dose, type Plan, type Session, type WeekRange } from '../../shared/plan.schema';
import { formatWeekList } from '../../shared/planDiff';
import { readyForMoreWeight, findPlannedDose } from '../../shared/progression';
import { ACTION, ruleSummary, ruleText, thresholdsOf, type PainLight, type PainThresholds } from '../../shared/painRules';
import type { Workout } from '../../shared/records.schema';
import { dateOfDay, formatDose, formatIntensity, getExercise, getSession, planEndDate, weekForDate } from '../../shared/resolve';
import { getAt, JsonPatch, PatchError } from '../../shared/jsonPatch';
import { assignToOccurrences, inPlanWeek, isRepeated, occurrenceKey } from '../../shared/schedule';
import { listMobilityTests, listMonitors, type Athlete } from '../services/athletes';
import { recordMcpCall, type McpErrorKind } from '../services/audit';
import { addDays, todayInCopenhagen } from '../services/clock';
import { ForbiddenError, NotFoundError, ValidationError } from '../services/errors';
import { getExerciseHistory, getWeeklySummary } from '../services/history';
import { listCoachNotes, createCoachNote } from '../services/notes';
import { findActivePlan, getActivePlan, getPlanVersion, getWeek } from '../services/plan';
import { createMonitoringProposal, createNewPlanProposal, createProposal, listProposals, MAX_PATCH_BYTES, MAX_PLAN_BYTES, MonitoringChange } from '../services/proposals';
import { getMobilityTrend, getPainTrend } from '../services/trends';
import { listWorkouts, logRun } from '../services/workouts';
import { proposeYogaRoutine } from '../services/yoga';
import { AREA_LABEL, AREA_POSES, catalogPose, poseName, poseSides, routineSeconds, YOGA_AREAS, YOGA_POSES } from '../../shared/yoga';
import { YogaArea, type YogaRoutine } from '../../shared/plan.schema';
import { dayLabel, MILESTONE_EMOJI } from '../../shared/goals';
import { corosAge, goalOverview, upcomingMilestones } from '../../shared/progress';
import { loadProgressData } from '../services/goals';
import { listGoalProposals } from '../services/goals/proposals';
import { GOAL_TOOLS, painText } from './goalTools';

const DAG = ['', 'man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
const UGEDAG = ['', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];
const KIND = { weight_reps: 'vægt', bodyweight_reps: 'kropsvægt', time: 'tid' } as const;

const weekdayOf = (date: string) => ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const weeksText = (ranges: WeekRange[]) => formatWeekList(ranges.flatMap((r) => Array.from({ length: r.to - r.from + 1 }, (_, i) => r.from + i)));

/** Felter der står med null i svaret i stedet for at blive fjernet: null betyder noget her ("ingen løbsdato"). */
const directText = (c: { status: string; lastSuccess: string | null }) =>
  c.status === 'ingen' ? 'ikke forbundet' : c.status === 'udløbet' ? 'login er udløbet' : `forbundet, sidst hentet ${c.lastSuccess ?? 'aldrig'}`;
const KEEP_NULL = new Set(['løbsdato', 'corosSenest', 'naesteMaal']);

/** Fjerner null, undefined og tomme lister, så svarene er kompakte. */
function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => (v !== null || KEEP_NULL.has(k)) && v !== undefined && !(Array.isArray(v) && v.length === 0))
        .map(([k, v]) => [k, compact(v)]),
    ) as T;
  return value;
}

function doseText(plan: Plan, exerciseId: string, dose: Dose) {
  const ex = getExercise(plan, exerciseId);
  return ex ? [formatDose(ex, dose), formatIntensity(dose), `pause ${dose.restSec} s`].filter(Boolean).join(', ') : '?';
}

/** Smerte pr. træning og monitor: [{ monitor: "Højre knæ", under: 2, morgen: 1, lys: "grøn" }]. */
type PainOf = (workoutUuid: string) => { monitor: string; under: number | null; morgen: number | null; lys: PainLight }[];

/** Trafiklyset pr. træning, beregnet over hele historikken med hver monitors grænser (shared/painRules.ts). */
async function painLookup(ctx: ToolContext): Promise<PainOf> {
  const trend = await getPainTrend(ctx.db, ctx.athlete.id, '0000-01-01', todayInCopenhagen(ctx.now), { includeInactive: true });
  const byWorkout = new Map<string, ReturnType<PainOf>>();
  for (const { monitor, assessments } of trend)
    for (const a of assessments) byWorkout.set(a.workoutUuid, [...(byWorkout.get(a.workoutUuid) ?? []), { monitor: monitor.label, under: a.during, morgen: a.morning, lys: a.light }]);
  return (uuid) => byWorkout.get(uuid) ?? [];
}

/** En monitors grænser i svarene: højeste score der stadig er grøn, og højeste der stadig er gul. */
const graenser = (t: PainThresholds) => ({ grønMaxUnder: t.greenMaxUnder, grønMaxMorgen: t.greenMaxMorning, gulMaxUnder: t.yellowMaxUnder, gulMaxMorgen: t.yellowMaxMorning });

/** Reglen til beskrivelser og instruktioner, med standardgrænserne fra shared/painRules.ts. */
const PAIN_RULE = `Trafiklyset gælder pr. monitor og pr. session med monitorens egne grænser (se hent_profil). Med standardgrænserne: ${ruleSummary()}`;

function runOut(w: Workout, plan: Plan | null, pain: PainOf) {
  return {
    id: w.uuid,
    dato: w.date,
    uge: w.week_no,
    session: w.planned_session_id ? ((plan && getSession(plan, w.planned_session_id)?.name) ?? w.planned_session_id) : 'uden for planen',
    distanceKm: w.distance_km,
    tid: w.duration_sec ? formatDuration(w.duration_sec) : null,
    tempo: formatPace(w.duration_sec, w.distance_km) ? `${formatPace(w.duration_sec, w.distance_km)}/km` : null,
    puls: w.avg_hr,
    rpe: w.rpe,
    smerte: pain(w.uuid),
    note: w.note,
    ...(w.source !== 'app' && { kilde: w.source }),
    corosActivityId: w.coros_activity_id,
    ...(w.skipped_at && { sprungetOver: w.skip_reason ?? true }),
  };
}

/** "45:30" eller "1:02:03" → sekunder. */
function parseTid(tid: string): number {
  const m = tid.trim().match(/^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/);
  if (!m) throw new ValidationError('tid skal være mm:ss eller t:mm:ss, fx "45:30" eller "1:02:03"');
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

const SIDE = { H: 'højre', V: 'venstre' } as const;

/** "Due 60 s/side (venstre 90 s)" pr. stilling, og den samlede tid. */
function yogaOut(routine: YogaRoutine) {
  return {
    minutter: Math.round(routineSeconds(routine) / 60),
    områder: routine.areas,
    stillinger: routine.poses.map((p) => {
      const sides = poseSides(p);
      if (sides.length === 1) return `${poseName(p)} ${p.seconds} s`;
      const odd = sides.filter((s) => s.seconds !== p.seconds).map((s) => `${SIDE[s.side!]} ${s.seconds} s`);
      return `${poseName(p)} ${p.seconds} s/side${odd.length ? ` (${odd.join(', ')}, tages først)` : ''}`;
    }),
  };
}

const genitive = (name: string) => (/[sxz]$/i.test(name) ? `${name}'` : `${name}s`);

// ─── Værktøjer ──────────────────────────────────────────────────────────────

export interface ToolContext {
  db: D1Database;
  now: Date;
  /** Forbindelsens atlet. Værktøjerne når aldrig andre atleters data. */
  athlete: Athlete;
  /** Brugeren der gav Claude adgang, og brugerens rolle lige nu (slået op ved hvert kald). */
  userId: number;
  role: Role;
}

export interface ToolDef<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  readOnly: boolean;
  /** Kræver rollen ejer: værktøjet skriver i loggen. En træner kan kun læse og foreslå. */
  ownerOnly?: boolean;
  /** Gemmer data fra COROS på Claude-kontoen. Kun når det er atletens eget ur (athletes.claude_coros). */
  claudeCorosOnly?: boolean;
  run: (ctx: ToolContext, input: z.output<S>) => Promise<Record<string, unknown>>;
}

const tool = <S extends z.ZodObject>(def: ToolDef<S>) => def as unknown as ToolDef;

const NO_PLAN = 'Ingen aktiv plan endnu. Hent profilen med hent_profil, og foreslå den første plan med foreslaa_ny_plan.';

const Uge = z.int().min(1).max(60);
const Tekst = (max: number) => z.string().trim().min(1).max(max);
const Summary = z.string().trim().min(3).max(200);
const Rationale = z.string().trim().min(1).max(4000).describe('Hvorfor, ud fra data');

/** Det plan-formatet kan ud over det åbenlyse. Står i beskrivelserne af hent_plan og forslagsværktøjerne. */
const PLAN_FORMAT =
  'Plan-format: raceDate er valgfri (en blok uden løb udelader den; så er der intet løbsmål i kalenderen), ' +
  'og endDate (valgfri) er planens sidste dag, ellers søndag i sidste uge. ' +
  'colorKey for styrkesessioner er A, B, C eller D (løb og cardio "run", mobilitet "mobility"). ' +
  'Samme session må stå flere gange i en uges sessions på forskellige dage (fx gang man, ons og fre); (sessionId, day) skal være unik i ugen. ' +
  'mobility.schedule (valgfri), fx ["morgen", "aften"], gør mobilitetsblokken til runder, der krydses af hver dag uden for sessionerne ' +
  '(morgenrunden tæller som opvarmning i en styrkesession med mobility "before"); udeladt tages blokken én gang dagligt som før. ' +
  'Har planen en mobilitetsblok (mobility), viser appen den altid som sessionen "mobilitet" med afspilleren, også hvis den ikke står i sessions; ' +
  'tag den gerne med som { id: "mobilitet", name, colorKey: "mobility", kind: "mobilitet" }. ' +
  'En mobilitetssession kan have "yoga": { areas, transitionSec, poses: [{ poseId, seconds, sideSeconds?: { H?, V? } }] } — en tidsstyret rutine ' +
  'som appen afspiller (også på TV); brug foreslaa_yogarutine til at lave eller ændre den.';

const smerteTrend = tool({
  name: 'hent_smertetrend',
  title: 'Smerte-trend',
  description:
    'Smerte pr. monitor (fx "Højre knæ") og træning: score under træning og morgenen efter (0–10) og trafiklys (grøn, gul, rød, afventer, ukendt), ' +
    'monitorens grænser og tendensen i morgenscorerne. Lyset beregnes ved hvert kald, så al historik følger den gældende regel. ' +
    PAIN_RULE,
  input: z.object({ fra: IsoDate.optional().describe('Fra og med dato (YYYY-MM-DD). Standard: planens start.') }),
  readOnly: true,
  async run(ctx, { fra }) {
    const active = await findActivePlan(ctx.db, ctx.athlete.id);
    const trend = await getPainTrend(ctx.db, ctx.athlete.id, fra ?? active?.plan.startDate ?? '0000-01-01', todayInCopenhagen(ctx.now), { includeInactive: true });
    return {
      monitors: trend.map(({ monitor, assessments, trend: morning }) => ({
        id: monitor.id,
        monitor: monitor.label,
        aktiv: monitor.active,
        grænser: graenser(thresholdsOf(monitor)),
        tendens: morning.rising ? 'stigende' : null,
        træninger: assessments.map((t) => ({
          dato: t.date,
          uge: t.weekNo,
          session: t.plannedSessionId ? ((active && getSession(active.plan, t.plannedSessionId)?.name) ?? t.plannedSessionId) : 'uden for planen',
          under: t.during,
          morgen: t.morning,
          lys: t.light,
        })),
      })),
    };
  },
});

const LOG_RUN =
  'Logger et løb i appen. Brug KUN når atleten selv beder om det (kræver at forbindelsen er atletens egen, ikke en træners). ' +
  'Angiv sessionId (fra hent_uge), hvis løbet er en planlagt session; ellers logges det som et løb uden for planen, også uden en aktiv plan. ' +
  'Svarer med det oprettede.';

export const TOOLS: ToolDef[] = [
  tool({
    name: 'hent_status',
    title: 'Status lige nu',
    description:
      'Overblik lige nu: dags dato, hvilken uge af planen og fase, dagens og ugens sessioner med status, trafiklys pr. smerte-monitor de sidste 7 dage ' +
      'med tendens ("stigende" er en advarsel, ikke en farve), dage siden sidste måling pr. mobilitetstest, ventende forslag og åbne noter. ' +
      'Brug det først i en samtale om træningen. ' +
      PAIN_RULE,
    input: z.object({}),
    readOnly: true,
    async run(ctx) {
      const { db, now, athlete } = ctx;
      const today = todayInCopenhagen(now);
      const [active, pain, mobility, proposals, notes, goalData, goalProposals, direct, withings] = await Promise.all([
        findActivePlan(db, athlete.id),
        getPainTrend(db, athlete.id, addDays(today, -6), today),
        getMobilityTrend(db, athlete.id),
        listProposals(db, athlete.id, { status: 'afventer' }),
        listCoachNotes(db, athlete.id),
        loadProgressData(db, athlete.id, today),
        listGoalProposals(db, athlete.id, { status: 'afventer' }),
        corosConnection(db, athlete.id),
        withingsConnection(db, athlete.id),
      ]);
      const goals = goalOverview(goalData);
      const coros = corosAge(goalData);
      const base = {
        dato: today,
        ugedag: UGEDAG[weekdayOf(today)],
        smerteSeneste7Dage: pain.map(({ monitor, assessments, trend }) => ({
          monitor: monitor.label,
          træninger: assessments.map((l) => ({ dato: l.date, under: l.during, morgen: l.morning, lys: l.light })),
          tendens: trend.rising ? 'stigende' : null,
          morgensnit: { seneste7Dage: trend.recent, de7DageFør: trend.before },
        })),
        ventendeForslag: [
          ...proposals.map((p) => ({ id: p.id, slags: p.kind, summary: p.summary, oprettet: p.createdAt.slice(0, 10) })),
          ...goalProposals.map((p) => ({ id: p.id, slags: 'mål', summary: p.summary, oprettet: p.createdAt.slice(0, 10) })),
        ],
        åbneNoter: notes.length,
        smerteFoerMaal: goals.pain.map(painText),
        naesteMaal: goals.next
          ? {
              id: goals.next.goal.uuid,
              titel: goals.next.goal.title,
              dato: goals.next.goal.target_date,
              dageTilbage: goals.next.progress.daysLeft,
              kriterium: goals.next.progress.criterion?.text ?? 'uden tal',
              fremdrift: goals.next.progress.projection?.state ?? null,
            }
          : null,
        milepaeleNaeste14Dage: upcomingMilestones(goalData).map((m) => `${MILESTONE_EMOJI[m.kind]} ${dayLabel(m.date, false)}${m.end_date ? `–${dayLabel(m.end_date, false)}` : ''} ${m.title}`),
        corosSenest: coros?.date ?? null,
        corosDirekte: directText(direct),
        withingsDirekte: directText(withings),
        ...(coros?.stale && {
          corosBesked:
            direct.status === 'aktiv'
              ? `Nyeste COROS-måling er ${coros.ageDays} dage gammel, selv om Træningsnav er forbundet direkte. Se Datakilder i appen`
              : !athlete.claude_coros
                ? `Nyeste COROS-måling er ${coros.ageDays} dage gammel. Nye kommer, når uret forbindes under Datakilder i appen`
                : `Nyeste COROS-måling er ${coros.ageDays} dage gammel. Hent nye med COROS og gem dem med gem_coros_data`,
        }),
      };
      if (!active) {
        // Uden plan er der ingen uger: vis det, der er logget, så Claude kan bygge videre på det.
        const [workouts, painOf] = await Promise.all([listWorkouts(db, athlete.id, { from: addDays(today, -27) }), painLookup(ctx)]);
        return { ...base, plan: NO_PLAN, træningerSeneste28Dage: workouts.map((w) => ({ ...runOut(w, null, painOf), session: w.activity ?? w.type, type: w.type })) };
      }
      const { meta, plan } = active;
      const week = weekForDate(plan, today);
      let uge: unknown = null;
      if (week) {
        const summary = await getWeeklySummary(db, athlete.id, week.weekNo);
        const sessions = summary.sessions.map((s) => ({
          sessionId: s.sessionId,
          navn: s.name,
          dag: DAG[s.day],
          planlagtDag: isRepeated(week, s.sessionId) ? DAG[s.plannedDay] : null,
          dato: dateOfDay(week, s.day),
          status: s.status,
          årsag: s.skipReason,
          lys: s.light,
          valgfri: s.optional || null,
        }));
        uge = {
          nr: week.weekNo,
          afUger: plan.weeks.length,
          fase: week.phase,
          fokus: week.focus,
          km: week.kmLabel,
          lavet: `${summary.done}/${summary.planned}`,
          iDag: sessions.filter((s) => s.dato === today),
          sessioner: sessions,
          // Planer med mobilitetsrunder: dagens runder, fx [{ runde: "morgen", lavet: "7/7" }, { runde: "aften", lavet: "0/7" }].
          mobilitetIDag: plan.mobility?.schedule?.map((runde) => {
            const r = summary.mobilityRounds.find((x) => x.date === today && x.round === runde);
            return { runde, lavet: `${r?.done ?? 0}/${plan.mobility!.items.length}` };
          }),
        };
      }
      const reminderDays = plan.mobility?.measurement?.reminderDays ?? DEFAULT_REMINDER_DAYS;
      return {
        ...base,
        planversion: meta.version,
        planStart: plan.startDate,
        planSlut: planEndDate(plan),
        løbsdato: plan.raceDate ?? null,
        uge: uge ?? (today < plan.startDate ? 'planen er ikke startet' : 'planen er slut'),
        mobilitetstests: mobility.map(({ test, points }) => {
          const due = measurementDue(points, today, reminderDays);
          return { test: test.name, dageSidenSidste: due.days, påmindelseEfterDage: reminderDays, skalMåles: due.due };
        }),
      };
    },
  }),

  tool({
    name: 'hent_profil',
    title: 'Atletens profil',
    description:
      'Atletens navn, tærskelpuls, smerte-monitors med trafiklysets grænser og mobilitetstests (med id), aktiv planversion og periode, og om en træner har adgang. ' +
      'Brug den før du laver en ny plan eller foreslår ændringer af overvågningen (også grænserne, med foreslaa_overvaagning).',
    input: z.object({}),
    readOnly: true,
    async run({ db, athlete }) {
      const [monitors, tests, active, coaches] = await Promise.all([
        listMonitors(db, athlete.id),
        listMobilityTests(db, athlete.id),
        findActivePlan(db, athlete.id),
        db.prepare("SELECT COUNT(*) AS n FROM athlete_access WHERE athlete_id = ? AND role = 'traener'").bind(athlete.id).first<number>('n'),
      ]);
      return {
        navn: athlete.name,
        tærskelpuls: athlete.threshold_hr,
        monitors: monitors.map((m) => ({ id: m.id, monitor: m.label, aktiv: m.active, grænser: graenser(thresholdsOf(m)), regel: ruleText(thresholdsOf(m)) })),
        mobilitetstests: tests.map((t) => ({ id: t.id, navn: t.name, enhed: t.unit, prSide: t.per_side, aktiv: t.active, instruktion: t.instructions })),
        plan: active
          ? {
              version: active.meta.version,
              titel: active.plan.title,
              start: active.plan.startDate,
              løbsdato: active.plan.raceDate ?? null,
              uger: active.plan.weeks.length,
              slut: planEndDate(active.plan),
            }
          : 'ingen aktiv plan endnu',
        // Uden navne: forbindelsen handler kun om atleten. Hvem det er, står i appen under Indstillinger → Deling.
        adgang: coaches ? `atleten selv og ${coaches} ${coaches === 1 ? 'træner' : 'trænere'}` : 'kun atleten selv',
      };
    },
  }),

  tool({
    name: 'hent_plan',
    title: 'Planen',
    description:
      'Den aktive planversion (eller en angivet version) i kompakt form: sessioner, øvelser og dosering pr. ugeinterval, ugeprogrammet, ' +
      'mobilitet og trafiklysregler. Hver variant og uge har en "sti" (JSON Pointer). Angiv "sti" for at få den rå JSON under stien, ' +
      'fx "/sessions/2/slots/1" — brug det, når du skal skrive en patch til foreslaa_planaendring. ' +
      PLAN_FORMAT,
    input: z.object({
      version: z.int().min(1).optional().describe('Planversion. Udelades for den aktive.'),
      sti: z.string().max(300).optional().describe('JSON Pointer ind i planen, fx "/weeks/4". Giver rå JSON for netop den del.'),
    }),
    readOnly: true,
    async run({ db, athlete }, { version, sti }) {
      const found = version ? await getPlanVersion(db, athlete.id, version) : await findActivePlan(db, athlete.id);
      if (!found) return { plan: NO_PLAN };
      const { meta, plan } = found;
      if (sti !== undefined) {
        try {
          return { version: meta.version, sti, json: getAt(plan, sti) };
        } catch (e) {
          if (e instanceof PatchError) throw new NotFoundError(e.message);
          throw e;
        }
      }
      return {
        version: meta.version,
        aktiv: meta.is_active,
        kilde: meta.source,
        note: meta.note,
        titel: plan.title,
        start: plan.startDate,
        slut: planEndDate(plan),
        løbsdato: plan.raceDate ?? null,
        sessioner: plan.sessions.map((s: Session, si) => {
          const base = { id: s.id, navn: s.name, type: s.kind, sti: `/sessions/${si}` };
          if (s.kind === 'styrke')
            return {
              ...base,
              mobilitet: s.mobility,
              pladser: s.slots.map((slot, sli) => ({
                id: slot.id,
                fokus: slot.focus,
                varianter: slot.variants.map((v, vi) => ({
                  uger: weeksText(v.weeks),
                  sti: `/sessions/${si}/slots/${sli}/variants/${vi}`,
                  øvelser: v.exercises.map((pe) => ({
                    exerciseId: pe.exerciseId,
                    navn: pe.label ?? getExercise(plan, pe.exerciseId)?.name,
                    dosering: doseText(plan, pe.exerciseId, pe.dose),
                    tempo: pe.dose.tempo,
                    note: pe.dose.note,
                    alternativ: pe.alternative && `${pe.alternative.exerciseId}: ${pe.alternative.condition}`,
                  })),
                })),
              })),
              progression: s.progression.map((p) => `uge ${weeksText([p.weeks])}: ${p.sets} sæt, RPE ${p.rpe}${p.note ? ` (${p.note})` : ''}`),
            };
          if (s.kind === 'mobilitet') return s.yoga ? { ...base, yoga: yogaOut(s.yoga) } : base;
          return { ...base, kode: s.code, hovedsæt: s.mainSet, tempo: s.targetPace, total: s.totalApprox, formål: s.purpose };
        }),
        uger: plan.weeks.map((w, wi) => ({
          uge: w.weekNo,
          start: w.startDate,
          fase: w.phase,
          fokus: w.focus,
          km: w.kmLabel,
          sti: `/weeks/${wi}`,
          sessioner: w.sessions.map((s) => ({ id: s.sessionId, dag: DAG[s.day], label: s.label, valgfri: s.optional || null, betingelse: s.condition })),
        })),
        mobilitet: plan.mobility && {
          øvelser: plan.mobility.items.map((i) => `${i.name} (${i.dose})`),
          runder: plan.mobility.schedule ?? 'én gang dagligt',
          målingUger: plan.mobility.measurement?.weeks,
        },
        // Signalet kommer fra monitorens grænser, ikke fra planens tekst (som kan være skrevet efter en ældre regel).
        trafiklys: plan.groin && {
          regel: 'Beregnes pr. monitor og session ud fra grænserne i hent_profil (se hent_smertetrend). Planens egne signaltekster bruges ikke.',
          handling: Object.fromEntries((['grøn', 'gul', 'rød'] as const).map((c) => [c, plan.groin!.rules.find((r) => r.color === c)?.action ?? ACTION[c]])),
        },
        port: plan.groin?.gate,
        mål: plan.goals,
      };
    },
  }),

  tool({
    name: 'hent_uge',
    title: 'En uge: planlagt og lavet',
    description:
      'Én uge: planlagt vs. lavet pr. session (dosering, løbetal, RPE, smerte under og morgen pr. monitor med lys, note), trafiklys pr. session ' +
      '(det værste på tværs af monitors), volumen pr. øvelse, løbe-km, aktiviteter uden for planen, mobilitetsrunder (morgen/aften) og noter til ugen. ' +
      'Brug sessionId herfra, når et løb skal knyttes til en planlagt session. ' +
      PAIN_RULE,
    input: z.object({ uge: Uge.describe('Ugenummer i planen, fx 5') }),
    readOnly: true,
    async run(ctx, { uge }) {
      const { db, athlete } = ctx;
      const active = await findActivePlan(db, athlete.id);
      if (!active) return { uge, plan: NO_PLAN };
      const { plan } = active;
      const [summary, view, workouts, notes, pain] = await Promise.all([
        getWeeklySummary(db, athlete.id, uge),
        getWeek(db, athlete.id, uge),
        listWorkouts(db, athlete.id, { weekNo: uge }),
        listCoachNotes(db, athlete.id, { weekNo: uge }),
        painLookup(ctx),
      ]);
      // Kun denne plans uge: en tidligere plans uge med samme nummer ligger før den.
      const weekWorkouts = workouts.filter((w) => inPlanWeek(w, view.week));
      // Træningerne pr. forekomst: en session der står flere gange i ugen, har en status pr. dag.
      const byOccurrence = assignToOccurrences(
        view.week,
        weekWorkouts,
        (x) => x.planned_session_id,
        (x) => x.planned_day,
      );
      const sessions = view.sessions.map((ws) => {
        const s = summary.sessions.find((x) => x.sessionId === ws.session.id && x.plannedDay === ws.scheduled.plannedDay);
        const w = byOccurrence.get(occurrenceKey(ws.session.id, ws.scheduled.plannedDay))?.[0];
        const session = ws.session;
        const planned =
          session.kind === 'styrke'
            ? ws.strength?.slots.flatMap((slot) => slot.exercises.map((e) => `${e.label}: ${doseText(plan, e.exercise.id, e.planned.dose)}`))
            : session.kind === 'mobilitet'
              ? session.yoga && `${yogaOut(session.yoga).minutter} min yoga: ${session.yoga.poses.map(poseName).join(', ')}`
              : [ws.scheduled.label, session.mainSet, session.targetPace && `tempo ${session.targetPace}`].filter(Boolean).join(' · ');
        return {
          sessionId: session.id,
          navn: session.name,
          dag: DAG[ws.scheduled.day],
          dato: ws.date,
          planlagtDag: ws.scheduled.repeated ? DAG[ws.scheduled.plannedDay] : null,
          flyttetFra: ws.scheduled.moved ? DAG[ws.scheduled.plannedDay] : null,
          valgfri: ws.scheduled.optional || null,
          status: s?.status,
          lys: s?.light,
          planlagt: planned,
          lavet:
            w && !w.skipped_at
              ? { dato: w.date, rpe: w.rpe, smerte: pain(w.uuid), note: w.note, ...(w.type !== 'styrke' && runOut(w, plan, pain)), id: undefined }
              : null,
          sprungetOver: w?.skipped_at ? { årsag: w.skip_reason, note: w.note } : null,
        };
      });
      return {
        uge,
        start: summary.startDate,
        slut: summary.endDate,
        fase: summary.phase,
        fokus: view.week.focus,
        kmPlan: view.week.kmLabel,
        lavet: `${summary.done}/${summary.planned}`,
        sprungetOver: summary.skipped,
        løbeKm: summary.runKm,
        sessioner: sessions,
        andreAktiviteter: summary.extras.map((e) => {
          const w = workouts.find((x) => x.uuid === e.workoutUuid);
          return { dato: e.date, navn: e.name, tid: e.durationSec ? formatDuration(e.durationSec) : null, km: w?.distance_km, lys: e.light, note: w?.note };
        }),
        volumen: summary.volume.map((v) => ({ exerciseId: v.exerciseId, navn: v.name, sæt: v.sets, reps: v.reps, kg: v.volumeKg })),
        trafiklys: summary.lights,
        mobilitetsdage: summary.mobilityDays,
        mobilitetsrunder: summary.mobilityRounds.map((r) => ({ dato: r.date, runde: r.round, lavet: `${r.done}/${r.total}` })),
        noter: notes.map((n) => ({ tekst: n.text, session: n.session_id, oprettet: n.created_at.slice(0, 10) })),
      };
    },
  }),

  tool({
    name: 'hent_ovelseshistorik',
    title: 'Historik for én øvelse',
    description:
      'Hver gang en øvelse er logget, nyeste først: dato, uge, sæt med vægt/reps/side, RPE, note, valgt mulighed (for "X eller Y"-øvelser), og om "Klar til mere vægt" var udløst. ' +
      'Brug list_ovelser for at finde exerciseId, fx "squat".',
    input: z.object({
      exerciseId: Slug.max(80).describe('Øvelsens id fra list_ovelser'),
      antal: z.int().min(1).max(100).default(10).describe('Hvor mange gange (standard 10)'),
    }),
    readOnly: true,
    async run({ db, athlete }, { exerciseId, antal }) {
      const [active, history] = await Promise.all([findActivePlan(db, athlete.id), getExerciseHistory(db, athlete.id, exerciseId, antal)]);
      const plan = active?.plan;
      const exercise = plan && getExercise(plan, exerciseId);
      if (!exercise && !history.length) throw new NotFoundError(`Ukendt exerciseId "${exerciseId}". Brug list_ovelser`);
      return {
        exerciseId,
        navn: exercise?.name,
        type: exercise && KIND[exercise.kind],
        prSide: exercise?.perSide || null,
        gange: history.map((h) => {
          let ready: boolean | null = null;
          try {
            const planned = plan && findPlannedDose(plan, h.sessionId, h.weekNo, exerciseId);
            if (planned) ready = readyForMoreWeight(planned.exercise, planned.dose, h.sets, h.rpe);
          } catch {
            // Sessionen findes ikke i den aktive plan.
          }
          return {
            dato: h.date,
            uge: h.weekNo,
            session: h.sessionId,
            sæt: h.sets.map((s) => compact({ nr: s.set_no, side: s.side, kg: s.weight_kg, reps: s.reps, sek: s.seconds })),
            rpe: h.rpe,
            note: h.note,
            valgt: h.variant ?? undefined,
            topKg: h.topWeight,
            volumenKg: h.volumeKg || null,
            klarTilMereVægt: ready,
          };
        }),
      };
    },
  }),

  tool({
    name: 'list_ovelser',
    title: 'Alle øvelser',
    description: 'Alle øvelser i den aktive plan med exerciseId, navn og type. Brug den til at slå id op i stedet for at gætte.',
    input: z.object({}),
    readOnly: true,
    async run({ db, athlete }) {
      const active = await findActivePlan(db, athlete.id);
      if (!active) return { plan: NO_PLAN };
      return { øvelser: active.plan.exercises.map((e) => ({ exerciseId: e.id, navn: e.name, type: KIND[e.kind], prSide: e.perSide || null, fokus: e.focus })) };
    },
  }),

  smerteTrend,
  // Det gamle navn fra fase 3 virker i én version mere.
  { ...smerteTrend, name: 'hent_lysketrend', title: 'Lyske-trend (forældet navn)', description: 'Forældet navn for hent_smertetrend. Brug hent_smertetrend.' },

  tool({
    name: 'hent_mobilitet',
    title: 'Mobilitetstests',
    description:
      'Alle målinger pr. mobilitetstest (fx ankelbevægelighed i cm, højre og venstre). For tests pr. side vises forskellen venstre − højre over tid.',
    input: z.object({}),
    readOnly: true,
    async run({ db, now, athlete }) {
      const [active, trend] = await Promise.all([findActivePlan(db, athlete.id), getMobilityTrend(db, athlete.id, { includeInactive: true })]);
      const reminderDays = active?.plan.mobility?.measurement?.reminderDays ?? DEFAULT_REMINDER_DAYS;
      return {
        tests: trend.map(({ test, points }) => {
          const due = measurementDue(points, todayInCopenhagen(now), reminderDays);
          const diffs = points.map((p) => p.diff).filter((d): d is number => d != null);
          return {
            id: test.id,
            test: test.name,
            enhed: test.unit,
            aktiv: test.active,
            målinger: points.map((p) => ({ dato: p.date, højre: p.right, venstre: p.left, værdi: p.value, forskel: p.diff, note: p.note })),
            forskelÆndring: diffs.length > 1 ? Math.round((diffs.at(-1)! - diffs[0]) * 10) / 10 : null,
            dageSidenSidste: due.days,
          };
        }),
        planlagteUger: active?.plan.mobility?.measurement?.weeks,
      };
    },
  }),

  tool({
    name: 'hent_lob',
    title: 'Løb',
    description: 'Løb i en periode med distance, tid, tempo, puls, RPE, smerte og note, ældste først.',
    input: z.object({
      fra: IsoDate.optional().describe('Fra og med (YYYY-MM-DD)'),
      til: IsoDate.optional().describe('Til og med (YYYY-MM-DD)'),
    }),
    readOnly: true,
    async run(ctx, { fra, til }) {
      const [active, runs, pain] = await Promise.all([
        findActivePlan(ctx.db, ctx.athlete.id),
        listWorkouts(ctx.db, ctx.athlete.id, { from: fra, to: til, type: 'løb' }),
        painLookup(ctx),
      ]);
      return { løb: runs.map((w) => runOut(w, active?.plan ?? null, pain)) };
    },
  }),

  tool({
    name: 'foreslaa_planaendring',
    title: 'Foreslå en planændring',
    description:
      'Foreslår en ændring til den aktive plan som JSON Patch (RFC 6902). Forslaget bliver ALDRIG aktivt af sig selv: ' +
      'atleten godkender eller afviser det i appen. Hent stierne med hent_plan (og evt. hent_plan med "sti" for rå JSON). ' +
      'Regler: et exerciseId må aldrig ændres, fjernes eller genbruges — nye øvelser tilføjes til /exercises med et nyt id. ' +
      'Resultatet skal bestå plan-skemaet. Har atleten ingen plan, så brug foreslaa_ny_plan. Svaret har forslagets id og en læsbar diff; vis diffen. ' +
      PLAN_FORMAT,
    input: z.object({
      summary: Summary.describe('Kort titel, bliver noten på den nye planversion. Fx "Enbens RDL 3 × 10 i uge 5–8"'),
      rationale: Rationale,
      patch: JsonPatch.describe(`JSON Patch mod den aktive planversion. Højst 200 operationer og ${MAX_PATCH_BYTES / 1000} KB.`),
      maalId: z.uuid().optional().describe('Målet planen arbejder mod (hent_maal). Knyttes til planversionen ved godkendelse'),
    }),
    readOnly: false,
    async run({ db, now, athlete }, { maalId, ...input }) {
      const p = await createProposal(db, athlete.id, { ...input, goalId: maalId }, now.toISOString());
      return { id: p.id, status: p.status, modVersion: p.baseVersion, diff: p.diff, besked: 'Forslaget venter på godkendelse i appen. Intet er ændret endnu.' };
    },
  }),

  tool({
    name: 'foreslaa_ny_plan',
    title: 'Foreslå en ny plan',
    description:
      'Foreslår en komplet plan (samme JSON-format som hent_plan med "sti": ""), fx atletens første plan eller en ny blok. ' +
      'Planen valideres mod plan-skemaet og lander som et forslag, som atleten godkender i appen; så bliver den den aktive planversion. ' +
      'Et exerciseId der har været brugt før, må ikke skifte betydning. Hent profilen med hent_profil først (monitors, tærskelpuls). ' +
      PLAN_FORMAT,
    input: z.object({
      summary: Summary.describe('Kort titel, fx "Første plan: 12 uger mod 10 km"'),
      rationale: Rationale,
      plan: z.record(z.string(), z.unknown()).describe(`Hele planen som JSON (schemaVersion 1). Højst ${MAX_PLAN_BYTES / 1000} KB.`),
      maalId: z.uuid().optional().describe('Målet blokken arbejder mod (hent_maal). Knyttes til planversionen ved godkendelse'),
    }),
    readOnly: false,
    async run({ db, now, athlete }, { maalId, ...input }) {
      const p = await createNewPlanProposal(db, athlete.id, { ...input, goalId: maalId }, now.toISOString());
      return { id: p.id, status: p.status, diff: p.diff, besked: 'Planen venter på godkendelse i appen. Intet er ændret endnu.' };
    },
  }),

  tool({
    name: 'foreslaa_overvaagning',
    title: 'Foreslå ændret overvågning',
    description:
      'Foreslår at tilføje eller deaktivere en smerte-monitor (fx "Højre knæ"), ændre en monitors trafiklysgrænser, eller tilføje/deaktivere en ' +
      'mobilitetstest (fx "Ankelbevægelighed", cm, pr. side). Grænserne (aendr_graenser) er højeste score der stadig er grøn og gul, under træning og ' +
      'morgenen efter, hele tal 0–10, grøn højst lig gul; udeladte felter beholder deres værdi. Godkendes i appen som andre forslag. ' +
      'Id\'er og nuværende grænser findes med hent_profil.',
    input: z.object({
      summary: Summary.describe('Kort titel, fx "Overvåg højre knæ"'),
      rationale: Rationale,
      aendringer: z.array(MonitoringChange).min(1).max(10),
    }),
    readOnly: false,
    async run({ db, now, athlete }, { summary, rationale, aendringer }) {
      const p = await createMonitoringProposal(db, athlete.id, { summary, rationale, changes: aendringer }, now.toISOString());
      return { id: p.id, status: p.status, diff: p.diff, besked: 'Forslaget venter på godkendelse i appen.' };
    },
  }),

  tool({
    name: 'list_yogastillinger',
    title: 'Yogastillinger',
    description:
      'Katalog over yoga- og mobilitetsstillinger appen kan afspille (med figur, udførelse og lyd ved skift), og hvilke områder de gør mere mobile. ' +
      'Brug poseId herfra, hvis du selv vælger stillingerne i foreslaa_yogarutine.',
    input: z.object({ omraade: YogaArea.optional().describe('Kun stillinger til dette område') }),
    readOnly: true,
    async run(_ctx, { omraade }) {
      return {
        områder: YOGA_AREAS.map((a) => ({ id: a, navn: AREA_LABEL[a], stillinger: AREA_POSES[a] })),
        stillinger: YOGA_POSES.filter((p) => !omraade || p.areas.includes(omraade)).map((p) => ({
          poseId: p.id,
          navn: p.name,
          alias: p.alias,
          områder: p.areas,
          prSide: p.perSide || null,
          standardSek: p.seconds,
          rolle: p.role,
        })),
      };
    },
  }),

  tool({
    name: 'foreslaa_yogarutine',
    title: 'Foreslå en yogarutine',
    description:
      'Laver en yoga-/mobilitetsrutine og lægger den i planen som en session, ligesom resten af træningen: hvor lang tid (minutter), hvilke områder ' +
      'der skal blive mere mobile (omraader), og hvor ofte (gangePrUge, evt. faste dage). Appen afspiller rutinen med figur, nedtælling og lyde ' +
      'ved skift, på telefonen eller castet til et TV. Mobilitetstestene tages automatisk med: et område med en test kommer med, ' +
      'og den strammeste side får længere tid og tages først. Spørger atleten om immobilitet et sted, så tag området med i omraader. ' +
      'Uden stillinger bygger appen rutinen selv (åbning, fokusområderne på skift, afslutning) så den rammer tiden; med stillinger (poseId fra ' +
      'list_yogastillinger) bruges din rækkefølge og dine tider. Dagene vælges jævnt fordelt og helst på dage uden styrke. Angiv sessionId for at ' +
      'erstatte en eksisterende yogasession. Bliver et forslag, som atleten godkender i appen; vis diffen og rutinen.',
    input: z.object({
      minutter: z.int().min(5).max(90).optional().describe('Rutinens længde. Påkrævet, medmindre stillinger er angivet.'),
      omraader: z.array(YogaArea).max(9).default([]).describe('Områder der skal blive mere mobile, vigtigste først'),
      gangePrUge: z.int().min(1).max(7).describe('Hvor mange gange om ugen'),
      dage: z.array(z.int().min(1).max(7)).min(1).max(7).optional().describe('Faste ugedage (1 = mandag … 7 = søndag). Erstatter gangePrUge.'),
      fraUge: Uge.optional().describe('Første uge. Standard: denne uge'),
      tilUge: Uge.optional().describe('Sidste uge. Standard: planens sidste'),
      navn: Tekst(60).optional().describe('Sessionens navn, fx "Yoga · hofter og ankler"'),
      sessionId: Slug.max(80).optional().describe('Eksisterende yogasession der skal erstattes (fra hent_plan)'),
      brugTests: z.boolean().default(true).describe('Brug mobilitetstestene til områder og stram side (standard ja)'),
      stillinger: z
        .array(
          z.object({
            poseId: Slug.max(80),
            sekunder: z.int().min(5).max(600).describe('Pr. side for ensidige stillinger'),
            navn: Tekst(80).optional().describe('Kun for en stilling uden for kataloget'),
            prSide: z.boolean().optional(),
            hoejreSek: z.int().min(5).max(600).optional().describe('Afvigende tid på højre side'),
            venstreSek: z.int().min(5).max(600).optional().describe('Afvigende tid på venstre side'),
            cue: Tekst(300).optional(),
          }),
        )
        .min(1)
        .max(60)
        .optional()
        .describe('Egen rækkefølge af stillinger. Udelades for at lade appen bygge rutinen.'),
      summary: Summary.optional().describe('Kort titel. Standard: navn, minutter og hvor ofte'),
      rationale: Rationale,
    }),
    readOnly: false,
    async run({ db, now, athlete }, i) {
      for (const p of i.stillinger ?? [])
        if (!catalogPose(p.poseId) && !p.navn) throw new ValidationError(`Ukendt poseId "${p.poseId}". Brug list_yogastillinger, eller angiv navn`);
      const routine: YogaRoutine | undefined = i.stillinger && {
        areas: i.omraader,
        transitionSec: 3,
        poses: i.stillinger.map((p) => ({
          poseId: p.poseId,
          seconds: p.sekunder,
          ...(p.navn && { name: p.navn }),
          ...(p.prSide !== undefined && { perSide: p.prSide }),
          ...(p.cue && { cue: p.cue }),
          ...((p.hoejreSek || p.venstreSek) && { sideSeconds: { ...(p.hoejreSek && { H: p.hoejreSek }), ...(p.venstreSek && { V: p.venstreSek }) } }),
        })),
      };
      const r = await proposeYogaRoutine(
        db,
        athlete.id,
        {
          minutes: i.minutter,
          areas: i.omraader,
          timesPerWeek: i.dage?.length ?? i.gangePrUge,
          days: i.dage,
          fromWeek: i.fraUge,
          toWeek: i.tilUge,
          name: i.navn,
          sessionId: i.sessionId,
          routine,
          useTests: i.brugTests,
          summary: i.summary,
          rationale: i.rationale,
        },
        now,
      );
      const weekDays = [...new Set(r.schedule.map((s) => s.days.map((d) => DAG[d]).join(', ')))];
      return {
        id: r.proposal.id,
        status: r.proposal.status,
        diff: r.proposal.diff,
        session: { sessionId: r.session.id, navn: r.session.name },
        rutine: yogaOut(r.routine),
        uger: `${r.fromWeek}–${r.toWeek}`,
        dage: weekDays.length === 1 ? weekDays[0] : r.schedule.map((s) => `uge ${s.week}: ${s.days.map((d) => DAG[d]).join(', ')}`),
        fraMobilitetstests: r.insights.map((x) => x.note),
        besked: 'Rutinen venter på godkendelse i appen. Derefter står den på dagene og kan afspilles og castes til TV.',
      };
    },
  }),

  tool({
    name: 'log_lob',
    title: 'Log et løb',
    description:
      LOG_RUN +
      ' Et løb fra uret logges med corosActivityId (labelId fra COROS): findes et løb med samme aktivitet allerede, oprettes intet, og det eksisterende returneres.',
    input: z.object({
      dato: IsoDate.optional().describe('YYYY-MM-DD. Standard: i dag'),
      distanceKm: z.number().positive().max(100),
      tid: z.string().max(10).describe('Varighed, "mm:ss" eller "t:mm:ss"'),
      puls: z.int().min(30).max(250).optional().describe('Gennemsnitspuls'),
      rpe: z.number().min(1).max(10).multipleOf(0.5).optional(),
      smerte: z
        .array(z.object({ monitorId: z.int().min(1), score: z.int().min(0).max(10) }))
        .max(20)
        .optional()
        .describe('Smerte under løbet pr. monitor (id fra hent_profil), 0–10'),
      note: z.string().trim().max(1000).optional(),
      sessionId: Slug.max(80).optional().describe('Planens løbesession i ugen (sessionId fra hent_uge)'),
      corosActivityId: z.string().trim().min(1).max(40).optional().describe('Aktivitetens id i COROS (labelId), så løbet aldrig logges to gange'),
    }),
    readOnly: false,
    ownerOnly: true,
    async run(ctx, i) {
      const { db, now, athlete } = ctx;
      if (i.corosActivityId && !athlete.claude_coros) throw new ForbiddenError(notOwnWatch(athlete));
      const plan = (await findActivePlan(db, athlete.id))?.plan ?? null;
      const { workout, existing } = await logRun(
        db,
        athlete.id,
        {
          date: i.dato ?? todayInCopenhagen(now),
          distanceKm: i.distanceKm,
          durationSec: parseTid(i.tid),
          avgHr: i.puls ?? null,
          rpe: i.rpe ?? null,
          pain: i.smerte ?? [],
          note: i.note ?? null,
          sessionId: i.sessionId ?? null,
          corosActivityId: i.corosActivityId ?? null,
        },
        now,
      );
      if (existing) return { findesAllerede: runOut(workout, plan, await painLookup(ctx)), besked: 'Løbet med denne COROS-aktivitet er allerede logget. Intet er oprettet' };
      return { oprettet: runOut(workout, plan, await painLookup(ctx)) };
    },
  }),

  tool({
    name: 'skriv_note',
    title: 'Skriv en note til atleten',
    description:
      'Efterlader en note i appen (kræver atletens egen forbindelse, ikke en træners), knyttet til en uge, en session i en uge, eller generel (uden uge). Brug når der bliver bedt om det, ' +
      'eller når en kort påmindelse hører til en bestemt uge eller session. Noten vises, til atleten lukker den.',
    input: z.object({
      tekst: Tekst(2000),
      uge: Uge.optional().describe('Ugenummer. Udelades for en generel note.'),
      sessionId: Slug.max(80).optional().describe('Session i ugen, fx "styrke-a". Uden uge bruges denne uge.'),
    }),
    readOnly: false,
    ownerOnly: true,
    async run({ db, now, athlete }, { tekst, uge, sessionId }) {
      let weekNo = uge ?? null;
      if (sessionId && weekNo === null) {
        const { plan } = await getActivePlan(db, athlete.id);
        weekNo = weekForDate(plan, todayInCopenhagen(now))?.weekNo ?? null;
        if (weekNo === null) throw new ValidationError('Angiv uge: i dag ligger uden for planen');
      }
      const n = await createCoachNote(db, athlete.id, { text: tekst, weekNo, sessionId: sessionId ?? null }, now.toISOString());
      return { id: n.uuid, uge: n.week_no, session: n.session_id, tekst: n.text, besked: 'Noten vises i appen.' };
    },
  }),
  ...GOAL_TOOLS,
];

const notOwnWatch = (athlete: Pick<Athlete, 'name'>) =>
  `COROS på denne Claude-konto er ikke sat som ${genitive(athlete.name)} ur, så intet derfra kan gemmes her. ${athlete.name} kan ændre det i appen under Indstillinger → Claude`;

/**
 * Værktøjerne forbindelsen viser. Flere atleter kan dele én Claude-konto, hvor COROS er den enes ur: for de andre vises
 * gem_coros_data og corosActivityId slet ikke. Det gamle hent_lysketrend vises kun, hvor der er en lyske-monitor.
 */
export async function visibleTools(db: D1Database, athlete: Athlete): Promise<ToolDef[]> {
  const groin = (await listMonitors(db, athlete.id)).some((m) => /lyske/i.test(m.label));
  return TOOLS.filter((t) => (t.name !== 'hent_lysketrend' || groin) && (!t.claudeCorosOnly || athlete.claude_coros)).map((t) =>
    t.name === 'log_lob' && !athlete.claude_coros ? { ...t, description: LOG_RUN, input: t.input.omit({ corosActivityId: true }) } : t,
  );
}

/** Navn og instruktioner for forbindelsen, så Claude ved hvis data den indeholder. */
export function serverInfo(athlete: Pick<Athlete, 'name' | 'claude_coros'>, role: Role) {
  const whose = genitive(athlete.name);
  return {
    name: `Træningsnav – ${athlete.name}`,
    instructions:
      `Denne forbindelse indeholder kun ${whose} træningsdata (plan, logs, smerte og mobilitet). Brug den ikke til andres træning. ` +
      'Start med hent_status, og hent_profil når du skal kende monitors (med trafiklysets grænser), tests og tærskelpuls. Datoer er YYYY-MM-DD i dansk tid. ' +
      `Smerte-trafiklys: ${PAIN_RULE} ` +
      `Ændringer foreslås med foreslaa_planaendring, foreslaa_ny_plan og foreslaa_overvaagning og godkendes af ${athlete.name} i appen. ` +
      'Yoga- og mobilitetsrutiner (tid, områder, hvor ofte) laves med foreslaa_yogarutine. ' +
      `Mål og fremdrift: hent_maal, hent_maalfremdrift og hent_metrik (list_metrikker viser metrikkerne). Nye eller ændrede mål og milepæle foreslås med foreslaa_maal og venter på ${genitive(athlete.name)} godkendelse; gæt aldrig mål, tider eller datoer. ` +
      'Smerte-trafiklyset går forud for al fremdrift. ' +
      (role === 'ejer'
        ? (athlete.claude_coros
            ? 'Målinger fra COROS gemmes med gem_coros_data (fra dagen efter corosSenest i hent_status), og løb fra uret logges med log_lob og corosActivityId. '
            : `Andre connectorer på Claude-kontoen (fx COROS) er ikke ${whose} data: brug dem aldrig om ${athlete.name}, og gem intet derfra. `) +
          'log_lob og skriv_note bruges kun, når der bliver bedt om det.'
        : `Du er forbundet som træner: du kan læse og foreslå, men ikke logge løb, skrive noter eller gemme målinger for ${athlete.name}.`),
  };
}

// ─── Kald med validering, fejlhåndtering og revisionslog ────────────────────

export interface ToolResult {
  ok: boolean;
  text: string;
  error?: McpErrorKind;
}

function classify(e: unknown): { kind: McpErrorKind; message: string } {
  if (e instanceof ZodError)
    return {
      kind: 'ugyldigt-input',
      message: `Ugyldige argumenter: ${e.issues
        .slice(0, 8)
        .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
        .join('; ')}`,
    };
  const status = (e as { status?: number }).status;
  const message = (e as Error).message;
  if (status === 400) return { kind: 'ugyldigt-input', message };
  if (status === 403) return { kind: 'ingen-adgang', message };
  if (status === 404) return { kind: 'ikke-fundet', message };
  if (status === 409) return { kind: 'konflikt', message };
  console.error(e);
  return { kind: 'serverfejl', message: 'Serverfejl. Prøv igen senere.' };
}

/** Validerer input, kører værktøjet for forbindelsens atlet og logger kaldet (uden input-indhold) i mcp_audit. */
export async function callTool(ctx: ToolContext, name: string, args: unknown): Promise<ToolResult> {
  const started = Date.now();
  const def = TOOLS.find((t) => t.name === name);
  const atlet = { slug: ctx.athlete.slug, navn: ctx.athlete.name };
  let result: ToolResult;
  if (!def) result = { ok: false, text: JSON.stringify({ atlet, fejl: `Ukendt værktøj: ${name}` }), error: 'ikke-fundet' };
  else
    try {
      if (def.ownerOnly && ctx.role !== 'ejer') throw new ForbiddenError(`${def.name} kan kun bruges på ${genitive(ctx.athlete.name)} egen forbindelse, ikke som træner`);
      if (def.claudeCorosOnly && !ctx.athlete.claude_coros) throw new ForbiddenError(notOwnWatch(ctx.athlete));
      const input = def.input.parse(args ?? {});
      result = { ok: true, text: JSON.stringify(compact({ atlet, ...(await def.run(ctx, input)) })) };
    } catch (e) {
      const { kind, message } = classify(e);
      result = { ok: false, text: JSON.stringify({ atlet, fejl: message }), error: kind };
    }
  try {
    await recordMcpCall(ctx.db, {
      tool: def ? name : 'ukendt',
      ok: result.ok,
      error: result.error ?? null,
      durationMs: Date.now() - started,
      userId: ctx.userId,
      athleteId: ctx.athlete.id,
    });
  } catch (e) {
    console.error('mcp_audit', e);
  }
  return result;
}
