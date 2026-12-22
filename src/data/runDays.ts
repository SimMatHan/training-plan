import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';

/** Dage med et logget løb (også et, der er i gang), så et løb fra uret ikke tilbydes to gange. */
export const useRunDays = (): Set<string> | undefined =>
  useLiveQuery(async () => new Set((await db.workouts.toArray()).filter((w) => !w.deleted_at && !w.skipped_at && w.type === 'løb').map((w) => w.date)), []);
