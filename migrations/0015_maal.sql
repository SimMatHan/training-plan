-- Fase 6: målplanlægger. Kun tilføjelser; ingen eksisterende række ændres.
--
-- Konventioner som resten af databasen:
--   athlete_id         NOT NULL, og alle forespørgsler filtrerer på det (requireAccess i API'et)
--   uuid               genereret af den der opretter (appen, eller Worker'en for Claudes forslag)
--   updated_at         ISO-tidsstempel, last-write-wins pr. post
--   deleted_at         tombstone: poster slettes aldrig fysisk, så sletninger synker og forsvinder fra kalenderfeedet
--   server_updated_at  sat af Worker ved hver skrivning; pull-cursor for sync
--   datoer             'YYYY-MM-DD' i dansk tid
--
-- goals, goal_milestones og metric_snapshots har sync-felterne, så de kan ligge i IndexedDB-cachen og redigeres
-- offline via udbakken. goal_proposals synkes ikke (hentes fra API'et som plan_proposals).
-- Enum-værdier valideres også i shared/goals.schema.ts; metrikker i shared/metrics.ts.

-- ─── Mål ────────────────────────────────────────────────────────────────────
CREATE TABLE goals (
  uuid              TEXT    PRIMARY KEY,
  athlete_id        INTEGER NOT NULL REFERENCES athletes (id),
  title             TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  kind              TEXT    NOT NULL CHECK (kind IN ('styrke', 'løb', 'vægt', 'mobilitet', 'proces', 'andet')),
  -- Kun styrkemål, og altid for dem: et exerciseId fra atletens plan.
  exercise_id       TEXT,
  -- Et procesmål kan høre til et hovedmål ("Prag skadesfri" → "lyske grøn ≥ 85 %").
  parent_uuid       TEXT,
  priority          TEXT    NOT NULL CHECK (priority IN ('A', 'B', 'C')),
  target_date       TEXT    NOT NULL,
  -- Kriteriet: metrik fra registret (shared/metrics.ts), fx 'prognose_halvmaraton_sek' eller 'e1rm:hip-thrust'.
  metric_key        TEXT,
  target_value      REAL,
  -- Kun 'hold'-mål: målet er target_value ± target_tolerance (fx 80 ± 1 kg).
  target_tolerance  REAL    CHECK (target_tolerance IS NULL OR target_tolerance > 0),
  unit              TEXT,
  -- min: ned på/under målværdien (fx en tid). max: op på/over (fx e1RM). hold: inden for intervallet.
  direction         TEXT    CHECK (direction IS NULL OR direction IN ('min', 'max', 'hold')),
  baseline_value    REAL,
  baseline_date     TEXT,
  status            TEXT    NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'opnået', 'ikke nået', 'droppet', 'pauset')),
  note              TEXT,
  source            TEXT    NOT NULL CHECK (source IN ('app', 'claude')),
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL,
  deleted_at        TEXT,
  server_updated_at TEXT    NOT NULL,
  CHECK ((metric_key IS NULL) = (target_value IS NULL)),
  CHECK ((metric_key IS NULL) = (direction IS NULL)),
  CHECK ((direction = 'hold') = (target_tolerance IS NOT NULL)),
  CHECK ((kind = 'styrke') = (exercise_id IS NOT NULL)),
  CHECK ((baseline_value IS NULL) = (baseline_date IS NULL))
);
CREATE INDEX goals_athlete_sync ON goals (athlete_id, server_updated_at);
CREATE INDEX goals_athlete_status ON goals (athlete_id, status, target_date);

-- ─── Milepæle: checkpoints, tests, løb, blokeringer, aftaler ────────────────
CREATE TABLE goal_milestones (
  uuid              TEXT    PRIMARY KEY,
  athlete_id        INTEGER NOT NULL REFERENCES athletes (id),
  -- NULL: gælder alle mål (fx en skiuge).
  goal_uuid         TEXT,
  date              TEXT    NOT NULL,
  -- Flerdages (fx en blokering fra lørdag til søndag), ellers NULL.
  end_date          TEXT    CHECK (end_date IS NULL OR end_date >= date),
  kind              TEXT    NOT NULL CHECK (kind IN ('checkpoint', 'test', 'løb', 'blokering', 'aftale')),
  title             TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  criteria          TEXT,
  outcome           TEXT,
  decided_at        TEXT,
  source            TEXT    NOT NULL CHECK (source IN ('app', 'claude')),
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL,
  deleted_at        TEXT,
  server_updated_at TEXT    NOT NULL
);
CREATE INDEX goal_milestones_athlete_sync ON goal_milestones (athlete_id, server_updated_at);
CREATE INDEX goal_milestones_athlete_date ON goal_milestones (athlete_id, date);
CREATE INDEX goal_milestones_goal ON goal_milestones (goal_uuid);

-- ─── Claudes forslag til mål ────────────────────────────────────────────────
-- Uafhængige af plan_proposals: et godkendt målforslag gør ingen planforslag forældede, og omvendt.
CREATE TABLE goal_proposals (
  uuid        TEXT    PRIMARY KEY,
  athlete_id  INTEGER NOT NULL REFERENCES athletes (id),
  created_at  TEXT    NOT NULL,
  summary     TEXT    NOT NULL,
  rationale   TEXT    NOT NULL,
  -- Operationerne (opret_maal, ret_maal, saet_status, opret_milepael, ret_milepael, slet_milepael).
  ops_json    TEXT    NOT NULL CHECK (json_valid(ops_json)),
  -- updated_at for hvert mål og hver milepæl forslaget rører, da det blev lavet: {"<uuid>": "<updated_at>"}.
  -- Er et af dem ændret siden, bliver forslaget 'forældet' i stedet for at overskrive ændringen.
  base_json   TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(base_json)),
  -- Den læsbare diff fra oprettelsen, fx ["Nyt mål: Prag halvmaraton · 3. apr 2027 · A"].
  diff_json   TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(diff_json)),
  status      TEXT    NOT NULL DEFAULT 'afventer' CHECK (status IN ('afventer', 'godkendt', 'afvist', 'forældet')),
  decided_at  TEXT
);
CREATE INDEX goal_proposals_athlete ON goal_proposals (athlete_id, status);

