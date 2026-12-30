-- Direkte forbindelse til Withings: serveren henter selv vægt, fedtprocent og muskelmasse. Kun tilføjelser.

-- Én forbindelse pr. atlet. Tokens er krypteret (AES-GCM); nøglen ligger i KV, så en kopi af databasen ikke giver adgang.
CREATE TABLE withings_connections (
  athlete_id        INTEGER PRIMARY KEY REFERENCES athletes (id),
  user_id           INTEGER NOT NULL REFERENCES users (id),
  key_id            TEXT    NOT NULL,
  access_token      TEXT    NOT NULL,
  refresh_token     TEXT    NOT NULL,
  token_expires_at  TEXT    NOT NULL,
  status            TEXT    NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'udløbet')),
  connected_at      TEXT    NOT NULL,
  last_attempt_at   TEXT,
  last_success_at   TEXT,
  last_error        TEXT,
  -- Kun én hentning ad gangen (Withings udskifter refresh-tokenet, hver gang det bruges).
  locked_until      TEXT
);

-- Et påbegyndt login: engangs-state (kun hash). Slettes, når det bruges eller udløber.
CREATE TABLE withings_logins (
  state_hash   TEXT    PRIMARY KEY,
  athlete_id   INTEGER NOT NULL REFERENCES athletes (id),
  user_id      INTEGER NOT NULL REFERENCES users (id),
  redirect_uri TEXT    NOT NULL,
  expires_at   TEXT    NOT NULL
);
