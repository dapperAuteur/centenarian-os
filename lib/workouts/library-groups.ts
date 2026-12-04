// lib/workouts/library-groups.ts
// The groups the app works out for a workout template, so the library can be
// filtered and grouped without tagging every workout by hand (plan 76, part 1,
// option B). Read from what the template already stores: its blocks, its
// exercises (names, bodyweight and timed flags, phases, and, for exercises
// linked to the library, their category, muscles and equipment), its category,
// where it comes from and its length. The user's own tags and collection are
// added on top.
//
// Equipment and body area are read from exercise names too, so an exercise
// kept as typed at import ("KB swing") still counts.
//
// Pure. Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import { cleanBlocks, type WorkoutBlock } from './blocks.ts';

export const GROUP_KINDS = ['format', 'type', 'body', 'equipment', 'source', 'length', 'collection', 'tag'] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];

export const GROUP_KIND_LABELS: Record<GroupKind, string> = {
  format: 'Format',
  type: 'Type',
  body: 'Body area',
  equipment: 'Equipment',
  source: 'Source',
  length: 'Length',
  collection: 'Collection',
  tag: 'Your tags',
};

/** The order groups are listed in, within their kind. Others follow alphabetically. */
const ORDER: Record<string, number> = Object.fromEntries(
  [
    'Straight sets', 'Superset', 'Circuit', 'Intervals', 'Tabata', 'EMOM', 'AMRAP', 'HIIT',
    'Strength', 'Calisthenics', 'Cardio', 'Mobility', 'Warm-up', 'Recovery', 'Corrective',
    'Upper body', 'Legs', 'Core', 'Full body',
    'Body weight', 'Elastic band', 'Kettlebell', 'Dumbbell', 'Barbell', 'Cable', 'Machine', 'Foam roller', 'Suspension trainer', 'Medicine ball',
    'CES', 'CPT', 'ECS', 'Speedway',
    'Under 15 min', '15 to 30 min', '30 to 60 min', 'Over 60 min',
  ].map((name, i) => [name, i]),
);

export interface GroupExercise {
  name: string;
  is_bodyweight?: boolean | null;
  is_timed?: boolean | null;
  phase?: string | null;
  sets?: number | null;
  duration_sec?: number | null;
  rest_sec?: number | null;
  rest_sec_min?: number | null;
  block_key?: string | null;
  /** From the linked library exercise, when there is one. */
  category_name?: string | null;
  primary_muscles?: readonly string[] | null;
  equipment_needed?: string | null;
  /** The user's piece of equipment named on the row, when there is one. */
  equipment_name?: string | null;
}

export interface GroupTemplate {
  name: string;
  description?: string | null;
  category_name?: string | null;
  purpose?: readonly string[] | null;
  source_label?: string | null;
  collection?: string | null;
  tags?: readonly string[] | null;
  estimated_duration_min?: number | null;
  blocks?: unknown;
  exercises: readonly GroupExercise[];
}

export interface Group {
  kind: GroupKind;
  name: string;
}

const has = (text: string, re: RegExp) => re.test(text);

const EQUIPMENT: [string, RegExp][] = [
  ['Kettlebell', /\b(kettle ?bells?|kb)\b/i],
  ['Elastic band', /\b(band(ed|s)?|resistance band|mini ?band|theraband|tube)\b/i],
  ['Dumbbell', /\b(dumb ?bells?|db)\b/i],
  ['Barbell', /\b(bar ?bells?|bb|trap bar|ez ?bar)\b/i],
  ['Cable', /\bcables?\b/i],
  ['Machine', /\b(machine|smith|leg press|pec deck|lat pull ?down|hack squat|seated row machine)\b/i],
  ['Foam roller', /\b(foam roll(er|ing)?|smr|self-myofascial|myofascial)\b/i],
  ['Suspension trainer', /\b(trx|suspension)\b/i],
  ['Medicine ball', /\b(medicine ball|med ball|slam ball|wall ball)\b/i],
];

