-- Direkte forbindelse til COROS: serveren henter selv målinger og aktiviteter. Kun tilføjelser.

-- Én forbindelse pr. atlet. Tokens er krypteret (AES-GCM); nøglen ligger i KV, så en kopi af databasen ikke giver adgang.
CREATE TABLE coros_connections (
  athlete_id        INTEGER PRIMARY KEY REFERENCES athletes (id),
  user_id           INTEGER NOT NULL REFERENCES users (id),
  -- COROS' adresser og appens klient-id fra registreringen (offentlige oplysninger).
  server_json       TEXT    NOT NULL CHECK (json_valid(server_json)),
  key_id            TEXT    NOT NULL,
  access_token      TEXT    NOT NULL,
  refresh_token     TEXT,
  token_expires_at  TEXT    NOT NULL,
  status            TEXT    NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'udløbet')),
  connected_at      TEXT    NOT NULL,
  last_attempt_at   TEXT,
  last_success_at   TEXT,
  -- Seneste hentning, hvor alle kilder lykkedes. Næste hentning går tilbage hertil, så en delvis fejl ikke giver huller.
  last_complete_at  TEXT,
  last_error        TEXT,
  -- Historikken hentes bagud i bidder: næste bid slutter backfill_next; færdig når den er før backfill_from.
  backfill_from     TEXT    NOT NULL,
  backfill_next     TEXT    NOT NULL,
  -- Kun én hentning ad gangen (refresh-tokenet kan kun bruges én gang).
  locked_until      TEXT
);

-- Et påbegyndt login: engangs-state (kun hash) og PKCE-koden. Slettes, når det bruges eller udløber.
CREATE TABLE coros_logins (
  state_hash   TEXT    PRIMARY KEY,
  athlete_id   INTEGER NOT NULL REFERENCES athletes (id),
  user_id      INTEGER NOT NULL REFERENCES users (id),
  server_json  TEXT    NOT NULL CHECK (json_valid(server_json)),
  verifier     TEXT    NOT NULL,
  redirect_uri TEXT    NOT NULL,
  expires_at   TEXT    NOT NULL
);

-- Aktiviteter fra uret. Sted og koordinater gemmes bevidst ikke. Koblingen til en logget træning er
-- workouts.coros_activity_id.
CREATE TABLE coros_activities (
  athlete_id    INTEGER NOT NULL REFERENCES athletes (id),
  label_id      TEXT    NOT NULL,
  sport_type    INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  date          TEXT    NOT NULL,
  started_at    TEXT,
  ended_at      TEXT,
  duration_sec  INTEGER,
  distance_m    REAL,
  avg_hr        INTEGER,
  max_hr        INTEGER,
  cadence       INTEGER,
  elev_gain_m   REAL,
  calories      INTEGER,
  -- [{"m":1000,"sek":340,"puls":147,"max":161}] og puls pr. minut fra start: [105,143,null,…].
  laps_json     TEXT    CHECK (laps_json IS NULL OR json_valid(laps_json)),
  hr_json       TEXT    CHECK (hr_json IS NULL OR json_valid(hr_json)),
  details_at    TEXT,
  details_tries INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT    NOT NULL,
  PRIMARY KEY (athlete_id, label_id)
);
CREATE INDEX coros_activities_date ON coros_activities (athlete_id, date);
