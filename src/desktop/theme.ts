// Astryx-temaet "traeningsnav": Astryx' semantiske tokens peger på appens egne i styles/tokens.css, så de to
// aldrig kan løbe fra hinanden. tokens.css skifter selv mellem lys og mørk; derfor er der kun én værdi pr. token.
// Nye Astryx-komponenter får appens udseende herfra. Ret aldrig farver på den enkelte komponent.
import { defineTheme } from '@astryxdesign/core/theme';

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

export const traeningsnavTheme = defineTheme({
  name: 'traeningsnav',
  typography: {
    scale: { base: 15, ratio: 1.15 },
    body: { family: 'var(--font-sans)' },
    heading: { family: 'var(--font-sans)' },
  },
  tokens: {
    '--color-accent': 'var(--brand-red)',
    '--color-accent-muted': tint('var(--brand-red)', 12),
    '--color-on-accent': 'var(--on-brand)',
    '--color-text-accent': 'var(--brand-ink)',
    '--color-icon-accent': 'var(--brand-red)',
    '--color-neutral': 'var(--fill)',
    '--color-background-body': 'var(--bg)',
    '--color-background-surface': 'var(--surface)',
    '--color-background-card': 'var(--surface)',
    '--color-background-popover': 'var(--surface)',
    '--color-background-muted': 'var(--fill)',
    '--color-overlay': 'var(--scrim)',
    '--color-overlay-hover': tint('var(--ink)', 5),
    '--color-overlay-pressed': tint('var(--ink)', 9),
    '--color-text-primary': 'var(--ink)',
    '--color-text-secondary': 'var(--ink-2)',
    '--color-text-disabled': 'var(--ink-3)',
    '--color-icon-primary': 'var(--ink)',
    '--color-icon-secondary': 'var(--ink-2)',
    '--color-icon-disabled': 'var(--ink-3)',
    '--color-border': 'var(--separator)',
    '--color-border-emphasized': 'var(--separator)',
    '--color-border-control': 'var(--ink-3)',
    '--radius-element': '10px',
    '--radius-container': '16px',
    '--size-element-md': '40px',
    '--shadow-low': 'var(--shadow-pill)',
    '--shadow-med': 'var(--shadow-float)',
    '--shadow-high': 'var(--shadow-float)',
  },
  components: {
    // Aktiv side: samme røde som fanebjælken på telefonen, på en svag rød flade.
    'side-nav-item': {
      base: { fontWeight: '500' },
      selected: { backgroundColor: tint('var(--brand-red)', 10), color: 'var(--brand-ink)', fontWeight: '600' },
    },
  },
});
