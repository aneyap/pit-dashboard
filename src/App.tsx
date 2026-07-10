import { useState, useMemo } from 'react';
import { useNetworkTables, NTData } from './useNetworkTables';

const ROBOT_IP = '10.65.60.2';

const DEVICES = [
  { name: 'Hood motor',   id: 21, key: 'Node_21_Hood'         },
  { name: 'Turret',       id: 17, key: 'Node_17_Turret'       },
  { name: 'Shooter L',    id: 19, key: 'Node_19_ShooterL'     },
  { name: 'Shooter R',    id: 20, key: 'Node_20_ShooterR'     },
  { name: 'Intake L',     id: 24, key: 'Node_24_IntakeL'      },
  { name: 'Intake R',     id: 25, key: 'Node_25_IntakeR'      },
  { name: 'Feeder pan',   id: 14, key: 'Node_14_FeederPan'    },
  { name: 'Feeder push',  id: 23, key: 'Node_23_FeederPusher' },
  { name: 'Feeder floor', id: 15, key: 'Node_15_FeederFloor'  },
];

const MODULES = [
  { name: 'FL', base: 45  },
  { name: 'FR', base: -45 },
  { name: 'BL', base: -45 },
  { name: 'BR', base: 45  },
];

const PIT_SCENARIOS = [
  { can: null,                                  cmd: null,                        connected: true  },
  { can: 'CRITICAL: Node_19_ShooterL offline!', cmd: null,                        connected: true  },
  { can: null,                                  cmd: 'Shoot request took 2.14s!', connected: true  },
  { can: null,                                  cmd: null,                        connected: false },
];

const DRIVER_SCENARIOS = [
  { gamePiece: false, flywheelReady: false, hoodReady: false, turretReady: false, currentRPM: 0,    goalRPM: 0,    goalAngle: 0    },
  { gamePiece: true,  flywheelReady: false, hoodReady: false, turretReady: false, currentRPM: 1200, goalRPM: 3000, goalAngle: 32.5 },
  { gamePiece: true,  flywheelReady: true,  hoodReady: true,  turretReady: false, currentRPM: 3000, goalRPM: 3000, goalAngle: 35.0 },
  { gamePiece: true,  flywheelReady: true,  hoodReady: true,  turretReady: true,  currentRPM: 3000, goalRPM: 3000, goalAngle: 35.0 },
];

// ── SwerveModule ───────────────────────────────────────────────────────────────

function SwerveModule({ name, targetAngle, actualAngle, fault }: {
  name: string; targetAngle: number; actualAngle: number; fault: boolean;
}) {
  const W = 80, C = 40, L = 26;
  const xy = (a: number): [number, number] => [
    C + Math.sin((a * Math.PI) / 180) * L,
    C - Math.cos((a * Math.PI) / 180) * L,
  ];
  const [tx, ty] = xy(targetAngle);
  const [ax, ay] = xy(actualAngle);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
      <svg width={W} height={W} style={{ borderRadius: 10, border: `1px solid ${fault ? '#7f1d1d' : '#27272a'}`, background: '#0a0a0b' }}>
        <rect x="9" y="9" width={W - 18} height={W - 18} rx="4" fill="none" stroke="#1f1f23" strokeWidth="0.5" />
        <line x1={C} y1={C} x2={tx} y2={ty} stroke="#14b8a6" strokeWidth="2.5" strokeLinecap="round" />
        <line x1={C} y1={C} x2={ax} y2={ay} stroke="#e4e4e7" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4,2" opacity={0.6} />
        <circle cx={C} cy={C} r="3.5" fill="#3f3f46" />
      </svg>
      <span style={{ fontSize: 10, color: fault ? '#fca5a5' : '#71717a', fontWeight: 700 }}>{name}</span>
    </div>
  );
}

// ── ReadyFlag ─────────────────────────────────────────────────────────────────

function ReadyFlag({ label, ready, disabled }: { label: string; ready: boolean; disabled: boolean }) {
  return (
    <div style={{
      background: disabled ? '#18181b' : ready ? '#052e16' : '#1a0a0a',
      border: `2px solid ${disabled ? '#27272a' : ready ? '#10b981' : '#ef4444'}`,
      borderRadius: 14, padding: '18px 16px',
      textAlign: 'center', flex: 1, transition: 'all 0.3s',
    }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 900, color: disabled ? '#52525b' : ready ? '#10b981' : '#ef4444' }}>
        {disabled ? '—' : ready ? 'READY' : 'WAIT'}
      </div>
    </div>
  );
}

