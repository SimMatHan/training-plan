// Øvelseslisten på I dag foldet sammen eller ud. Valget gælder kun denne enhed (se DEVICE_PREFS i data/session.ts).
import { useState } from 'react';

const KEY = 'traeningsnav.exercisesFolded';

export function useExercisesFolded(): [boolean, () => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  return [
    folded,
    () => {
      setFolded(!folded);
      try {
        localStorage.setItem(KEY, folded ? '0' : '1');
      } catch {
        // Privat tilstand: gælder til siden lukkes.
      }
    },
  ];
}
