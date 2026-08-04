import {
  createContext,
  Dispatch,
  ReactNode,
  SetStateAction,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

export const PITBEACON_HISTORY_KEY = 'nexus-pitbeacon-match-history-v1';
const WORKFLOW_KEY = 'nexus-pitbeacon-match-workflow-v1';
const CONFIG_KEY = 'nexus-pitbeacon-config-v1';
const NEXUS_POLL_INTERVAL_MS = 15_000;
const TEAM_NUMBER = '6560';
const NEXUS_BACKEND_URL = (
  process.env.REACT_APP_TELEMETRY_URL ||
  'https://pit-backend-6560.loca.lt'
).replace(/\/$/, '');
const NEXUS_WEBSOCKET_URL = `${NEXUS_BACKEND_URL.replace(/^http/, 'ws')}/ws/nexus`;
const LOCAL_TUNNEL_HEADERS = { 'Bypass-Tunnel-Reminder': 'true' };

interface NexusMatchTimes {
  estimatedQueueTime?: number;
  estimatedOnDeckTime?: number;
  estimatedOnFieldTime?: number;
  estimatedStartTime?: number;
  actualQueueTime?: number;
  actualStartTime?: number;
}

interface MatchAlliance {
  team_keys?: string[];
  score?: number;
}

interface NexusMatch {
  label: string;
  status?: string;
  redTeams: string[];
  blueTeams: string[];
  times?: NexusMatchTimes;
  alliances?: {
    red?: MatchAlliance;
    blue?: MatchAlliance;
  };
  winning_alliance?: string;
  winningAlliance?: string;
  score_breakdown?: {
    red?: Record<string, unknown>;
    blue?: Record<string, unknown>;
  };
  scoreBreakdown?: {
    red?: Record<string, unknown>;
    blue?: Record<string, unknown>;
  };
  redScore?: number;
  blueScore?: number;
}

interface NexusEvent {
  eventKey: string;
  dataAsOfTime: number;
  nowQueuing?: string | null;
  matches: NexusMatch[];
}

interface NexusConfig {
  eventKey: string;
  teamNumber: string;
}

interface ChecklistTask {
  id: string;
  label: string;
  description: string;
  completed: boolean;
}

interface PendingChecklist {
  matchId: string;
  matchLabel: string;
  batteryIndex: number;
  assignedBattery: string;
  reviewer: string;
  reviewerConfirmed?: boolean;
  tasks: ChecklistTask[];
  createdAt: string;
}

export interface MatchHistoryEntry {
  id: string;
  matchId: string;
  matchLabel: string;
  timestamp: string;
  reviewer: string;
  status: 'Completed' | 'Unsubmitted / Skipped';
  battery: string;
  completedTasks: number;
  totalTasks: number;
}

interface WorkflowState {
  batteryOrder: string[];
  batteryCursor: number;
  current: PendingChecklist | null;
  history: MatchHistoryEntry[];
}

const DEFAULT_CONFIG: NexusConfig = {
  eventKey: process.env.REACT_APP_NEXUS_EVENT_KEY || '',
  teamNumber: process.env.REACT_APP_NEXUS_TEAM_NUMBER || TEAM_NUMBER,
};

const DEFAULT_WORKFLOW: WorkflowState = {
  batteryOrder: ['Bat-1', 'Bat-2', 'Bat-3'],
  batteryCursor: 1,
  current: null,
  history: [],
};

const previewStart = Date.now() + 17 * 60_000;
const PREVIEW_MATCHES: NexusMatch[] = [
  {
    label: 'QM 8',
    status: 'Scheduled',
    blueTeams: ['6560', '287', '4795'],
    redTeams: ['1678', '254', '971'],
    times: { estimatedStartTime: previewStart },
  },
  {
    label: 'QM 16',
    status: 'Scheduled',
    blueTeams: ['604', '115', '5940'],
    redTeams: ['6560', '1323', '5026'],
    times: { estimatedStartTime: previewStart + 62 * 60_000 },
  },
  {
    label: 'QM 25',
    status: 'Scheduled',
    blueTeams: ['6560', '581', '846'],
    redTeams: ['114', '649', '7667'],
    times: { estimatedStartTime: previewStart + 127 * 60_000 },
  },
];

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function readResponseBody(response: Response): Promise<unknown> {
  const responseText = await response.text();
  if (!responseText) return null;
  try {
    return JSON.parse(responseText);
  } catch {
    return responseText;
  }
}

function httpErrorMessage(response: Response, body: unknown): string {
  let detail = '';
  if (body && typeof body === 'object' && 'error' in body) {
    detail = String((body as { error: unknown }).error);
  } else if (typeof body === 'string') {
    detail = body;
  }
  detail = detail.trim() || response.statusText || 'Request failed';
  return `Error ${response.status}: ${detail}`;
}

function networkErrorMessage(error: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Network Error: No Internet';
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `Network Error: ${detail || 'Unable to reach the Python backend'}`;
}

function readStoredValue<T>(key: string, initialValue: T): T {
  try {
    const saved = window.localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : initialValue;
  } catch {
    return initialValue;
  }
}

function useStoredState<T>(key: string, initialValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => readStoredValue(key, initialValue));
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Local storage is an enhancement; the current pit session still works.
    }
  }, [key, value]);
  return [value, setValue];
}