// ── SimBar ────────────────────────────────────────────────────────────────────

function SimBar({ labels, active, onChange }: { labels: string[]; active: number; onChange: (i: number) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', background: '#18181b', border: '1px solid #27272a', borderRadius: 10, padding: '8px 12px' }}>
      <span style={{ fontSize: 10, color: '#52525b', fontWeight: 600 }}>SIMULATE:</span>
      {labels.map((label, i) => (
        <button key={i} onClick={() => onChange(i)} style={{
          background: active === i ? '#27272a' : 'transparent',
          color: active === i ? '#f4f4f5' : '#71717a',
          border: '1px solid #27272a', borderRadius: 6,
          padding: '3px 10px', fontSize: 10, cursor: 'pointer',
          fontFamily: 'inherit', fontWeight: active === i ? 600 : 400,
        }}>{label}</button>
      ))}
    </div>
  );
}

// ── PitDashboard ───────────────────────────────────────────────────────────────

function PitDashboard({ ntData }: { ntData: NTData }) {
  const [scenario, setScenario] = useState(0);
  const live = ntData.connected;

  const canFaultStr = live ? ntData.canFaultSummary : (PIT_SCENARIOS[scenario].can ?? 'OK');
  const cmdStr      = live ? ntData.sluggishCommand  : (PIT_SCENARIOS[scenario].cmd  ?? 'OK');
  const connected   = live ? true : PIT_SCENARIOS[scenario].connected;

  const canOK = canFaultStr === 'OK';
  const cmdOK = cmdStr === 'OK' || cmdStr.startsWith('OK:');

  const angles = useMemo(() =>
    MODULES.map(m => ({
      ...m,
      actual: m.base + (Math.random() - 0.5) * 3 +
        (!live && scenario === 1 && m.name === 'BR' ? -18 : 0),
    })), [scenario, live]);

  return (
    <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>

      {!live && (
        <SimBar
          labels={['All systems go', 'CAN fault', 'Sluggish command', 'Disconnected']}
          active={scenario}
          onChange={setScenario}
        />
      )}

      {/* CAN + Action cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>

        {/* CAN health */}
        <div style={{
          background: !connected ? '#18181b' : canOK ? '#052e16' : '#1a0a0a',
          border: `1px solid ${!connected ? '#27272a' : canOK ? '#065f46' : '#7f1d1d'}`,
          borderRadius: 14, padding: '20px 22px', transition: 'all 0.3s',
        }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              display: 'inline-block', width: 10, height: 10, borderRadius: '50%',
              background: !connected ? '#52525b' : canOK ? '#10b981' : '#ef4444',
              boxShadow: connected ? `0 0 8px ${canOK ? '#10b98180' : '#ef444480'}` : 'none',
            }} />
            CAN bus status
          </div>
          <div style={{ fontSize: canOK ? 40 : 18, fontWeight: 900, color: !connected ? '#52525b' : canOK ? '#10b981' : '#ef4444', lineHeight: 1.2, wordBreak: 'break-word' }}>
            {!connected ? '—' : canFaultStr}
          </div>
          <div style={{ fontSize: 11, color: '#52525b', marginTop: 10 }}>
            {!connected ? 'Waiting for connection' : canOK ? 'All 9 nodes healthy' : 'Check wiring immediately'}
          </div>
        </div>

        {/* Action profiler */}
        <div style={{
          background: !connected ? '#18181b' : cmdOK ? '#052e16' : '#1c1400',
          border: `1px solid ${!connected ? '#27272a' : cmdOK ? '#065f46' : '#92400e'}`,
          borderRadius: 14, padding: '20px 22px', transition: 'all 0.3s',
        }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 14 }}>
            Action profiler
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: !connected ? '#52525b' : cmdOK ? '#10b981' : '#f59e0b', lineHeight: 1.3, wordBreak: 'break-word' }}>
            {!connected ? '—' : cmdStr}
          </div>
          <div style={{ fontSize: 11, color: '#52525b', marginTop: 10 }}>
            Threshold 1.5s · shooter spin-up time
          </div>
        </div>
      </div>

      {/* Swerve visualizer */}
      <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 14, padding: '18px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Swerve modules</div>
            <div style={{ fontSize: 10, color: '#52525b', marginTop: 3 }}>Teal = target angle · white dashed = actual</div>
          </div>
          {!live && scenario === 1 && (
            <span style={{ background: '#7f1d1d', color: '#fca5a5', fontSize: 10, padding: '3px 9px', borderRadius: 20, fontWeight: 600 }}>BR lagging</span>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18, maxWidth: 210, margin: '0 auto' }}>
          {angles.map(m => (
            <SwerveModule
              key={m.name}
              name={m.name}
              targetAngle={m.base}
              actualAngle={m.actual}
              fault={!live && scenario === 1 && m.name === 'BR'}
            />
          ))}
        </div>
      </div>

      {/* Device health grid */}
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>
          Device health · {live ? 'live data' : 'simulated'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
          {DEVICES.map(d => {
            const ok = !connected
              ? false
              : live
                ? (ntData.canNodeStatus[d.key] ?? true)
                : (scenario !== 1 || d.key !== 'Node_19_ShooterL');
            return (
              <div key={d.id} style={{
                background: '#18181b',
                border: `1px solid ${!connected ? '#27272a' : ok ? '#27272a' : '#7f1d1d'}`,
                borderRadius: 10, padding: '10px 12px',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                transition: 'border-color 0.3s',
              }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: !connected ? '#52525b' : ok ? '#f4f4f5' : '#fca5a5' }}>{d.name}</div>
                  <div style={{ fontSize: 10, color: '#52525b' }}>ID {d.id}</div>
                </div>
                <div style={{
                  width: 8, height: 8, borderRadius: '50%',
                  background: !connected ? '#27272a' : ok ? '#10b981' : '#ef4444',
                  boxShadow: connected && !ok ? '0 0 6px #ef444480' : 'none',
                }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── DriverDashboard ────────────────────────────────────────────────────────────

function DriverDashboard({ ntData }: { ntData: NTData }) {
  const [scenario, setScenario] = useState(0);
  const live = ntData.connected;
  const mock = DRIVER_SCENARIOS[scenario];

  const gamePiece     = live ? ntData.hasGamePiece  : mock.gamePiece;
  const flywheelReady = live ? ntData.flywheelReady : mock.flywheelReady;
  const hoodReady     = live ? ntData.hoodReady     : mock.hoodReady;
  const turretReady   = live ? ntData.turretReady   : mock.turretReady;
  const currentRPM    = live ? ntData.currentRPM    : mock.currentRPM;
  const goalRPM       = live ? ntData.goalRPM       : mock.goalRPM;
  const goalAngle     = live ? ntData.goalAngle     : mock.goalAngle;
  const autoSelected  = live ? ntData.autoSelected  : 'Blue 3-Ball Auto';

  const allReady = gamePiece && flywheelReady && hoodReady && turretReady;
  const rpmPct = goalRPM > 0 ? Math.min(100, Math.round((currentRPM / goalRPM) * 100)) : 0;

  return (
    <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>

      {!live && (
        <SimBar
          labels={['No game piece', 'Game piece in', 'Spooling up', 'System ready']}
          active={scenario}
          onChange={setScenario}
        />
      )}

      {/* Row 1: Auto + Master clearance */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '14px 18px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 6 }}>Auto selected</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#f4f4f5' }}>{autoSelected}</div>
        </div>

        <div style={{
          background: allReady ? '#052e16' : '#18181b',
          border: `3px solid ${allReady ? '#10b981' : '#27272a'}`,
          borderRadius: 14, padding: '14px 24px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.3s',
        }}>
          <div style={{ fontSize: 38, fontWeight: 900, color: allReady ? '#10b981' : '#52525b', letterSpacing: 0.5, textAlign: 'center' }}>
            {allReady ? 'CLEAR TO SHOOT' : 'NOT READY'}
          </div>
        </div>
      </div>

      {/* Row 2: Game piece — biggest element */}
      <div style={{
        background: gamePiece ? '#052e16' : '#1a0a0a',
        border: `3px solid ${gamePiece ? '#10b981' : '#ef4444'}`,
        borderRadius: 20, padding: '24px',
        textAlign: 'center', transition: 'all 0.3s',
      }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 2, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>Game piece</div>
        <div style={{ fontSize: 72, fontWeight: 900, color: gamePiece ? '#10b981' : '#ef4444', lineHeight: 1, letterSpacing: -2 }}>
          {gamePiece ? 'SECURED' : 'NO BALL'}
        </div>
      </div>

      {/* Row 3: System ready flags */}
      <div style={{ display: 'flex', gap: 10 }}>
        <ReadyFlag label="Flywheel" ready={flywheelReady} disabled={!gamePiece} />
        <ReadyFlag label="Hood"     ready={hoodReady}     disabled={!gamePiece} />
        <ReadyFlag label="Turret"   ready={turretReady}   disabled={!gamePiece} />
      </div>

      {/* Row 4: RPM + Angle */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>

        {/* RPM with progress bar */}
        <div style={{ background: '#18181b', border: `1px solid ${flywheelReady ? '#065f46' : '#27272a'}`, borderRadius: 12, padding: '14px 18px', transition: 'border-color 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 10 }}>Flywheel RPM</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 36, fontWeight: 900, color: flywheelReady ? '#10b981' : gamePiece ? '#f59e0b' : '#52525b' }}>
              {Math.round(currentRPM).toLocaleString()}
            </span>
            <span style={{ fontSize: 14, color: '#52525b' }}>/ {Math.round(goalRPM).toLocaleString()} RPM</span>
          </div>
          {/* Progress bar */}
          <div style={{ background: '#27272a', borderRadius: 4, height: 6, overflow: 'hidden' }}>
            <div style={{
              width: `${rpmPct}%`, height: '100%',
              background: flywheelReady ? '#10b981' : '#f59e0b',
              borderRadius: 4, transition: 'width 0.2s, background 0.3s',
            }} />
          </div>
          <div style={{ fontSize: 10, color: '#52525b', marginTop: 6 }}>{rpmPct}% of target</div>
        </div>

        {/* Hood angle */}
        <div style={{ background: '#18181b', border: `1px solid ${hoodReady ? '#065f46' : '#27272a'}`, borderRadius: 12, padding: '14px 18px', transition: 'border-color 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 10 }}>Hood angle</div>
          <div style={{ fontSize: 36, fontWeight: 900, color: hoodReady ? '#10b981' : gamePiece ? '#f59e0b' : '#52525b' }}>
            {goalAngle.toFixed(1)}
          </div>
          <div style={{ fontSize: 12, color: '#52525b' }}>degrees</div>
        </div>
      </div>
    </div>
  );
}

// ── App root ───────────────────────────────────────────────────────────────────

type View = 'pit' | 'driver';

export default function App() {
  const [view, setView] = useState<View>('pit');
  const ntData = useNetworkTables(ROBOT_IP);

  const allCANHealthy = Object.values(ntData.canNodeStatus).every(v => v === true)
    && Object.keys(ntData.canNodeStatus).length > 0;

  return (
    <div style={{ background: '#09090b', minHeight: '100vh', color: '#f4f4f5', fontFamily: 'system-ui, -apple-system, sans-serif' }}>

      {/* Sticky header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 24px', borderBottom: '1px solid #27272a',
        position: 'sticky', top: 0, background: '#09090b', zIndex: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 16, fontWeight: 700 }}>Project Nexus</span>
          <span style={{ fontSize: 12, color: '#52525b' }}>Team 6560</span>
          {/* CAN warning badge in header */}
          {ntData.connected && !allCANHealthy && (
            <span style={{ background: '#7f1d1d', color: '#fca5a5', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 6, letterSpacing: 0.5 }}>
              CAN FAULT
            </span>
          )}
        </div>

        {/* Tab switcher */}
        <div style={{ display: 'flex', gap: 4, background: '#18181b', borderRadius: 10, padding: 4, border: '1px solid #27272a' }}>
          {(['pit', 'driver'] as View[]).map(v => (
            <button key={v} onClick={() => setView(v)} style={{
              background: view === v ? '#27272a' : 'transparent',
              color: view === v ? '#f4f4f5' : '#71717a',
              border: 'none', borderRadius: 7, padding: '5px 16px',
              fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
            }}>{v === 'pit' ? 'Pit' : 'Driver Station'}</button>
          ))}
        </div>

        {/* Connection badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#18181b', border: '1px solid #27272a', borderRadius: 8, padding: '6px 12px' }}>
          <div style={{
            width: 7, height: 7, borderRadius: '50%',
            background: ntData.connected ? '#10b981' : '#52525b',
            boxShadow: ntData.connected ? '0 0 6px #10b98180' : 'none',
          }} />
          <span style={{ fontSize: 11, fontWeight: 600, color: ntData.connected ? '#10b981' : '#71717a' }}>
            {ntData.connected ? `Live · ${ROBOT_IP}` : `No signal · ${ROBOT_IP}`}
          </span>
        </div>
      </div>

      {view === 'pit'
        ? <PitDashboard ntData={ntData} />
        : <DriverDashboard ntData={ntData} />}
    </div>
  );
}