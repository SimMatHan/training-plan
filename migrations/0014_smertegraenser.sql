-- Smerte-trafiklysets grænser pr. monitor. Kun tilføjelser.
--
-- Reglen står i shared/painRules.ts (trafficLight). For hver monitor og session:
--   grøn  under ≤ green_max_under OG morgen ≤ green_max_morning
--   gul   under ≤ yellow_max_under OG morgen ≤ yellow_max_morning (og ikke grøn)
--   rød   over gul-grænserne, eller gul to sessioner i træk
-- Standardværdierne (3, 2, 5, 4) er de samme som DEFAULT_THRESHOLDS i koden og gælder alle eksisterende monitors.
--
-- Farven gemmes ingen steder: den beregnes ved læsning ud fra pain_scores, så al historik vises efter den gældende
-- regel og de gældende grænser. Der er derfor intet at genberegne her.
ALTER TABLE monitors ADD COLUMN green_max_under INTEGER NOT NULL DEFAULT 3 CHECK (green_max_under BETWEEN 0 AND 10);
ALTER TABLE monitors ADD COLUMN green_max_morning INTEGER NOT NULL DEFAULT 2 CHECK (green_max_morning BETWEEN 0 AND 10);
ALTER TABLE monitors ADD COLUMN yellow_max_under INTEGER NOT NULL DEFAULT 5 CHECK (yellow_max_under BETWEEN 0 AND 10);
ALTER TABLE monitors ADD COLUMN yellow_max_morning INTEGER NOT NULL DEFAULT 4 CHECK (yellow_max_morning BETWEEN 0 AND 10);