function matchId(eventKey: string, match: NexusMatch) {
  return `${eventKey}:${match.label}`;
}

function includesTeam(match: NexusMatch, team: string) {
  return [...match.redTeams, ...match.blueTeams].includes(team);
}

function isCompletedMatch(match: NexusMatch) {
  const status = (match.status || '').toLowerCase();
  return status.includes('complete') || status.includes('played');
}

type AllianceColor = 'red' | 'blue';
type MatchResult = 'WIN' | 'LOSS' | 'TIE' | 'N/A';

function teamAlliance(match: NexusMatch, teamNumber: string): AllianceColor | null {
  if (match.redTeams.includes(teamNumber)) return 'red';
  if (match.blueTeams.includes(teamNumber)) return 'blue';
  return null;
}

function allianceScore(match: NexusMatch, alliance: AllianceColor): number | null {
  const score = match.alliances?.[alliance]?.score ?? (alliance === 'red' ? match.redScore : match.blueScore);
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 ? score : null;
}

function matchResult(match: NexusMatch, teamNumber: string): MatchResult {
  const alliance = teamAlliance(match, teamNumber);
  if (!alliance) return 'N/A';
  const opponent = alliance === 'red' ? 'blue' : 'red';
  const winner = (match.winning_alliance || match.winningAlliance || '').toLowerCase();
  if (winner === alliance) return 'WIN';
  if (winner === opponent) return 'LOSS';

  const allianceFinal = allianceScore(match, alliance);
  const opponentFinal = allianceScore(match, opponent);
  if (allianceFinal === null || opponentFinal === null) return 'N/A';
  if (allianceFinal === opponentFinal) return 'TIE';
  return allianceFinal > opponentFinal ? 'WIN' : 'LOSS';
}

