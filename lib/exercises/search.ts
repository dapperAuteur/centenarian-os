// lib/exercises/search.ts
// Matching an exercise against what a user typed. An exercise is found by its
// name or by any of its other names (aliases), so "DB RDL" finds
// "Dumbbell Romanian Deadlift".

export interface SearchableExercise {
  name: string;
  aliases?: string[] | null;
}

/** Lowercase, and treat hyphens, slashes and repeated spaces as one space. */
export function normalizeExerciseSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–—/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word typed appears in the name, or in one single alias. */
export function matchesExerciseSearch(exercise: SearchableExercise, search: string): boolean {
  const words = normalizeExerciseSearch(search).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const candidates = [exercise.name, ...(exercise.aliases ?? [])].map(normalizeExerciseSearch);
  return candidates.some((candidate) => words.every((word) => candidate.includes(word)));
}

/**
 * Order for search results: a name or alias that equals the search first,
 * then names that start with it, then the rest by name.
 */
export function rankExerciseMatches<T extends SearchableExercise>(exercises: T[], search: string): T[] {
  const needle = normalizeExerciseSearch(search);
  const score = (exercise: T): number => {
    const name = normalizeExerciseSearch(exercise.name);
    const aliases = (exercise.aliases ?? []).map(normalizeExerciseSearch);
    if (name === needle || aliases.includes(needle)) return 0;
    if (name.startsWith(needle)) return 1;
    if (aliases.some((alias) => alias.startsWith(needle))) return 2;
    return 3;
  };
  return exercises
    .filter((exercise) => matchesExerciseSearch(exercise, search))
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}
