/**
 * Server experience table (config."GameConfiguration"."ExperienceFormula", set by custom-rates.sql):
 *   level == 0 → 0
 *   otherwise  → 23 * (level + 8) * (level - 1)^2 + 0.00000237 * (level - 1)^5.7
 *
 * `experienceForLevel(n)` is the total experience needed to *reach* level n.
 * The server only sends `ExperienceForNextLevel` with `CharacterInformation`;
 * after a `CharacterLevelUpdate` the client has to derive the new bracket itself.
 */
export function experienceForLevel(level: number): number {
  if (level <= 0) return 0;
  const l = level - 1;
  return 23 * (level + 8) * l * l + 0.00000237 * l ** 5.7;
}