function allianceRankingPoints(match: NexusMatch, alliance: AllianceColor | null): number | null {
  if (!alliance) return null;
  const breakdown = match.score_breakdown?.[alliance] || match.scoreBreakdown?.[alliance];
  if (!breakdown) return null;
  for (const key of ['rp', 'rankingPoints', 'ranking_points', 'totalRP']) {
    const value = breakdown[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

function bestMatchTime(match: NexusMatch) {
  return (
    match.times?.estimatedQueueTime ||
    match.times?.estimatedOnDeckTime ||
    match.times?.estimatedStartTime
  );
}

function createChecklist(
  eventKey: string,
  match: NexusMatch,
  batteryOrder: string[],
  batteryIndex: number,
): PendingChecklist {
  const battery = batteryOrder[batteryIndex % batteryOrder.length];
  return {
    matchId: matchId(eventKey, match),
    matchLabel: match.label,
    batteryIndex,
    assignedBattery: battery,
    reviewer: '',
    reviewerConfirmed: false,
    createdAt: new Date().toISOString(),
    tasks: [
      { id: createId(), label: 'ZipTie Battery', description: 'Secure battery with zipties', completed: false },
      { id: createId(), label: `Load Match Battery: ${battery}`, description: 'Install assigned match battery', completed: false },
      { id: createId(), label: 'Inspect Bumpers', description: 'Check pins, fabric, and alliance color', completed: false },
      { id: createId(), label: 'Verify Robot Comms', description: 'Confirm radio and driver station link', completed: false },
      { id: createId(), label: 'Final Systems Check', description: 'Run mechanisms and clear the robot', completed: false },
    ],
  };
}

function useNexusEvent(config: NexusConfig) {
  const [event, setEvent] = useState<NexusEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const eventKey = config.eventKey.trim();
    if (!eventKey) {
      setEvent(null);
      setError(null);
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let socket: WebSocket | null = null;

    const fetchEvent = async () => {
      setLoading(true);
      try {
        const response = await fetch(`${NEXUS_BACKEND_URL}/api/nexus/event/${encodeURIComponent(eventKey)}`, {
          cache: 'no-store',
          headers: LOCAL_TUNNEL_HEADERS,
        });
        const body = await readResponseBody(response);
        if (!response.ok) {
          throw new Error(httpErrorMessage(response, body));
        }
        if (active) {
          setEvent(body as NexusEvent);
          setError(null);
        }
      } catch (fetchError) {
        const message =
          fetchError instanceof Error && fetchError.message.startsWith('Error ')
            ? fetchError.message
            : networkErrorMessage(fetchError);
        console.error('Nexus event sync failed:', message, fetchError);
        if (active) setError(message);
      } finally {
        if (active) {
          setLoading(false);
          timer = setTimeout(fetchEvent, NEXUS_POLL_INTERVAL_MS);
        }
      }
    };

    if (typeof WebSocket !== 'undefined') {
      socket = new WebSocket(NEXUS_WEBSOCKET_URL);
      socket.onmessage = (message) => {
        try {
          const snapshot = JSON.parse(message.data) as {
            eventKey?: string;
            event?: NexusEvent | null;
            error?: string | null;
          };
          if (
            active &&
            snapshot.event &&
            snapshot.eventKey?.toLowerCase() === eventKey.toLowerCase()
          ) {
            setEvent(snapshot.event);
            setError(snapshot.error || null);
            setLoading(false);
          }
        } catch {
          // HTTP polling remains the compatibility fallback.
        }
      };
    }
    fetchEvent();
    return () => {
      active = false;
      clearTimeout(timer);
      socket?.close();
    };
  }, [config.eventKey]);

  const search = async (rawEventKey: string) => {
    const eventKey = rawEventKey.trim().toLowerCase();
    setLoading(true);
    try {
      const response = await fetch(`${NEXUS_BACKEND_URL}/api/nexus/event`, {
        method: 'POST',
        headers: { ...LOCAL_TUNNEL_HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_key: eventKey }),
      });
      const body = await readResponseBody(response);
      if (!response.ok) {
        throw new Error(httpErrorMessage(response, body));
      }
      if (!body || typeof body !== 'object' || !('event' in body)) {
        throw new Error('Invalid response from the Python backend');
      }
      setEvent(body.event as NexusEvent);
      setError(null);
      return body as {
        event: NexusEvent;
        eventChanged: boolean;
        history: MatchHistoryEntry[];
      };
    } catch (searchError) {
      const message =
        searchError instanceof Error && searchError.message.startsWith('Error ')
          ? searchError.message
          : networkErrorMessage(searchError);
      console.error('Nexus event search failed:', message, searchError);
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  return { event, error, loading, search };
}

interface PitContextValue {
  config: NexusConfig;
  setConfig: Dispatch<SetStateAction<NexusConfig>>;
  workflow: WorkflowState;
  matches: NexusMatch[];
  eventKey: string;
  live: boolean;
  loading: boolean;
  error: string | null;
  currentMatch: NexusMatch;
  updateTask: (id: string, completed: boolean) => void;
  updateReviewer: (reviewer: string) => void;
  updateBatteryOrder: (batteries: string[]) => void;
  submit: () => void;
  searchEvent: (eventKey: string) => Promise<boolean>;
  clearHistory: () => Promise<void>;
  historyError: string | null;
}

const PitContext = createContext<PitContextValue | null>(null);

export function usePitContext() {
  const context = useContext(PitContext);
  if (!context) throw new Error('PitBeacon components require PitBeaconProvider');
  return context;
}

export function PitBeaconProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useStoredState<NexusConfig>(CONFIG_KEY, DEFAULT_CONFIG);
  const [workflow, setWorkflow] = useStoredState<WorkflowState>(WORKFLOW_KEY, DEFAULT_WORKFLOW);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const { event, error, loading, search } = useNexusEvent(config);
  const liveMatches = useMemo(
    () => (event?.matches || []).filter((match) => includesTeam(match, config.teamNumber.trim())),
    [config.teamNumber, event],
  );
  const matches = liveMatches.length ? liveMatches : PREVIEW_MATCHES;
  const eventKey = event?.eventKey || 'preview';
  const currentMatch =
    matches.find((match) => !isCompletedMatch(match) && !workflow.history.some((entry) => entry.matchId === matchId(eventKey, match))) ||
    matches[0];

  useEffect(() => {
    if (!currentMatch) return;
    const nextId = matchId(eventKey, currentMatch);
    setWorkflow((current) => {
      if (current.current?.matchId === nextId) return current;
      const batteryOrder = current.batteryOrder.length ? current.batteryOrder : DEFAULT_WORKFLOW.batteryOrder;
      return {
        ...current,
        batteryOrder,
        current: createChecklist(eventKey, currentMatch, batteryOrder, current.batteryCursor),
      };
    });
  }, [currentMatch, eventKey, setWorkflow]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PITBEACON_HISTORY_KEY, JSON.stringify(workflow.history));
    } catch {
      // History remains in memory for the current session.
    }
  }, [workflow.history]);

  useEffect(() => {
    if (!config.eventKey.trim()) return;
    let active = true;
    fetch(`${NEXUS_BACKEND_URL}/api/history`, {
      cache: 'no-store',
      headers: LOCAL_TUNNEL_HEADERS,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.error || `History sync returned ${response.status}`);
        if (
          active &&
          body?.eventKey?.toLowerCase() === config.eventKey.trim().toLowerCase() &&
          Array.isArray(body.history)
        ) {
          setWorkflow((current) => ({ ...current, history: body.history }));
        }
      })
      .catch(() => {
        // Local state remains usable when the backend is temporarily unavailable.
      });
    return () => {
      active = false;
    };
  }, [config.eventKey, setWorkflow]);

  const updateTask = (id: string, completed: boolean) => {
    setWorkflow((current) => ({
      ...current,
      current: current.current
        ? {
            ...current.current,
            tasks: current.current.tasks.map((task) => (task.id === id ? { ...task, completed } : task)),
          }
        : null,
    }));
  };

  const updateReviewer = (reviewer: string) => {
    setWorkflow((current) => ({
      ...current,
      current: current.current ? { ...current.current, reviewer, reviewerConfirmed: true } : null,
    }));
  };

  const updateBatteryOrder = (batteries: string[]) => {
    const nextOrder = batteries
      .map((battery) => battery.trim())
      .filter((battery, index, all) => battery && all.indexOf(battery) === index);
    if (!nextOrder.length) return;
    setWorkflow((current) => {
      const batteryIndex = (current.current?.batteryIndex ?? current.batteryCursor) % nextOrder.length;
      const assignedBattery = nextOrder[batteryIndex];
      return {
        ...current,
        batteryOrder: nextOrder,
        batteryCursor: current.batteryCursor % nextOrder.length,
        current: current.current
          ? {
              ...current.current,
              batteryIndex,
              assignedBattery,
              tasks: current.current.tasks.map((task) =>
                task.label.startsWith('Load Match Battery:')
                  ? { ...task, label: `Load Match Battery: ${assignedBattery}` }
                  : task,
              ),
            }
          : null,
      };
    });
  };

  const submit = () => {
    const pending = workflow.current;
    if (
      !pending ||
      !pending.reviewer.trim() ||
      !pending.reviewerConfirmed ||
      pending.tasks.some((task) => !task.completed)
    ) return;
    const completed: MatchHistoryEntry = {
      id: createId(),
      matchId: pending.matchId,
      matchLabel: pending.matchLabel,
      timestamp: new Date().toISOString(),
      reviewer: pending.reviewer.trim(),
      status: 'Completed',
      battery: pending.assignedBattery,
      completedTasks: pending.tasks.length,
      totalTasks: pending.tasks.length,
    };
    setWorkflow((current) => {
      if (current.current?.matchId !== pending.matchId) return current;
      return {
        ...current,
        batteryCursor: (pending.batteryIndex + 1) % current.batteryOrder.length,
        current: null,
        history: [...current.history.filter((entry) => entry.matchId !== completed.matchId), completed],
      };
    });
    void fetch(`${NEXUS_BACKEND_URL}/api/history`, {
      method: 'POST',
      headers: { ...LOCAL_TUNNEL_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventKey: config.eventKey.trim(), entry: completed }),
    });
  };

  const searchEvent = async (rawEventKey: string) => {
    const previousKey = config.eventKey.trim().toLowerCase();
    const result = await search(rawEventKey);
    if (!result) return false;
    const nextKey = result.event.eventKey.trim().toLowerCase();
    const eventChanged = previousKey !== nextKey || result.eventChanged;
    if (eventChanged) {
      setWorkflow((current) => ({
        ...current,
        batteryCursor: DEFAULT_WORKFLOW.batteryCursor,
        current: null,
        history: [],
      }));
      try {
        window.localStorage.removeItem(PITBEACON_HISTORY_KEY);
      } catch {
        // In-memory workflow was still reset.
      }
    }
    setConfig((current) => ({ ...current, eventKey: nextKey }));
    return true;
  };

  const clearHistory = async () => {
    const previousHistory = workflow.history;
    setWorkflow((current) => ({ ...current, history: [] }));
    setHistoryError(null);
    try {
      window.localStorage.removeItem(PITBEACON_HISTORY_KEY);
    } catch {
      // In-memory workflow was still cleared.
    }
    try {
      const response = await fetch(`${NEXUS_BACKEND_URL}/api/history`, {
        method: 'DELETE',
        headers: LOCAL_TUNNEL_HEADERS,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || `History clear returned ${response.status}`);
    } catch (clearError) {
      setWorkflow((current) =>
        current.history.length ? current : { ...current, history: previousHistory },
      );
      setHistoryError(
        clearError instanceof Error ? clearError.message : 'Unable to clear backend history.',
      );
    }
  };

  return (
    <PitContext.Provider
      value={{
        config,
        setConfig,
        workflow,
        matches,
        eventKey,
        live: !!event,
        loading,
        error,
        currentMatch,
        updateTask,
        updateReviewer,
        updateBatteryOrder,
        submit,
        searchEvent,
        clearHistory,
        historyError,
      }}
    >
      {children}
    </PitContext.Provider>
  );
}

