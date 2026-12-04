// lib/academy/tutorial-series.ts
// CentenarianOS's "Platform Guide" tutorial series: the courses the admin content library
// (app/api/admin/content-library/route.ts) imports into the Academy, one course per series.
//
// The `courses` table is SHARED with Work.WitUS (contractor-os) while the two apps use one Supabase
// project, and Work.WitUS imported its own series with the same category, 'Platform Guide'. A
// Platform Guide course is CentOS's only when its title is one of the titles below, so this list is
// also the scope rule for lesson embeddings (lib/academy/lesson-embeddings.ts).
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

/** The category both apps give their imported tutorial courses. */
export const PLATFORM_GUIDE_CATEGORY = 'Platform Guide';

export const TUTORIAL_SERIES = [
  {
    slug: 'blog',
    title: 'Blog & Publishing Guide',
    description: 'Create, publish, and promote blog posts with video embedding, analytics, and social engagement.',
    category: 'Platform Guide',
    tags: ['tutorial', 'blog', 'publishing', 'video', 'analytics'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02'] },
      { title: 'Writing & Editing', order: 2, lessons: ['03', '04'] },
      { title: 'Publishing', order: 3, lessons: ['05', '06'] },
      { title: 'Engagement', order: 4, lessons: ['07', '08', '09'] },
    ],
  },
  {
    slug: 'exercises',
    title: 'Exercise Library Guide',
    description: 'Build and manage your exercise library with video demos, categories, social sharing, and workout integration.',
    category: 'Platform Guide',
    tags: ['tutorial', 'exercises', 'workouts', 'fitness', 'video'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02'] },
      { title: 'Content & Media', order: 2, lessons: ['03', '04'] },
      { title: 'Using Exercises', order: 3, lessons: ['05', '06'] },
      { title: 'Social & Data', order: 4, lessons: ['07', '08'] },
    ],
  },
  {
    slug: 'workouts',
    title: 'Workouts Guide',
    description: 'Create workout templates, log sessions with enhanced fields, use Nomad Longevity OS, and share with the community.',
    category: 'Platform Guide',
    tags: ['tutorial', 'workouts', 'fitness', 'nomad', 'templates'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Advanced Training', order: 2, lessons: ['04', '05', '06'] },
      { title: 'Social & Data', order: 3, lessons: ['07', '08'] },
    ],
  },
  {
    slug: 'recipes',
    title: 'Recipes Guide',
    description: 'Create recipes with USDA nutrition data, NCV scoring, video demos, and Fuel integration.',
    category: 'Platform Guide',
    tags: ['tutorial', 'recipes', 'nutrition', 'ncv', 'cooking'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02'] },
      { title: 'Building Recipes', order: 2, lessons: ['03', '04'] },
      { title: 'Import & Media', order: 3, lessons: ['05', '06'] },
      { title: 'Social & Integration', order: 4, lessons: ['07', '08'] },
    ],
  },
  {
    slug: 'getting-started',
    title: 'Getting Started with CentenarianOS',
    description: 'Your first stop — explore the platform, pricing, demo account, and interactive walkthroughs.',
    category: 'Platform Guide',
    tags: ['tutorial', 'getting-started', 'onboarding', 'demo'],
    type: 'academy' as const,
    modules: [
      { title: 'Welcome', order: 1, lessons: ['01', '02'] },
      { title: 'Platform Tour', order: 2, lessons: ['03', '04', '05', '06'] },
    ],
  },
  {
    slug: 'planner',
    title: 'Mastering the Planner',
    description: 'Build roadmaps, set goals, schedule tasks, automate recurring work, and use AI-powered weekly reviews.',
    category: 'Platform Guide',
    tags: ['tutorial', 'planner', 'tasks', 'goals', 'roadmap'],
    type: 'academy' as const,
    modules: [
      { title: 'Foundation', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Goals & Tasks', order: 2, lessons: ['04', '05', '06', '07'] },
      { title: 'Automation & Finance', order: 3, lessons: ['08', '09', '10'] },
      { title: 'Reflection & Insights', order: 4, lessons: ['11', '12', '13', '14'] },
    ],
  },
  {
    slug: 'finance',
    title: 'Finance Dashboard Guide',
    description: 'Track transactions, manage accounts, set budgets, and import/export financial data.',
    category: 'Platform Guide',
    tags: ['tutorial', 'finance', 'budgets', 'transactions', 'banking'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Dashboard & Data', order: 2, lessons: ['04', '05', '06'] },
    ],
  },
  {
    slug: 'travel',
    title: 'Travel & Vehicle Tracker Guide',
    description: 'Log trips, track fuel and maintenance, import Garmin activities, and manage your vehicle fleet.',
    category: 'Platform Guide',
    tags: ['tutorial', 'travel', 'vehicles', 'fuel', 'trips'],
    type: 'academy' as const,
    modules: [
      { title: 'Vehicles & Fuel', order: 1, lessons: ['01', '02', '03', '04', '05'] },
      { title: 'Trips & Maintenance', order: 2, lessons: ['06', '07', '08', '09', '10'] },
    ],
  },
  {
    slug: 'engine',
    title: 'Focus Engine Guide',
    description: 'Run focus sessions, use Pomodoro mode, track body checks, and analyze your productivity patterns.',
    category: 'Platform Guide',
    tags: ['tutorial', 'engine', 'focus', 'pomodoro', 'productivity'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Advanced Features', order: 2, lessons: ['04', '05', '06', '07'] },
      { title: 'Analytics', order: 3, lessons: ['08', '09'] },
    ],
  },
  {
    slug: 'metrics',
    title: 'Health Metrics Guide',
    description: 'Track core metrics, unlock enrichment tiers, connect wearables, and import health data.',
    category: 'Platform Guide',
    tags: ['tutorial', 'health', 'metrics', 'wearables', 'oura', 'whoop', 'garmin'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Advanced Tracking', order: 2, lessons: ['04', '05', '06', '07'] },
    ],
  },
  {
    slug: 'equipment',
    title: 'Equipment Tracker Guide',
    description: 'Track gear, electronics, and fitness equipment with valuations, categories, and cross-module links.',
    category: 'Platform Guide',
    tags: ['tutorial', 'equipment', 'assets', 'valuations'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03', '04'] },
      { title: 'Advanced', order: 2, lessons: ['05', '06', '07'] },
    ],
  },
  {
    slug: 'correlations',
    title: 'Correlations & Analytics Guide',
    description: 'Discover patterns between health, finance, and lifestyle metrics using Pearson correlation analysis.',
    category: 'Platform Guide',
    tags: ['tutorial', 'correlations', 'analytics', 'insights'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Analysis', order: 2, lessons: ['04', '05', '06'] },
    ],
  },
  {
    slug: 'academy',
    title: 'Navigating the Centenarian Academy',
    description: 'Browse courses, enroll, navigate lessons, complete assignments, and use CYOA adventure mode.',
    category: 'Platform Guide',
    tags: ['tutorial', 'academy', 'courses', 'learning', 'cyoa'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03', '04'] },
      { title: 'Engagement', order: 2, lessons: ['05', '06', '07', '08'] },
      { title: 'Rich Media', order: 3, lessons: ['09', '10', '11', '12', '13'] },
    ],
  },
  {
    slug: 'teaching',
    title: 'Teaching Dashboard Guide',
    description: 'Create courses, build curricula, manage assignments, set up payouts, and schedule live sessions.',
    category: 'Platform Guide',
    tags: ['tutorial', 'teaching', 'courses', 'teacher', 'payouts'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03', '04'] },
      { title: 'Content & Students', order: 2, lessons: ['05', '06', '07'] },
      { title: 'Business', order: 3, lessons: ['08', '09'] },
    ],
  },
  {
    slug: 'settings',
    title: 'Settings & Billing Guide',
    description: 'Manage your subscription, connect wearables, upgrade plans, and re-take module tours.',
    category: 'Platform Guide',
    tags: ['tutorial', 'settings', 'billing', 'wearables', 'tours'],
    type: 'academy' as const,
    modules: [
      { title: 'Settings', order: 1, lessons: ['01', '02', '03', '04'] },
    ],
  },
  {
    slug: 'data-hub',
    title: 'Data Hub Guide',
    description: 'Import and export data across all modules using CSV, Google Sheets, and templates.',
    category: 'Platform Guide',
    tags: ['tutorial', 'data', 'import', 'export', 'csv'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
    ],
  },
  {
    slug: 'categories',
    title: 'Life Categories Guide',
    description: 'Tag activities across all modules with life-area labels and view analytics dashboards.',
    category: 'Platform Guide',
    tags: ['tutorial', 'categories', 'tags', 'analytics'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Advanced', order: 2, lessons: ['04', '05'] },
    ],
  },
  {
    slug: 'coach',
    title: 'Coach & Gems Guide',
    description: 'Create AI coaching personas, run sessions with your real data, and generate flashcards.',
    category: 'Platform Guide',
    tags: ['tutorial', 'coach', 'gems', 'ai', 'coaching'],
    type: 'academy' as const,
    modules: [
      { title: 'Getting Started', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Using Coaching', order: 2, lessons: ['04', '05', '06', '07'] },
    ],
  },
  {
    slug: 'marketing',
    title: 'Link Tracking & Marketing Analytics',
    description: 'Understand tracked short links, share bars, OG metadata sync, and the admin traffic dashboard.',
    category: 'Platform Guide',
    tags: ['tutorial', 'marketing', 'analytics', 'short-links', 'seo'],
    type: 'academy' as const,
    modules: [
      { title: 'Fundamentals', order: 1, lessons: ['01', '02', '03'] },
      { title: 'Admin Tools', order: 2, lessons: ['04', '05'] },
    ],
  },
];

/** Titles of CentOS's own Platform Guide courses. */
export const CENTOS_PLATFORM_GUIDE_TITLES: ReadonlySet<string> = new Set(TUTORIAL_SERIES.map((s) => s.title));
