// components/workouts/SourceLink.tsx
// Where a workout or program comes from, with its link (plan 76, migration
// 239): "From Speedway S1E7, The Driver's Body · Learn more". The link goes
// through /api/workouts/out, which counts the click and opens the source in a
// new tab. A source with no link shows its label only.

import { ExternalLink } from 'lucide-react';
import { trackedSourceHref, type SourcePlacement } from '@/lib/workouts/source-link';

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
  const link = url && (templateId || programId) ? (
    <a
      href={trackedSourceHref({ templateId, programId }, placement)}
      target="_blank"
      rel="noopener noreferrer"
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