const LOWER = /\b(squat|lunge|deadlift|rdl|leg|calf|calves|glute|hip thrust|bridge|step[- ]?up|hamstring|quad|nordic|split squat|wall sit|box jump|jump|hip|adductor|abductor|thigh|ankle)/i;
const UPPER = /\b(press|push[- ]?up|pull[- ]?up|chin[- ]?up|row|curl|fly|flye|dip|raise|pull[- ]?down|pulldown|shrug|tricep|bicep|chest|shoulder|lat\b|lats\b|pec|deltoid|face pull|pull[- ]?apart|arm|back extension|thoracic|neck|wrist|grip)/i;
const CORE = /\b(plank|crunch|sit[- ]?up|dead bug|bird dog|ab\b|abs\b|abdominal|core|oblique|hollow|russian twist|pallof|leg raise|mountain climber|bicycle)/i;
const CARDIO = /\b(run|jog|sprint|row(ing)? machine|bike|cycl|swim|jump(ing)? jacks|burpee|jump rope|skip|stair|elliptical|walk|treadmill|high knees)/i;
const MOBILITY = /\b(stretch|mobility|yoga|pose|cat[- ]cow|child'?s pose|rotation|circles|open(er)?|range of motion|flexibility|lengthen)/i;

const muscleText = (ex: GroupExercise) => [ex.name, ex.category_name ?? '', ...(ex.primary_muscles ?? [])].join(' ');

function bodyAreas(exercises: readonly GroupExercise[]): Set<string> {
  const areas = new Set<string>();
  let upper = 0;
  let lower = 0;
  for (const ex of exercises) {
    const text = muscleText(ex);
    const category = (ex.category_name ?? '').toLowerCase();
    const isLower = category === 'legs' || has(text, LOWER);
    const isUpper = category === 'push' || category === 'pull' || has(text, UPPER);
    const isCore = category === 'core' || has(text, CORE);
    if (isLower) lower += 1;
    if (isUpper) upper += 1;
    if (isCore) areas.add('Core');
  }
  if (lower > 0) areas.add('Legs');
  if (upper > 0) areas.add('Upper body');
  // Full body: both halves worked, each by at least a quarter of the exercises.
  const n = exercises.length || 1;
  if (upper > 0 && lower > 0 && upper / n >= 0.25 && lower / n >= 0.25) areas.add('Full body');
  return areas;
}

function formats(blocks: readonly WorkoutBlock[], exercises: readonly GroupExercise[]): Set<string> {
  const out = new Set<string>();
  for (const b of blocks) {
    if (b.kind === 'intervals' && b.work_sec === 20 && b.rest_sec === 10 && (b.rounds ?? 0) >= 8) out.add('Tabata');
    else if (b.kind === 'straight') out.add('Straight sets');
    else out.add({ superset: 'Superset', circuit: 'Circuit', intervals: 'Intervals', emom: 'EMOM', amrap: 'AMRAP' }[b.kind]);
    if (b.kind === 'intervals' || b.kind === 'emom' || b.kind === 'amrap') out.add('HIIT');
  }
  // Exercises in no block are done as straight sets.
  if (exercises.some((e) => !e.block_key || !blocks.some((b) => b.key === e.block_key))) out.add('Straight sets');
  return out;
}

function lengthGroup(t: GroupTemplate): string | null {
  let minutes = t.estimated_duration_min ?? null;
  if (minutes == null && t.exercises.length > 0) {
    // A rough estimate: each set about 45 seconds of work, or its time, plus its rest.
    let seconds = 0;
    for (const ex of t.exercises) {
      const sets = Math.max(1, ex.sets ?? 1);
      const work = ex.is_timed && ex.duration_sec ? ex.duration_sec : 45;
      const rest = ex.rest_sec_min ?? ex.rest_sec ?? 60;
      seconds += sets * (work + rest);
    }
    minutes = Math.round(seconds / 60);
  }
  if (minutes == null) return null;
  if (minutes < 15) return 'Under 15 min';
  if (minutes <= 30) return '15 to 30 min';
  if (minutes <= 60) return '30 to 60 min';
  return 'Over 60 min';
}

/** Every group a template belongs to, without repeats, in list order. */
export function templateGroups(t: GroupTemplate): Group[] {
  const groups: Group[] = [];
  const add = (kind: GroupKind, name: string | null | undefined) => {
    const clean = name?.trim();
    if (clean && !groups.some((g) => g.kind === kind && g.name.toLowerCase() === clean.toLowerCase())) groups.push({ kind, name: clean });
  };
  const exercises = t.exercises.filter((e) => e.name.trim());
  const blocks = cleanBlocks(t.blocks);
  const about = [t.name, t.description ?? '', t.source_label ?? '', t.collection ?? '', t.category_name ?? '', ...(t.purpose ?? [])].join(' ');

  for (const f of formats(blocks, exercises)) add('format', f);
  if (/\bhiit\b/i.test(about)) add('format', 'HIIT');
  if (/\btabata\b/i.test(about)) add('format', 'Tabata');

  for (const area of bodyAreas(exercises)) add('body', area);

  // Equipment: by name, by the linked exercise's needs, by the row's equipment.
  const bodyweightOnly = exercises.length > 0 && exercises.every((e) => e.is_bodyweight || e.equipment_needed === 'none');
  for (const ex of exercises) {
    const text = `${ex.name} ${ex.equipment_name ?? ''}`;
    for (const [label, re] of EQUIPMENT) if (re.test(text)) add('equipment', label);
    if (ex.equipment_needed === 'gym' && !EQUIPMENT.some(([, re]) => re.test(text))) add('equipment', 'Machine');
  }
  if (bodyweightOnly || (exercises.length > 0 && !groups.some((g) => g.kind === 'equipment') && exercises.every((e) => e.is_bodyweight || e.is_timed))) {
    add('equipment', 'Body weight');
  }

  // Type.
  const phases = exercises.map((e) => (e.phase ?? '').toLowerCase());
  const cardioCount = exercises.filter((e) => (e.category_name ?? '').toLowerCase() === 'cardio' || CARDIO.test(e.name)).length;
  const mobilityCount = exercises.filter((e) => MOBILITY.test(e.name) || /stretch|mobility|flexibility|yoga/i.test(e.category_name ?? '')).length;
  if (/\b(cardio|running|cycling|swimming|conditioning)\b/i.test(about) || cardioCount >= Math.max(1, exercises.length / 2)) add('type', 'Cardio');
  if (/\b(mobility|flexibility|yoga)\b/i.test(about) || mobilityCount >= Math.max(1, exercises.length / 2)) add('type', 'Mobility');
  if (/\bwarm[- ]?up\b|\bam priming\b/i.test(about) || (phases.length > 0 && phases.every((p) => p === 'warmup'))) add('type', 'Warm-up');
  if (/\b(recovery|cool[- ]?down|pm recovery)\b/i.test(about) || (phases.length > 0 && phases.every((p) => p === 'cooldown'))) add('type', 'Recovery');
  if (/\b(corrective|ces|inhibit|ilai)\b/i.test(about)) add('type', 'Corrective');
  const strengthMoves = exercises.filter((e) => !e.is_timed && (/^(push|pull|legs)$/i.test(e.category_name ?? '') || UPPER.test(e.name) || LOWER.test(e.name))).length;
  if (/\bstrength\b/i.test(about) || strengthMoves >= Math.max(1, exercises.length / 2)) {
    if (bodyweightOnly && strengthMoves > 0) add('type', 'Calisthenics');
    else add('type', 'Strength');
  }

  // Source: the programs and courses it comes from.
  if (/\bCES\b|corrective exercise/i.test(about)) add('source', 'CES');
  if (/\bCPT\b|certified personal trainer/i.test(about)) add('source', 'CPT');
  if (/\bECS\b/.test(about)) add('source', 'ECS');
  if (/\bspeedway\b/i.test(about)) add('source', 'Speedway');

  add('length', lengthGroup(t));
  add('collection', t.collection);
  for (const tag of t.tags ?? []) add('tag', tag);
  return groups;
}

/** Sort groups of one kind: the known names in their order, then the rest by name. */
export function compareGroupNames(a: string, b: string): number {
  const ia = ORDER[a] ?? Number.MAX_SAFE_INTEGER;
  const ib = ORDER[b] ?? Number.MAX_SAFE_INTEGER;
  return ia !== ib ? ia - ib : a.localeCompare(b);
}

export const groupKey = (g: Group) => `${g.kind}:${g.name.toLowerCase()}`;

/** Tags typed as "Morning, knee friendly" become ["Morning", "knee friendly"]: trimmed, no repeats, at most 20 of 40 characters. */
export function cleanTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const out: string[] = [];
  for (const item of list) {
    const tag = String(item ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

/** A collection name, trimmed to 100 characters, or null. */
export function cleanCollection(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ').slice(0, 100);
  return name || null;
}
