import { useEffect, useState } from 'react';
import AnalysisDashboard from './Analysis';
import PitBeaconHistory from './components/PitBeaconHistory';
import {
  BatterySettingsPanel,
  MatchSchedulePanel,
  PitBeaconProvider,
  PreMatchChecklistPanel,
} from './components/PitBeaconPanel';
import TelemetryPanel from './components/TelemetryPanel';
import { useNetworkTables } from './useNetworkTables';

type View = 'pit' | 'history' | 'analysis';

function LightningLogo() {
  return (
    <svg aria-hidden="true" className="h-11 w-8 text-pit-cyan" viewBox="0 0 32 48" fill="none">
      <path d="M19.5 1 3 27h11L11.8 47 29 19H18L19.5 1Z" fill="currentColor" />
    </svg>
  );
}

function IconButton({
  label,
  children,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      className="grid h-9 w-9 place-items-center rounded-full border border-pit-line bg-pit-panel text-slate-400 transition hover:border-pit-aqua hover:text-pit-aqua"
      type="button"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function App() {
  const [view, setView] = useState<View>('pit');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [now, setNow] = useState(new Date());
  const { data, error, lastUpdated, transport } = useNetworkTables();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clock = now.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <PitBeaconProvider>
      <div className="min-h-screen bg-pit-black text-slate-100">
      <header className="sticky top-0 z-30 grid min-h-[88px] grid-cols-[1fr_auto_1fr] items-center gap-5 border-b border-pit-line bg-pit-black/95 px-6 py-3 backdrop-blur-xl">
        <div className="flex min-w-0 items-center gap-3">
          <LightningLogo />
          <div className="min-w-0">
            <p className="m-0 font-headline text-[1.7rem] leading-none tracking-wide text-pit-cyan">CHARGING PIT</p>
            <p className="m-0 mt-1 truncate font-body text-[10px] tracking-wide text-slate-400">
              FRC Team 6560 | CHARGING CHAMPIONS Robotics
            </p>
          </div>
        </div>

        <div className="text-center">
          <time className="block font-headline text-[2rem] leading-none tracking-[.08em] text-white" dateTime={now.toISOString()}>
            {clock}
          </time>
          <nav className="mt-2 flex items-center justify-center gap-4" aria-label="Dashboard views">
            {(['pit', 'history', 'analysis'] as View[]).map((item) => (
              <button
                className={`border-0 bg-transparent p-0 font-body text-[9px] uppercase tracking-[.18em] ${
                  view === item ? 'text-pit-cyan' : 'text-slate-600 hover:text-slate-300'
                }`}
                type="button"
                onClick={() => setView(item)}
                key={item}
              >
                {item === 'analysis' ? 'Analysis / Replay' : item === 'pit' ? 'Pit' : 'History'}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center justify-end gap-3">
          <div
            className="hidden text-right xl:block"
            title={error || (lastUpdated ? `Last telemetry ${lastUpdated.toLocaleTimeString()} via ${transport}` : 'Waiting for bridge')}
          >
            <p className={`m-0 flex items-center justify-end gap-2 font-headline text-sm tracking-wide ${data.connected ? 'text-emerald-400' : 'text-slate-400'}`}>
              <span className={`h-2 w-2 rounded-full ${data.connected ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.75)]' : 'bg-amber-400/80'}`} />
              {data.connected ? 'Robot Connected' : 'Waiting for Robot'}
            </p>
          </div>
          <IconButton label="Settings" onClick={() => setSettingsOpen(true)}>
            <span aria-hidden="true" className="text-lg">⚙</span>
          </IconButton>
          <IconButton label="User profile">
            <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c.8-4.3 3.5-6.5 8-6.5s7.2 2.2 8 6.5" />
            </svg>
          </IconButton>
        </div>
      </header>

      {view === 'pit' ? (
          <main className="grid min-h-[calc(100vh-88px)] grid-cols-[minmax(330px,.88fr)_minmax(480px,1.28fr)_minmax(330px,.84fr)] divide-x divide-pit-line">
            <section className="min-w-0 p-5" aria-labelledby="telemetry-heading">
              <SectionHeading
                id="telemetry-heading"
                title="ROBOT TELEMETRY"
                subtitle="Live NetworkTables & CAN bus data"
              />
              <TelemetryPanel data={data} />
            </section>

            <section className="min-w-0 bg-black/10 p-5" aria-labelledby="schedule-heading">
              <SectionHeading
                id="schedule-heading"
                title="MATCH SCHEDULE"
                subtitle="Only matches for Team 6560"
              />
              <MatchSchedulePanel />
            </section>

            <section className="min-w-0 p-5" aria-labelledby="checklist-heading">
              <SectionHeading
                id="checklist-heading"
                title="PRE-MATCH CHECKLIST"
                subtitle="Complete before each match"
              />
              <PreMatchChecklistPanel />
            </section>
          </main>
      ) : view === 'history' ? (
        <PitBeaconHistory />
      ) : (
        <AnalysisDashboard />
      )}
        <BatterySettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </div>
    </PitBeaconProvider>
  );
}

function SectionHeading({ id, title, subtitle }: { id: string; title: string; subtitle: string }) {
  return (
    <div className="mb-5 border-b border-pit-line pb-4">
      <h1 className="m-0 font-headline text-[1.65rem] leading-none tracking-[.045em] text-white" id={id}>
        {title}
      </h1>
      <p className="m-0 mt-2 font-subhead text-xs tracking-wide text-slate-500">{subtitle}</p>
    </div>
  );
}
