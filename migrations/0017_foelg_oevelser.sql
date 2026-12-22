-- Øvelserne atleten følger i Mål → Fremgang. Kun en tilføjelse.
-- JSON-liste af exerciseId i visningsrækkefølge. NULL = ikke valgt: appen viser de mest loggede vægtøvelser.
ALTER TABLE athletes ADD COLUMN followed_exercises TEXT;
