'use client';

// components/admin/WorkoutLinksCard.tsx
// How the source links on workouts are used (migration 239): for each link,
// such as the NASM CES page or a course, the templates that carry it, workouts
// started from them, and clicks on Learn more, in the last 30 days and in all.
// A click is counted when it is tapped in the app; a link copied or opened from
// a right-click menu opens the source but is not counted.

import { useEffect, useState } from 'react';

interface LinkStats {
  url: string;
  label: string | null;
  templates: number;
  workouts_started: number;
  clicks_30_days: number;
  clicks_all_time: number;
  clicks_by_placement: Record<string, number>;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; ready: boolean; links: LinkStats[] };

const PLACES: Record<string, string> = {
  preview: 'preview',
  session: 'workout screen',
  finish: 'after finishing',
  program: 'program page',
  card: 'card',
};

export default function WorkoutLinksCard() {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    fetch('/api/admin/workout-links')
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const body = await r.json();
        setState({ status: 'ready', ready: body.ready === true, links: Array.isArray(body.links) ? body.links : [] });
      })
      .catch(() => setState({ status: 'error' }));
  }, []);

  return (
    <section aria-labelledby="workout-links-heading" className="bg-gray-900 border border-gray-800 rounded-xl p-5">
      <h2 id="workout-links-heading" className="text-sm font-semibold text-white mb-1">Course links on workouts</h2>
      <p className="text-xs text-gray-400 mb-3">
        Each workout source link, such as the NASM CES page or a course: the workouts that carry it, how many times they were
        started, and clicks on Learn more. A tap in the app is counted; a link someone copies or opens from a right-click
        menu still opens the page but is not counted.
      </p>
      {state.status === 'loading' && <p role="status" className="text-sm text-gray-300">Loading...</p>}
      {state.status === 'error' && <p role="alert" className="text-sm text-red-300">The counts could not be loaded. Reload the page.</p>}
      {state.status === 'ready' && !state.ready && (
        <p className="text-sm text-gray-300">Migration 239 has not been applied yet, so there are no source links to count.</p>
      )}
      {state.status === 'ready' && state.ready && state.links.length === 0 && (
        <p className="text-sm text-gray-300">No workout has a source link yet.</p>
      )}
      {state.status === 'ready' && state.links.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left text-gray-200">
            <caption className="sr-only">Clicks and workouts started per source link</caption>
            <thead className="text-xs text-gray-400">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Link</th>
                <th scope="col" className="py-2 pr-3 font-medium text-right">Workouts</th>
                <th scope="col" className="py-2 pr-3 font-medium text-right">Started</th>
                <th scope="col" className="py-2 pr-3 font-medium text-right">Clicks, 30 days</th>
                <th scope="col" className="py-2 font-medium text-right">Clicks, all</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {state.links.map((l) => (
                <tr key={l.url}>
                  <td className="py-2 pr-3 align-top">
                    <p className="text-gray-100">{l.label ?? l.url}</p>
                    <p className="text-xs text-gray-400 break-all">{l.url}</p>
                    {Object.keys(l.clicks_by_placement).length > 0 && (
                      <p className="text-xs text-gray-400">
                        {Object.entries(l.clicks_by_placement).map(([k, v]) => `${v} from ${PLACES[k] ?? k}`).join(', ')}
                      </p>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right align-top">{l.templates}</td>
                  <td className="py-2 pr-3 text-right align-top">{l.workouts_started}</td>
                  <td className="py-2 pr-3 text-right align-top">{l.clicks_30_days}</td>
                  <td className="py-2 text-right align-top">{l.clicks_all_time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
