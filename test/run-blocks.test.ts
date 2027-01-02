// Løbepasset som blokke: kun det, der står entydigt i planens tekst.
import { describe, expect, it } from 'vitest';
import planJson from '../plan/plan.v1.json';
import { PlanSchema, type RunSession } from '../shared/plan.schema';
import { outlineText, runOutline } from '../src/logic/runBlocks';

const plan = PlanSchema.parse(planJson);
const run = (id: string) => plan.sessions.find((s) => s.id === id) as RunSession;
const text = (mainSet: string, rest: string | null = null, warmup: string | null = null) => runOutline({ mainSet, rest, warmup, targetPace: null } as never);

describe('løbepassets blokke', () => {
  it('læser tærskelpasset fra planen', () => {
    const o = runOutline(run('t2'))!;
    expect(o.steps.map((s) => [s.title, s.detail, s.value])).toEqual([
      ['Opvarmning', 'Roligt', '15 min'],
      ['Strides', undefined, '4 × 20 sek'],
      ['3 intervaller', '4:25/km', '10 min'],
      ['Pause imellem', 'Jog', '2 min'],
      ['Nedløb', 'Roligt', '10 min'],
    ]);
    expect(o.blocks!.map((b) => b.seconds)).toEqual([900, 20, 20, 20, 20, 600, 120, 600, 120, 600, 600]);
    expect(outlineText(o)).toBe('Opvarmning 15 min, strides 4 × 20 sek, 3 intervaller 10 min, pause imellem 2 min, nedløb 10 min');
  });

  it('tegner ikke intervaller i meter: varigheden står der ikke', () => {
    const o = runOutline(run('i-a'))!;
    expect(o.blocks).toBeNull();
    expect(o.steps.find((s) => s.kind === 'pause')!.value).toBe('2 min');
    expect(o.steps.find((s) => s.title === '6 intervaller')!.value).toBe('800 m');
  });

  it('giver op, når noget i teksten ikke kan læses helt', () => {
    for (const id of ['l1', 'l4', 'e2', 'tt', 'lob', 'r', 'ct']) expect(runOutline(run(id)), id).toBeNull();
    expect(text('3 × 10 min', '2 min jog eller lidt mere')).toBeNull();
    expect(text('3 × 10 min', null, '15 min, som du vil')).toBeNull();
    expect(text('3 × 8–10 min')).toBeNull();
    expect(text('3 × (4 min + 2 min)')).toBeNull();
    expect(text('1 × 20 min')).toBeNull();
  });

  it('klarer sig uden opvarmning og pause', () => {
    expect(text('4x5 min', '90 sek')!.blocks!.map((b) => b.seconds)).toEqual([300, 90, 300, 90, 300, 90, 300]);
    expect(text('3 × 2,5 min')!.blocks!.map((b) => b.seconds)).toEqual([150, 150, 150]);
  });
});