function formatTime(timestamp?: number) {
  if (!timestamp) return 'Time pending';
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function relativeTime(timestamp?: number) {
  if (!timestamp) return 'Awaiting field time';
  const minutes = Math.max(0, Math.round((timestamp - Date.now()) / 60_000));
  return minutes === 0 ? 'Now' : `In ${minutes}m`;
}

function ChecklistState({ state }: { state: 'complete' | 'failed' | 'pending' }) {
  const styles = {
    complete: 'border-emerald-400 bg-emerald-400 text-pit-black',
    failed: 'border-red-400 bg-red-400 text-white',
    pending: 'border-slate-600 text-transparent',
  };
  return (
    <span className={`grid h-8 w-8 place-items-center rounded-full border-2 text-lg ${styles[state]}`}>
      {state === 'complete' ? '✓' : state === 'failed' ? '×' : '•'}
    </span>
  );
}

export function MatchSchedulePanel() {
  const { config, workflow, matches, eventKey, live, loading, error, searchEvent } = usePitContext();
  const [completedOpen, setCompletedOpen] = useState(false);
  const [expandedMatches, setExpandedMatches] = useState<Set<string>>(() => new Set());
  const [eventKeyInput, setEventKeyInput] = useState(config.eventKey);

  useEffect(() => {
    setEventKeyInput(config.eventKey);
  }, [config.eventKey]);
  const completedMatchIds = new Set(
    workflow.history
      .filter((entry) => entry.status === 'Completed')
      .map((entry) => entry.matchId),
  );
  const upcoming = matches
    .filter((match) => !isCompletedMatch(match) && !completedMatchIds.has(matchId(eventKey, match)))
    .slice(0, 4);
  const completed = matches.filter(
    (match) => isCompletedMatch(match) || completedMatchIds.has(matchId(eventKey, match)),
  );

  return (
    <div className="flex h-full flex-col gap-3">
      <form
        className="flex items-center gap-2 rounded-lg border border-pit-line bg-pit-panel/70 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void searchEvent(eventKeyInput);
        }}
      >
        <input
          className="h-8 min-w-0 flex-1 rounded-md border border-pit-line bg-pit-black px-3 font-body text-[10px] text-slate-200 outline-none focus:border-pit-cyan"
          value={eventKeyInput}
          onChange={(event) => setEventKeyInput(event.target.value)}
          placeholder="Nexus event key (e.g. 2026cafr)"
          aria-label="Nexus event key"
        />
        <button
          className="h-8 rounded-md bg-pit-cyan px-3 font-headline text-xs tracking-wide text-pit-black transition hover:bg-pit-aqua disabled:cursor-not-allowed disabled:opacity-40"
          type="submit"
          disabled={loading || !eventKeyInput.trim()}
        >
          {loading ? 'SEARCHING' : 'SEARCH'}
        </button>
        <span className={`font-body text-[9px] uppercase tracking-wider ${live ? 'text-emerald-400' : 'text-slate-500'}`}>
          {loading ? 'Syncing' : live ? 'Nexus live' : 'Preview'}
        </span>
      </form>
      {error && <p className="m-0 font-body text-[9px] text-red-400">{error}</p>}

      <div className="flex flex-col gap-3">
        {upcoming.map((match) => {
          const time = bestMatchTime(match);
          const teamOnBlue = match.blueTeams.includes(TEAM_NUMBER);
          const blue = teamOnBlue ? match.blueTeams : match.redTeams;
          const red = teamOnBlue ? match.redTeams : match.blueTeams;
          const history = workflow.history.find((entry) => entry.matchId === matchId(eventKey, match));
          const isCurrent = workflow.current?.matchId === matchId(eventKey, match);
          const state = history?.status === 'Completed' ? 'complete' : history ? 'failed' : 'pending';

          return (
            <article
              className={`grid grid-cols-[72px_minmax(0,1.15fr)_minmax(82px,.72fr)_54px] gap-2 rounded-xl border p-3 ${
                isCurrent ? 'border-pit-cyan/60 bg-pit-cyan/[.035] shadow-cyan' : 'border-pit-line bg-pit-panel'
              }`}
              key={match.label}
            >
              <div className="flex flex-col justify-center">
                <p className="m-0 font-headline text-2xl tracking-wide text-white">{match.label}</p>
                <p className="m-0 mt-1 font-body text-[9px] text-slate-400">Est: {formatTime(time)}</p>
                <p className="m-0 mt-0.5 font-body text-[9px] text-pit-cyan">({relativeTime(time)})</p>
              </div>

              <div className="rounded-lg border border-pit-blue/40 bg-pit-blue/10 p-2.5">
                <p className="m-0 font-headline text-[1.65rem] leading-none text-pit-cyan">{TEAM_NUMBER}</p>
                <p className="m-0 mt-1 truncate font-body text-[8px] tracking-wide text-blue-200">CHARGING CHAMPIONS</p>
                <div className="mt-2 grid grid-cols-2 gap-1 border-t border-pit-blue/25 pt-2">
                  {blue.filter((team) => team !== TEAM_NUMBER).slice(0, 2).map((team) => (
                    <span className="font-headline text-base text-blue-100" key={team}>{team}</span>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-red-500/30 bg-red-500/[.08] p-2.5">
                <p className="m-0 mb-2 font-body text-[8px] tracking-[.16em] text-red-300">RED ALLIANCE</p>
                {red.slice(0, 3).map((team) => (
                  <p className="m-0 border-t border-red-500/15 py-1 font-headline text-base text-red-100 first:border-0" key={team}>
                    {team}
                  </p>
                ))}
              </div>

              <div className="flex flex-col items-center justify-center gap-2">
                <span className="font-body text-[7px] tracking-[.13em] text-slate-500">CHECKLIST</span>
                <ChecklistState state={state} />
              </div>
            </article>
          );
        })}
      </div>

      <button
        className="mt-auto flex w-full items-center justify-between rounded-lg border border-pit-line bg-pit-panel px-4 py-3 font-headline text-sm tracking-wider text-slate-400"
        type="button"
        onClick={() => setCompletedOpen((open) => !open)}
      >
        <span>COMPLETED MATCHES</span>
        <span>{completedOpen ? '−' : '+'} &nbsp; {completed.length}</span>
      </button>
      {completedOpen && completed.map((match) => {
        const id = matchId(eventKey, match);
        const detailsId = `completed-match-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
        const expanded = expandedMatches.has(id);
        const teamNumber = config.teamNumber.trim() || TEAM_NUMBER;
        const alliance = teamAlliance(match, teamNumber);
        const result = matchResult(match, teamNumber);
        const redScore = allianceScore(match, 'red');
        const blueScore = allianceScore(match, 'blue');
        const rankingPoints = allianceRankingPoints(match, alliance);
        const resultStyles: Record<MatchResult, string> = {
          WIN: 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300',
          LOSS: 'border-red-400/50 bg-red-400/15 text-red-300',
          TIE: 'border-slate-400/50 bg-slate-400/10 text-slate-300',
          'N/A': 'border-slate-600 bg-slate-700/20 text-slate-500',
        };

        return (
          <article className="overflow-hidden rounded-lg border border-pit-line bg-pit-panel" key={id}>
            <button
              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-white/[.025]"
              type="button"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setExpandedMatches((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-headline text-base tracking-wide text-white">{match.label}</span>
                <span className="font-body text-[10px] text-slate-400">Completed</span>
                <span className={`rounded border px-2 py-0.5 font-body text-[9px] font-semibold tracking-wider ${resultStyles[result]}`}>
                  {result}
                </span>
              </span>
              <span className="font-body text-sm text-slate-500" aria-hidden="true">{expanded ? '−' : '+'}</span>
            </button>

            {expanded && (
              <div className="border-t border-pit-line px-3 py-3" id={detailsId}>
                <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
                  <div className="rounded-md border border-red-500/30 bg-red-500/[.07] p-2">
                    <p className="m-0 mb-1.5 font-body text-[8px] uppercase tracking-[.15em] text-red-300">Red Alliance</p>
                    {match.redTeams.map((team) => (
                      <span
                        className={`mr-1 inline-block rounded px-1.5 py-0.5 font-headline text-sm ${
                          team === teamNumber ? 'bg-red-400 text-pit-black ring-1 ring-white/70' : 'text-red-100'
                        }`}
                        key={team}
                      >
                        {team}
                      </span>
                    ))}
                  </div>

                  <div className="flex min-w-[72px] flex-col items-center justify-center rounded-md border border-pit-line bg-pit-black/40 px-2">
                    <span className="font-body text-[8px] uppercase tracking-wider text-slate-500">Final</span>
                    <span className="font-headline text-xl text-white">
                      {redScore ?? '—'} <span className="text-slate-600">–</span> {blueScore ?? '—'}
                    </span>
                  </div>

                  <div className="rounded-md border border-pit-blue/40 bg-pit-blue/10 p-2 text-right">
                    <p className="m-0 mb-1.5 font-body text-[8px] uppercase tracking-[.15em] text-blue-200">Blue Alliance</p>
                    {match.blueTeams.map((team) => (
                      <span
                        className={`ml-1 inline-block rounded px-1.5 py-0.5 font-headline text-sm ${
                          team === teamNumber ? 'bg-pit-cyan text-pit-black ring-1 ring-white/70' : 'text-blue-100'
                        }`}
                        key={team}
                      >
                        {team}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between rounded-md border border-pit-line bg-pit-black/30 px-2.5 py-2">
                  <span className="font-body text-[9px] uppercase tracking-wider text-slate-500">
                    {teamNumber} Ranking Points
                  </span>
                  <span className="font-headline text-base text-pit-cyan">
                    {rankingPoints === null ? 'Unavailable' : `${rankingPoints} RP`}
                  </span>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function PreMatchChecklistPanel() {
  const { workflow, currentMatch, submit, updateReviewer } = usePitContext();
  const checklist = workflow.current;
  const time = bestMatchTime(currentMatch);
  const complete =
    !!checklist &&
    checklist.tasks.every((task) => task.completed) &&
    !!checklist.reviewer.trim() &&
    !!checklist.reviewerConfirmed;
  const battery = checklist?.assignedBattery || workflow.batteryOrder[workflow.batteryCursor] || 'Bat-2';

  return (
    <div className="flex h-full flex-col">
      <article className="rounded-xl border border-pit-line bg-pit-panel">
        <div className="flex items-start justify-between border-b border-pit-line p-4">
          <div>
            <p className="m-0 font-body text-[9px] tracking-[.18em] text-pit-aqua">NEXT MATCH</p>
            <p className="m-0 mt-2 font-subhead text-sm text-white">{formatTime(time)}</p>
            <p className="m-0 mt-1 font-body text-[10px] text-pit-cyan">{relativeTime(time)}</p>
          </div>
          <span className="font-headline text-3xl tracking-wide text-white">{currentMatch.label}</span>
        </div>

        <div className="border-b border-pit-line bg-pit-black/35 p-4">
          <div className="flex items-center justify-between">
            <span className="font-headline text-base tracking-wide text-white">BATTERY ROTATION</span>
            <span className="rounded-full bg-pit-cyan px-3 py-1.5 font-headline text-sm tracking-wide text-pit-black">
              {battery.toUpperCase().replace('BAT-', 'BATTERY ')}
            </span>
          </div>
          <p className="mb-2 mt-4 font-body text-[8px] tracking-[.15em] text-slate-500">ROTATION ORDER</p>
          <div className="flex gap-4">
            {workflow.batteryOrder.map((entry, index) => (
              <span className={`flex items-center gap-1.5 font-body text-[10px] ${entry === battery ? 'text-pit-cyan' : 'text-slate-500'}`} key={entry}>
                <i className={`h-2 w-2 rounded-full not-italic ${entry === battery ? 'bg-pit-cyan' : index === 0 ? 'bg-pit-blue' : 'bg-slate-600'}`} />
                {entry}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-col">
          {(checklist?.tasks || []).map((task) => (
            <div className="flex items-center gap-3 border-b border-pit-line/70 px-4 py-3.5" key={task.id}>
              <TaskCheckbox task={task} />
              <span>
                <span className={`block font-body text-xs ${task.completed ? 'text-slate-500 line-through' : 'text-slate-100'}`}>{task.label}</span>
                <span className="mt-1 block font-body text-[9px] text-slate-600">{task.description}</span>
              </span>
            </div>
          ))}
        </div>
      </article>

      <label className="mt-4 block font-body text-[10px] uppercase tracking-[.14em] text-slate-400">
        Reviewer Name
        <input
          className="mt-2 h-11 w-full rounded-lg border border-pit-line bg-pit-panel px-3 text-sm normal-case tracking-normal text-white outline-none transition placeholder:text-slate-600 focus:border-pit-aqua focus:ring-2 focus:ring-pit-aqua/25"
          type="text"
          value={checklist?.reviewerConfirmed ? checklist.reviewer : ''}
          onChange={(event) => updateReviewer(event.target.value)}
          placeholder="Enter reviewer name"
          autoComplete="name"
        />
      </label>
      <SubmitChecklistButton complete={complete} submit={submit} />
    </div>
  );
}

function TaskCheckbox({ task }: { task: ChecklistTask }) {
  const { updateTask } = usePitContext();
  return (
    <button
      className={`grid h-5 w-5 shrink-0 place-items-center rounded border text-xs ${
        task.completed ? 'border-pit-aqua bg-pit-aqua text-pit-black' : 'border-slate-600 bg-pit-black text-transparent hover:border-pit-aqua'
      }`}
      type="button"
      role="checkbox"
      aria-checked={task.completed}
      onClick={(event) => {
        event.preventDefault();
        updateTask(task.id, !task.completed);
      }}
    >
      ✓
    </button>
  );
}

function SubmitChecklistButton({ complete, submit }: { complete: boolean; submit: () => void }) {
  return (
    <button
      className="mt-4 w-full rounded-lg bg-pit-cyan px-4 py-4 font-headline text-lg tracking-wide text-pit-black transition hover:bg-pit-aqua disabled:cursor-not-allowed disabled:opacity-40"
      type="button"
      disabled={!complete}
      onClick={submit}
    >
      Mark Checklist as Complete
    </button>
  );
}

export function BatterySettingsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { workflow, updateBatteryOrder } = usePitContext();
  const [newBattery, setNewBattery] = useState('');

  useEffect(() => {
    if (!open) setNewBattery('');
  }, [open]);

  if (!open) return null;

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= workflow.batteryOrder.length) return;
    const next = [...workflow.batteryOrder];
    [next[index], next[target]] = [next[target], next[index]];
    updateBatteryOrder(next);
  };

  const addBattery = () => {
    const value = newBattery.trim();
    if (!value || workflow.batteryOrder.includes(value)) return;
    updateBatteryOrder([...workflow.batteryOrder, value]);
    setNewBattery('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className="h-full w-[410px] border-l border-pit-line bg-pit-black p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="flex items-start justify-between border-b border-pit-line pb-5">
          <div>
            <p className="m-0 font-body text-[9px] uppercase tracking-[.18em] text-pit-aqua">Dashboard</p>
            <h2 className="m-0 mt-2 font-headline text-3xl tracking-wide text-white" id="settings-title">SETTINGS</h2>
          </div>
          <button
            className="grid h-9 w-9 place-items-center rounded-full border border-pit-line text-slate-400 transition hover:border-pit-aqua hover:text-pit-aqua"
            type="button"
            onClick={onClose}
            aria-label="Close settings"
          >
            ×
          </button>
        </div>

        <section className="pt-6" aria-labelledby="battery-settings-title">
          <h3 className="m-0 font-headline text-xl tracking-wide text-white" id="battery-settings-title">
            BATTERY ROTATION
          </h3>
          <p className="mb-4 mt-2 font-body text-xs leading-relaxed text-slate-500">
            Changes update the assigned battery in the active pre-match checklist immediately.
          </p>

          <div className="flex flex-col gap-2">
            {workflow.batteryOrder.map((battery, index) => (
              <div className="flex items-center gap-2 rounded-lg border border-pit-line bg-pit-panel p-2" key={battery}>
                <span className="grid h-7 w-7 place-items-center rounded bg-pit-aqua/10 font-headline text-sm text-pit-aqua">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate font-body text-sm text-slate-100">{battery}</span>
                <button
                  className="h-8 w-8 rounded border border-pit-line text-slate-400 transition hover:border-pit-aqua hover:text-pit-aqua disabled:opacity-25"
                  type="button"
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  aria-label={`Move ${battery} up`}
                >
                  ↑
                </button>
                <button
                  className="h-8 w-8 rounded border border-pit-line text-slate-400 transition hover:border-pit-aqua hover:text-pit-aqua disabled:opacity-25"
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={index === workflow.batteryOrder.length - 1}
                  aria-label={`Move ${battery} down`}
                >
                  ↓
                </button>
                <button
                  className="h-8 w-8 rounded border border-pit-line text-slate-400 transition hover:border-red-400 hover:text-red-400 disabled:opacity-25"
                  type="button"
                  onClick={() => updateBatteryOrder(workflow.batteryOrder.filter((entry) => entry !== battery))}
                  disabled={workflow.batteryOrder.length === 1}
                  aria-label={`Remove ${battery}`}
                >
                  −
                </button>
              </div>
            ))}
          </div>

          <div className="mt-4 flex gap-2">
            <input
              className="h-11 min-w-0 flex-1 rounded-lg border border-pit-line bg-pit-panel px-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-pit-aqua focus:ring-2 focus:ring-pit-aqua/25"
              value={newBattery}
              onChange={(event) => setNewBattery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') addBattery();
              }}
              placeholder="Battery name"
              aria-label="New battery name"
            />
            <button
              className="rounded-lg border border-pit-aqua bg-pit-aqua/10 px-4 font-headline tracking-wide text-pit-aqua transition hover:bg-pit-aqua hover:text-pit-black disabled:opacity-40"
              type="button"
              onClick={addBattery}
              disabled={!newBattery.trim() || workflow.batteryOrder.includes(newBattery.trim())}
            >
              ADD
            </button>
          </div>
        </section>
      </aside>
    </div>
  );
}

// Kept as a default export for compatibility with older imports.
export default PreMatchChecklistPanel;
