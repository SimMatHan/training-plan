import { describe, expect, it } from 'vitest';
import { monthLabels } from '../src/logic/timeline';

const labels = (from: string, to: string) => monthLabels(from, to).map((m) => m.label);

describe('månedsnavne på tidslinjen', () => {
  it('udelader en måned, der kun lige er med i kanten, og giver årstallet videre', () => {
    // 23.–30. november er ikke plads nok til navnet.
    expect(labels('2026-11-23', '2027-04-11')).toEqual(['december 2026', 'januar 2027', 'februar', 'marts', 'april']);
  });

  it('viser den første måned, når der er plads', () => {
    expect(labels('2026-10-05', '2027-02-21')).toEqual(['oktober', 'november 2026', 'december', 'januar 2027', 'februar']);
  });
});