-- ─── Målinger (COROS og manuelle) ───────────────────────────────────────────
-- Kun metrikker der gemmes (shared/metrics.ts, stored: true). Beregnede metrikker gemmes aldrig.
-- source har bevidst ingen CHECK: 'coros' og 'manuel' nu, 'coros_fit' når FIT-import (fase 4) kommer, uden migration.
-- uuid er deterministisk ud fra (atlet, dato, metrik, kilde), så samme måling fra to enheder eller to kald er én række.
CREATE TABLE metric_snapshots (
  uuid              TEXT    PRIMARY KEY,
  athlete_id        INTEGER NOT NULL REFERENCES athletes (id),
  date              TEXT    NOT NULL,
  metric_key        TEXT    NOT NULL,
  value             REAL    NOT NULL,
  unit              TEXT    NOT NULL,
  source            TEXT    NOT NULL,
  meta_json         TEXT    CHECK (meta_json IS NULL OR json_valid(meta_json)),
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL,
  deleted_at        TEXT,
  server_updated_at TEXT    NOT NULL
);
CREATE UNIQUE INDEX metric_snapshots_key ON metric_snapshots (athlete_id, date, metric_key, source);
CREATE INDEX metric_snapshots_series ON metric_snapshots (athlete_id, metric_key, date);
CREATE INDEX metric_snapshots_athlete_sync ON metric_snapshots (athlete_id, server_updated_at);

-- ─── Eksisterende tabeller ──────────────────────────────────────────────────

-- Løb fra uret: samme COROS-aktivitet (labelId) kan kun logges én gang pr. atlet. En slettet træning blokerer ikke.
ALTER TABLE workouts ADD COLUMN coros_activity_id TEXT;
CREATE UNIQUE INDEX workouts_coros ON workouts (athlete_id, coros_activity_id) WHERE coros_activity_id IS NOT NULL AND deleted_at IS NULL;

-- Det mål en planversion (blok) primært sigter mod. Sættes, når et planforslag der nævner et mål godkendes.
ALTER TABLE plan_versions ADD COLUMN goal_uuid TEXT;

-- Kalenderfeedet: "Vis mål" og "Vis milepæle" (begge til som standard).
ALTER TABLE athletes ADD COLUMN cal_show_goals INTEGER NOT NULL DEFAULT 1 CHECK (cal_show_goals IN (0, 1));
ALTER TABLE athletes ADD COLUMN cal_show_milestones INTEGER NOT NULL DEFAULT 1 CHECK (cal_show_milestones IN (0, 1));
