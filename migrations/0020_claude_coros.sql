-- Om COROS-connectoren på den Claude-konto, atleten bruger, er atletens eget ur. Kun en tilføjelse.
-- Flere atleter kan dele én Claude-konto, så standard er nej: Claude må ikke gemme et andet menneskes målinger.
-- Atleter, der allerede har målinger eller løb fra COROS, beholder det, de har i dag.
ALTER TABLE athletes ADD COLUMN claude_coros INTEGER NOT NULL DEFAULT 0 CHECK (claude_coros IN (0, 1));

UPDATE athletes SET claude_coros = 1
WHERE id IN (SELECT athlete_id FROM metric_snapshots WHERE source = 'coros')
   OR id IN (SELECT athlete_id FROM workouts WHERE coros_activity_id IS NOT NULL);
