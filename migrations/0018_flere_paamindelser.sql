-- Flere påmindelser pr. enhed (vejning, mobilitetstest, check-in, mål og milepæle). Kun tilføjelser.

-- Enhedens nøgler til krypterede push-beskeder (RFC 8291). NULL: enheden får kun den tomme mobilitetsbesked som før.
ALTER TABLE push_subscriptions ADD COLUMN p256dh TEXT;
ALTER TABLE push_subscriptions ADD COLUMN auth TEXT;
-- JSON-liste af påmindelser (shared/reminders.ts). NULL = kun mobilitet, som før denne migration.
ALTER TABLE push_subscriptions ADD COLUMN kinds TEXT CHECK (kinds IS NULL OR json_valid(kinds));
-- Sidste dag for de faste gentagelser (vejning, test og check-in). NULL = ingen slutdato.
ALTER TABLE push_subscriptions ADD COLUMN repeat_until TEXT;

-- Hvad der er sendt til hver enhed på hvilken dansk dato, så intet sendes to gange. Afløser last_sent_on.
CREATE TABLE push_sent (
  endpoint TEXT NOT NULL REFERENCES push_subscriptions (endpoint) ON DELETE CASCADE,
  reminder TEXT NOT NULL,
  date     TEXT NOT NULL,
  PRIMARY KEY (endpoint, reminder, date)
);
INSERT INTO push_sent (endpoint, reminder, date) SELECT endpoint, 'mobilitet', last_sent_on FROM push_subscriptions WHERE last_sent_on IS NOT NULL;
