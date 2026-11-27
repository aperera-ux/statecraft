// Shared between server and web.

export const METRICS = ['approval', 'gdpGrowth', 'inflation', 'unemployment', 'debtGdp', 'fiscalBalanceGdp', 'stability', 'politicalCapital', 'internationalStanding'] as const;
export type MetricKey = (typeof METRICS)[number];

export const METRIC_INFO: Record<MetricKey, { label: string; unit: string; good: 'up' | 'down'; min: number; max: number; help: string }> = {
  approval: { label: 'Approval', unit: '%', good: 'up', min: 0, max: 100, help: 'Share of the public approving of your government.' },
  gdpGrowth: { label: 'GDP growth', unit: '%', good: 'up', min: -40, max: 40, help: 'Real GDP growth, annualised run-rate.' },
  inflation: { label: 'Inflation', unit: '%', good: 'down', min: -10, max: 1000, help: 'Consumer price inflation, annual rate.' },
  unemployment: { label: 'Unemployment', unit: '%', good: 'down', min: 0, max: 60, help: 'Unemployment rate.' },
  debtGdp: { label: 'Govt debt', unit: '% GDP', good: 'down', min: 0, max: 400, help: 'General government gross debt.' },
  fiscalBalanceGdp: { label: 'Fiscal balance', unit: '% GDP', good: 'up', min: -40, max: 40, help: 'General government net lending (+) / borrowing (−).' },
  stability: { label: 'Stability', unit: '/100', good: 'up', min: 0, max: 100, help: 'Domestic political stability (absence of unrest, violence, coup risk). Starts from the World Bank WGI score.' },
  politicalCapital: { label: 'Political capital', unit: '/100', good: 'up', min: 0, max: 100, help: 'Your ability to get things through institutions and allies: legislative support, party unity, elite backing.' },
  internationalStanding: { label: 'Intl standing', unit: '/100', good: 'up', min: 0, max: 100, help: 'Diplomatic reputation and credibility with other governments.' },
};

export type Metrics = Record<MetricKey, number>;

export interface Datum { value: number; year: string; source: string }
export interface CountryInfo {
  iso3: string; name: string; region: string; incomeLevel: string; capital: string; lat: number | null; lon: number | null;
  data: Record<string, Datum>;
  projections: Record<string, Record<string, number>>;
}
export interface CountrySummary { iso3: string; name: string; region: string; population?: number; gdpUsdBn?: number }

export interface Source { title: string; url: string }

export interface Faction {
  name: string;
  kind: 'party' | 'legislature' | 'military' | 'security' | 'judiciary' | 'business' | 'labor' | 'religious' | 'ethnic_regional' | 'public' | 'media' | 'foreign' | 'other';
  influence: number; // 0-100
  support: number; // -100..100 toward the ruler
  notes: string;
}
export interface Relation { iso3: string; name: string; score: number; note: string }

export interface Dossier {
  iso3: string;
  asOf: string;
  officialName: string;
  playerRole: { title: string; currentHolder: string; party: string; inOfficeSince: string; howChosen: string };
  headOfState: string;
  systemType: string;
  constitution: string; // summary of the constitutional order relevant to executive power
  executivePowers: string[];
  checks: string[]; // institutions/processes that can block or remove the ruler
  legislature: { name: string; chambers: { name: string; seats: number; governmentSeats: number; notes: string }[]; notes: string };
  nextElection: { kind: string; date: string; notes: string };
  factions: Faction[];
  centralBank: { name: string; independent: boolean; policyRate: string; notes: string };
  military: { notes: string; nuclear: boolean };
  memberships: string[];
  relations: Relation[];
  currentAgenda: string[];
  keyIssues: string[];
  approval: { value: number | null; source: string; date: string };
  economyEstimates?: { indicator: 'gdpGrowth' | 'inflation' | 'unemployment' | 'debtGdp' | 'fiscalBalanceGdp'; value: number; source: string }[];
  sources: Source[];
  model: string;
  costUsd: number;
}

export interface MetricChange { metric: MetricKey; delta: number; low: number; high: number; reason: string; confidence: 'low' | 'medium' | 'high' }
export interface Reaction { actor: string; stance: 'supportive' | 'neutral' | 'concerned' | 'opposed' | 'hostile'; response: string }
export interface Process { id: string; title: string; description: string; startedOn: string; dueOn: string; owner: string }
export interface WorldEvent { title: string; description: string; countries: string[] }

export interface TurnResult {
  interpretation: string;
  legalPath: { authority: string; needsApprovalFrom: string[]; feasibility: 'within_powers' | 'needs_approval' | 'blocked' | 'unconstitutional'; explanation: string };
  daysElapsed: number;
  headline: string;
  narrative: string;
  metricChanges: MetricChange[];
  factionChanges: { faction: string; supportDelta: number; reason: string }[];
  relationChanges: { iso3: string; delta: number; reason: string }[];
  reactions: Reaction[];
  processesStarted: { title: string; description: string; daysToResolve: number; owner: string }[];
  processesResolved: { id: string; outcome: string }[];
  processesDelayed?: { id: string; newDaysToResolve: number; reason: string }[];
  worldEvents: WorldEvent[];
  risks: string[];
  removal: { removed: boolean; how: string; riskNext90Days: number };
  advisorNote: string;
  /** The next decision on the leader's desk, with clickable options. Empty title = none. */
  pressingIssue?: { title: string; situation: string; options: string[] };
}

export interface Turn {
  id: string;
  kind: 'action' | 'question';
  text: string;
  dateBefore: string;
  dateAfter: string;
  model: string;
  researched: boolean;
  research?: { notes: string; sources: Source[] };
  result?: TurnResult;
  drift?: Partial<Metrics>; // baseline change over the elapsed period (IMF WEO path), applied before the action's effects
  answer?: string; // for questions
  metricsAfter: Metrics;
  costUsd: number;
  at: string;
}

export type JobPhase = 'dossier' | 'classifying' | 'researching' | 'adjudicating' | 'answering';
export interface Game {
  id: string;
  iso3: string;
  countryName: string;
  createdAt: string;
  startDate: string;
  date: string;
  status: 'preparing' | 'active' | 'removed' | 'error';
  error?: string;
  job?: { phase: JobPhase; text?: string; startedAt: string } | null;
  dossier?: Dossier;
  metrics: Metrics;
  baseline: Metrics; // starting values, for drift and comparisons
  history: { date: string; metrics: Metrics }[];
  factions: Faction[];
  relations: Record<string, Relation>;
  processes: Process[];
  turns: Turn[];
  costUsd: number;
  settings?: GameSettings;
  /** Quick mode: headlines frozen at game start, so every turn sees the same fixed context. */
  startHeadlines?: string;
}

/**
 * rule: 'constitutional' = the real office with its real checks; 'total' = absolute ruler (orders are law; only
 * physical, economic, elite, popular and foreign reactions constrain you).
 * context: 'quick' = one fixed briefing, no per-turn web research, one model call per move; 'live' = per-turn research.
 */
export interface GameSettings { rule: 'constitutional' | 'total'; context: 'quick' | 'live' }
export const DEFAULT_SETTINGS: GameSettings = { rule: 'constitutional', context: 'live' };

export interface Status { hasKey: boolean; backend: 'cli' | 'api'; cli: { found: boolean; signedIn: boolean; plan: string | null }; todayPlanUsd: number; todayUsd: number; dailyCapUsd: number; news: { articles: number; newest: string | null; fetchedAt: string | null }; dataAsOf: string }
