// "Reducér gennemsigtighed" i Indstillinger: glas bliver til faste flader (styles.css, :root[data-solid]). Valget gælder
// kun denne enhed. iOS' egen indstilling når ikke frem til Safari, derfor kontakten.
import { useState } from 'react';

const KEY = 'traeningsnav.solid';

const stored = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const apply = (solid: boolean) => document.documentElement.toggleAttribute('data-solid', solid);

/** Kaldes før første visning, så glasset ikke blinker. */
export const applyStoredTransparency = () => apply(stored());

export function useReducedTransparency(): [boolean, (v: boolean) => void] {
  const [solid, setSolid] = useState(stored);
  return [
    solid,
    (v) => {
      setSolid(v);
      apply(v);
      try {
        localStorage.setItem(KEY, v ? '1' : '0');
      } catch {
        // Privat tilstand: gælder til appen lukkes.
      }
    },
  ];
}
