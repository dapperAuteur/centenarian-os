'use client';

// Search, filter chips, Group by and Sort for the Workouts page's template list
// (plan 76, part 1). The groups are worked out by the app (format, body area,
// equipment, type, source, length) plus the user's collections and tags.

import { Search, X } from 'lucide-react';
import { GROUP_BY, GROUP_BY_LABELS, SORTS, SORT_LABELS, type FilterChip, type GroupBy, type LibrarySort } from '@/lib/workouts/library-view';
import { GROUP_KIND_LABELS } from '@/lib/workouts/library-groups';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  chips: FilterChip[];
  filters: string[];
  onFilters: (keys: string[]) => void;
  groupBy: GroupBy;
  onGroupBy: (g: GroupBy) => void;
  sort: LibrarySort;
  onSort: (s: LibrarySort) => void;
  shown: number;
  total: number;
}

export default function LibraryToolbar({ query, onQuery, chips, filters, onFilters, groupBy, onGroupBy, sort, onSort, shown, total }: Props) {
  const toggle = (key: string) => onFilters(filters.includes(key) ? filters.filter((f) => f !== key) : [...filters, key]);
  const filtering = query.trim() !== '' || filters.length > 0;
  // Chosen filters first, so they stay in view.
  const ordered = [...chips.filter((c) => filters.includes(c.key)), ...chips.filter((c) => !filters.includes(c.key))];

  return (
    <div className="space-y-2">
      <div className="relative">
        <label htmlFor="workout-search" className="sr-only">Search workouts</label>
        <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          id="workout-search"
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search by name, exercise or tag"
          className="w-full min-h-11 border border-gray-300 rounded-lg pl-9 pr-3 text-sm bg-white"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="workout-group-by" className="block text-xs font-medium text-gray-600 mb-1">Group by</label>
          <select
            id="workout-group-by"
            value={groupBy}
            onChange={(e) => onGroupBy(e.target.value as GroupBy)}
            className="w-full min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white"
          >
            {GROUP_BY.map((g) => <option key={g} value={g}>{GROUP_BY_LABELS[g]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="workout-sort" className="block text-xs font-medium text-gray-600 mb-1">Sort by</label>
          <select
            id="workout-sort"
            value={sort}
            onChange={(e) => onSort(e.target.value as LibrarySort)}
            className="w-full min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white"
          >
            {SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
          </select>
        </div>
      </div>

      {chips.length > 0 && (
        <div role="group" aria-label="Filter workouts. Choosing more than one shows workouts that match all of them." className="-mx-1 px-1 flex gap-2 overflow-x-auto pb-1">
          {ordered.map((chip) => {
            const on = filters.includes(chip.key);
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => toggle(chip.key)}
                aria-pressed={on}
                title={GROUP_KIND_LABELS[chip.kind]}
                aria-label={`${GROUP_KIND_LABELS[chip.kind]}: ${chip.name}, ${chip.count} ${chip.count === 1 ? 'workout' : 'workouts'}`}
                className={`shrink-0 min-h-11 px-3 rounded-full border text-sm whitespace-nowrap transition ${
                  on ? 'bg-sky-600 border-sky-600 text-white' : 'bg-white border-gray-300 text-gray-800 hover:bg-gray-50'
                }`}
              >
                {chip.kind === 'tag' ? '#' : ''}{chip.name} <span className={on ? 'text-sky-100' : 'text-gray-500'}>{chip.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {filtering && (
        <div className="flex items-center justify-between gap-2" role="status">
          <p className="text-sm text-gray-600">Showing {shown} of {total} workouts</p>
          <button
            type="button"
            onClick={() => { onQuery(''); onFilters([]); }}
            className="min-h-11 inline-flex items-center gap-1 px-3 text-sm font-medium text-sky-700 hover:text-sky-800"
          >
            <X className="w-4 h-4" aria-hidden="true" /> Clear
          </button>
        </div>
      )}
    </div>
  );
}
