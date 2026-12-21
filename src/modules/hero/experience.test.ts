import { describe, expect, it } from 'vitest';
import { experienceForLevel } from './experience';

describe('experienceForLevel', () => {
  it('matches the server ExperienceFormula from custom-rates.sql', () => {
    expect(experienceForLevel(0)).toBe(0);
    expect(experienceForLevel(1)).toBe(0);
    expect(experienceForLevel(2)).toBeCloseTo(230.00000237, 6);
    expect(experienceForLevel(400)).toBeCloseTo(3_079_908_106.45, 0);
  });
});
