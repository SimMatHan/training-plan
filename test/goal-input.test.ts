import { describe, expect, it } from 'vitest';
import { formatMetricInput, parseClock, parseMetricInput } from '../src/logic/goalInput';

describe('målværdier som tekst', () => {
  it('læser tid, tempo, andel, minutter og decimaltal i metrikkens format', () => {
    expect(parseMetricInput('prognose_halvmaraton_sek', '1:45:00')).toBe(6300);
    expect(parseMetricInput('prognose_5km_sek', '22:30')).toBe(1350);
    expect(parseMetricInput('taerskeltempo_sek_km', '4:52')).toBe(292);
    expect(parseMetricInput('taerskeltempo_sek_km', '4:52/km')).toBe(292);
    expect(parseMetricInput('smerte_groen_andel:1', '85')).toBe(0.85);
    expect(parseMetricInput('smerte_groen_andel:1', '85 %')).toBe(0.85);
    expect(parseMetricInput('soevn_min', '7:30')).toBe(450);
    expect(parseMetricInput('kropsvaegt_kg', '79,5')).toBe(79.5);
    expect(parseMetricInput('e1rm:hip-thrust', '100 kg')).toBe(100);
  });

  it('afviser tekst der er uklar, i stedet for at gætte', () => {
    expect(parseMetricInput('prognose_halvmaraton_sek', '105')).toBeNull(); // minutter eller sekunder?
    expect(parseClock('1:75')).toBeNull();
    expect(parseMetricInput('smerte_groen_andel:1', '120')).toBeNull();
    expect(parseMetricInput('kropsvaegt_kg', '')).toBeNull();
    expect(parseMetricInput('kropsvaegt_kg', 'abc')).toBeNull();
  });

  it('skriver værdien tilbage i samme format', () => {
    for (const [key, text] of [
      ['prognose_halvmaraton_sek', '1:45:00'],
      ['taerskeltempo_sek_km', '4:52'],
      ['smerte_groen_andel:1', '85'],
      ['soevn_min', '7:30'],
      ['kropsvaegt_kg', '79,5'],
    ] as const)
      expect(formatMetricInput(key, parseMetricInput(key, text))).toBe(text);
  });
});
