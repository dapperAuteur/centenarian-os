// lib/workouts/library-view.ts
// Search, filter, sort and group the Workouts page's template list (plan 76,
// part 1). Pure; the groups come from templateGroups (library-groups.ts).
//
// Filters combine with AND: "Legs" and "Kettlebell" shows templates that are
// both. Favorites are always listed first.
//
// Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import { GROUP_KIND_LABELS, compareGroupNames, groupKey, type Group, type GroupKind } from './library-groups.ts';

export interface LibraryItem {
  id: string;
  name: string;
  description?: string | null;
  tags?: readonly string[] | null;
  exercise_names?: readonly string[];
  groups: readonly Group[];
  is_favorite?: boolean | null;
  use_count?: number | null;
  last_used?: string | null;
  created_at?: string | null;
}

export const SORTS = ['most_used', 'recent', 'name', 'newest'] as const;
export type LibrarySort = (typeof SORTS)[number];
export const SORT_LABELS: Record<LibrarySort, string> = {
  most_used: 'Most used',
  recent: 'Recently done',
  name: 'Name',
  newest: 'Newest',
};

/** The kinds the list can be grouped by, in menu order. */
export const GROUP_BY = ['none', 'collection', 'format', 'body', 'equipment', 'type', 'length', 'source', 'tag'] as const;
export type GroupBy = (typeof GROUP_BY)[number];
export const GROUP_BY_LABELS: Record<GroupBy, string> = { none: 'Nothing', ...GROUP_KIND_LABELS };

const normalize = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** True when every word of the query is found in the name, description, tags, exercise names or groups. */
export function matchesQuery(item: LibraryItem, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = normalize(
    [item.name, item.description ?? '', ...(item.tags ?? []), ...(item.exercise_names ?? []), ...item.groups.map((g) => g.name)].join(' '),
  );
  return words.every((w) => text.includes(w));
}

/** The templates that match the query and every chosen filter (group keys, see groupKey). */
export function filterLibrary<T extends LibraryItem>(items: readonly T[], query: string, filters: readonly string[]): T[] {
  return items.filter((item) => {
    if (!matchesQuery(item, query)) return false;
    const keys = new Set(item.groups.map(groupKey));
    return filters.every((f) => keys.has(f));
  });
}

/** Favorites first, then by the chosen order. Ties fall back to the name. */
export function sortLibrary<T extends LibraryItem>(items: readonly T[], sort: LibrarySort): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const order: Record<LibrarySort, (a: T, b: T) => number> = {
    most_used: (a, b) => (b.use_count ?? 0) - (a.use_count ?? 0),
    recent: (a, b) => (b.last_used ?? '').localeCompare(a.last_used ?? ''),
    name: () => 0,
    newest: (a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''),
  };
  return [...items].sort((a, b) => Number(!!b.is_favorite) - Number(!!a.is_favorite) || order[sort](a, b) || byName(a, b));
}

export interface LibrarySection<T> {
  /** Null for the one section of an ungrouped list. */
  name: string | null;
  items: T[];
}

/** Label of the section for templates that are in no group of the chosen kind. */
export const NOT_GROUPED: Record<GroupKind, string> = {
  format: 'Other formats',
  type: 'Other types',
  body: 'Body area not known',
  equipment: 'Equipment not known',
  source: 'Your own',
  length: 'Length not known',
  collection: 'Not in a collection',
  tag: 'No tags',
};

/**
 * Sections for the chosen Group by. A template in two groups of the kind (Legs
 * and Core) is listed in both; one in none goes in the last section. Items keep
 * their order within each section.
 */
export function groupLibrary<T extends LibraryItem>(items: readonly T[], by: GroupBy): LibrarySection<T>[] {
  if (by === 'none') return [{ name: null, items: [...items] }];
  const sections = new Map<string, T[]>();
  const rest: T[] = [];
  for (const item of items) {
    const names = item.groups.filter((g) => g.kind === by).map((g) => g.name);
    if (names.length === 0) rest.push(item);
    for (const name of names) {
      const list = sections.get(name) ?? [];
      list.push(item);
      sections.set(name, list);
    }
  }
  const out = [...sections.entries()]
    .sort(([a], [b]) => compareGroupNames(a, b))
    .map(([name, list]) => ({ name, items: list }));
  if (rest.length > 0) out.push({ name: NOT_GROUPED[by], items: rest });
  return out;
}

export interface FilterChip {
  key: string;
  kind: GroupKind;
  name: string;
  count: number;
}

/** Chips are listed by kind in this order: your collections first, your tags last. */
const CHIP_ORDER: readonly GroupKind[] = ['collection', 'format', 'body', 'equipment', 'type', 'source', 'length', 'tag'];

/** Every group at least one template is in, with its count, by kind and then in list order. */
export function filterChips(items: readonly LibraryItem[]): FilterChip[] {
  const chips = new Map<string, FilterChip>();
  for (const item of items) {
    for (const g of item.groups) {
      const key = groupKey(g);
      const chip = chips.get(key) ?? { key, kind: g.kind, name: g.name, count: 0 };
      chip.count += 1;
      chips.set(key, chip);
    }
  }
  const kindOrder = (k: GroupKind) => CHIP_ORDER.indexOf(k);
  return [...chips.values()].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || compareGroupNames(a.name, b.name));
}
