// components/workouts/SourceLink.tsx
// Where a workout or program comes from, with its link (plan 76, migration
// 239): "From Speedway S1E7, The Driver's Body · Learn more". The link points
// straight at the source, so it opens for anyone, signed in or not (a private
// window, a copied link). A tap or middle-click in the app also sends a beacon
// to /api/workouts/out, which counts it for the admin dashboard; the count
// never holds the link up. A source with no link shows its label only.

'use client';

import { ExternalLink } from 'lucide-react';
import { safeSourceUrl, trackedSourceHref, type SourcePlacement } from '@/lib/workouts/source-link';

/** Count a click without delaying the page that opens. */
function countClick(href: string) {
  try {
    if (navigator.sendBeacon?.(href)) return;
  } catch { /* fall through */ }
  fetch(href, { method: 'POST', keepalive: true }).catch(() => {});
}

interface Props {
  label: string | null | undefined;
  url: string | null | undefined;
  templateId?: string | null;
  programId?: string | null;
  placement: SourcePlacement;
  /** The finish screen's invitation: "Liked this? ..." */
  invite?: boolean;
  className?: string;
}

export default function SourceLink({ label, url, templateId, programId, placement, invite = false, className = '' }: Props) {
  if (!label && !url) return null;
  const text = label || 'Where this workout comes from';
  const direct = safeSourceUrl(url);
  const count = () => {
    if (templateId || programId) countClick(trackedSourceHref({ templateId, programId }, placement));
  };
  const link = direct ? (
    <a
      href={direct}
      target="_blank"
      rel="noopener noreferrer"
      onClick={count}
      onAuxClick={(e) => { if (e.button === 1) count(); }}
      className="inline-flex min-h-11 items-center gap-1 font-medium text-sky-700 hover:underline"
      aria-label={`${invite ? 'Learn more' : 'Learn more'} about ${text} (opens in a new tab)`}
    >
      Learn more <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
    </a>
  ) : null;

  if (invite) {
    return (
      <div className={`rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-4 py-3 text-sm text-gray-800 ${className}`}>
        <p>
          <span className="font-semibold text-gray-900">Liked this workout? </span>
          {text}
          {url ? ' explains why it is built this way.' : '.'}
        </p>
        {link}
      </div>
    );
  }
  return (
    <p className={`flex flex-wrap items-center gap-x-2 text-xs text-gray-700 ${className}`}>
      <span>{text}</span>
      {link}
    </p>
  );
}
