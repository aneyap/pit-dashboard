import { useState, useMemo, useEffect, useRef } from 'react';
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
  { flywheelReady: false, hoodReady: false, turretReady: false, currentRPM: 0,    goalRPM: 0,    goalAngle: 0,    turretAngleDeg: 0,  poseX: 8.2, poseY: 4.0, poseYaw: 0,   visionLocked: false, tagId: -1 },
  { flywheelReady: false, hoodReady: false, turretReady: false, currentRPM: 900,  goalRPM: 3000, goalAngle: 32.5, turretAngleDeg: 12, poseX: 5.5, poseY: 2.5, poseYaw: 40,  visionLocked: false, tagId: -1 },
  { flywheelReady: true,  hoodReady: true,  turretReady: false, currentRPM: 3000, goalRPM: 3000, goalAngle: 35.0, turretAngleDeg: 18, poseX: 5.5, poseY: 2.5, poseYaw: 40,  visionLocked: true,  tagId: 4  },
  { flywheelReady: true,  hoodReady: true,  turretReady: true,  currentRPM: 3000, goalRPM: 3000, goalAngle: 35.0, turretAngleDeg: 18, poseX: 5.5, poseY: 2.5, poseYaw: 40,  visionLocked: true,  tagId: 4  },
];

const FIELD_W = 16.54;
const FIELD_H = 8.07;
const BLUE_HUB = { x: 4.62, y: 4.03 };
const RED_HUB  = { x: 11.92, y: 4.03 };

function FieldView({ poseX, poseY, poseYaw, turretAngleDeg, visionLocked, tagId }: {
  poseX: number; poseY: number; poseYaw: number;
  turretAngleDeg: number; visionLocked: boolean; tagId: number;
}) {
  const W = 300, scale = W / FIELD_W, H = FIELD_H * scale;
  const toSVG = (mx: number, my: number): [number, number] => [mx * scale, H - my * scale];

  const [rx, ry]   = toSVG(poseX, poseY);
  const [bhx, bhy] = toSVG(BLUE_HUB.x, BLUE_HUB.y);
  const [rhx, rhy] = toSVG(RED_HUB.x, RED_HUB.y);

  const hasValidPose = poseX > 0.1 || poseY > 0.1;
  const absAngleRad  = ((poseYaw + turretAngleDeg) * Math.PI) / 180;
  const rayLen = 65;
  const rayEndX = rx + Math.sin(absAngleRad) * rayLen;
  const rayEndY = ry - Math.cos(absAngleRad) * rayLen;

  return (
    <div style={{ background: '#18181b', border: `1px solid ${visionLocked ? '#065f46' : '#27272a'}`, borderRadius: 12, padding: 12, transition: 'border-color 0.3s' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a' }}>Field position</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: visionLocked ? '#10b981' : '#52525b', background: visionLocked ? '#052e16' : 'transparent', padding: visionLocked ? '2px 8px' : '0', borderRadius: 20 }}>
          {visionLocked ? `Vision lock · Tag ${tagId}` : 'No target'}
        </span>
      </div>

      <svg width={W} height={H} style={{ display: 'block', borderRadius: 6, overflow: 'hidden' }}>
        <rect x={0} y={0} width={W} height={H} fill="#111" />
        <rect x={0} y={0} width={W * 0.3} height={H} fill="#0d2137" />
        <rect x={W * 0.7} y={0} width={W * 0.3} height={H} fill="#1f0a0a" />
        <line x1={W/2} y1={0} x2={W/2} y2={H} stroke="#222" strokeWidth={1} strokeDasharray="4,4" />

        <circle cx={bhx} cy={bhy} r={10} fill="none" stroke="#1e40af" strokeWidth={1.5} />
        <circle cx={bhx} cy={bhy} r={3} fill="#1e40af" />
        <circle cx={rhx} cy={rhy} r={10} fill="none" stroke="#991b1b" strokeWidth={1.5} />
        <circle cx={rhx} cy={rhy} r={3} fill="#991b1b" />

        {hasValidPose ? (
          <>
            {visionLocked && <circle cx={rx} cy={ry} r={18} fill="none" stroke="#10b981" strokeWidth={1} opacity={0.35} />}
            <line x1={rx} y1={ry} x2={rayEndX} y2={rayEndY}
              stroke={visionLocked ? '#10b981' : '#71717a'} strokeWidth={visionLocked ? 2 : 1.5}
              strokeDasharray={visionLocked ? '6,3' : '4,4'} opacity={visionLocked ? 0.9 : 0.45} />
            <g transform={`translate(${rx},${ry}) rotate(${poseYaw})`}>
              <rect x={-9} y={-11} width={18} height={22} rx={3} fill="#3f3f46" stroke="#71717a" strokeWidth={1} />
              <rect x={-4} y={-11} width={8} height={6} rx={1} fill="#14b8a6" />
              <circle cx={0} cy={0} r={2} fill="#a1a1aa" />
            </g>
          </>
        ) : (
          <text x={W/2} y={H/2} textAnchor="middle" fill="#52525b" fontSize={11} fontFamily="system-ui">No pose · check Limelight</text>
        )}
      </svg>

      <div style={{ fontSize: 10, color: '#52525b', marginTop: 6 }}>
        {hasValidPose ? `X ${poseX.toFixed(2)}m  Y ${poseY.toFixed(2)}m  Yaw ${poseYaw.toFixed(1)}°` : 'Waiting for Limelight botpose_wpiblue'}
      </div>
    </div>
  );
}

function SwerveModule({ name, targetAngle, actualAngle, fault }: {
  name: string; targetAngle: number; actualAngle: number; fault: boolean;
}) {
  const W = 80, C = 40, L = 26;
  const xy = (a: number): [number, number] => [C + Math.sin((a * Math.PI) / 180) * L, C - Math.cos((a * Math.PI) / 180) * L];
  const [tx, ty] = xy(targetAngle);
  const [ax, ay] = xy(actualAngle);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
      <svg width={W} height={W} style={{ borderRadius: 10, border: `1px solid ${fault ? '#7f1d1d' : '#27272a'}`, background: '#0a0a0b' }}>
        <rect x="9" y="9" width={W-18} height={W-18} rx="4" fill="none" stroke="#1f1f23" strokeWidth="0.5" />
        <line x1={C} y1={C} x2={tx} y2={ty} stroke="#14b8a6" strokeWidth="2.5" strokeLinecap="round" />
        <line x1={C} y1={C} x2={ax} y2={ay} stroke="#e4e4e7" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="4,2" opacity={0.6} />
        <circle cx={C} cy={C} r="3.5" fill="#3f3f46" />
      </svg>
      <span style={{ fontSize: 10, color: fault ? '#fca5a5' : '#71717a', fontWeight: 700 }}>{name}</span>
    </div>
  );
}

function ReadyFlag({ label, ready, disabled }: { label: string; ready: boolean; disabled: boolean }) {
  return (
    <div style={{ background: disabled ? '#18181b' : ready ? '#052e16' : '#1a0a0a', border: `2px solid ${disabled ? '#27272a' : ready ? '#10b981' : '#ef4444'}`, borderRadius: 14, padding: '18px 16px', textAlign: 'center', flex: 1, transition: 'all 0.3s' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 900, color: disabled ? '#52525b' : ready ? '#10b981' : '#ef4444' }}>
        {disabled ? '—' : ready ? 'READY' : 'WAIT'}
      </div>
    </div>
  );
}

function SimBar({ labels, active, onChange }: { labels: string[]; active: number; onChange: (i: number) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', background: '#18181b', border: '1px solid #27272a', borderRadius: 10, padding: '8px 12px' }}>
      <span style={{ fontSize: 10, color: '#52525b', fontWeight: 600 }}>SIMULATE (disconnected):</span>
      {labels.map((label, i) => (
        <button key={i} onClick={() => onChange(i)} style={{ background: active === i ? '#27272a' : 'transparent', color: active === i ? '#f4f4f5' : '#71717a', border: '1px solid #27272a', borderRadius: 6, padding: '3px 10px', fontSize: 10, cursor: 'pointer', fontFamily: 'inherit', fontWeight: active === i ? 600 : 400 }}>{label}</button>
      ))}
    </div>
  );
}

function TrimControl({ label, value, unit, steps, decimals, onChange, needsJava }: {
  label: string; value: number; unit: string; steps: number[]; decimals: number;
  onChange: (v: number) => void; needsJava: boolean;
}) {
  return (
    <div style={{ background: '#18181b', border: `1px solid ${value !== 0 ? '#92400e' : '#27272a'}`, borderRadius: 12, padding: '14px 16px', transition: 'border-color 0.3s' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 32, fontWeight: 900, color: value !== 0 ? '#f59e0b' : '#52525b', marginBottom: 10 }}>
        {value > 0 ? '+' : ''}{value.toFixed(decimals)}
        <span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>{unit}</span>
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {steps.map(step => (
          <button key={step} onClick={() => onChange(Math.round((value + step) * 100) / 100)} style={{ background: '#27272a', color: '#f4f4f5', border: '1px solid #3f3f46', borderRadius: 6, padding: '5px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            {step > 0 ? `+${step}` : step}
          </button>
        ))}
        <button onClick={() => onChange(0)} style={{ background: value !== 0 ? '#7f1d1d' : '#27272a', color: value !== 0 ? '#fca5a5' : '#52525b', border: '1px solid #3f3f46', borderRadius: 6, padding: '5px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', marginLeft: 2 }}>
          RESET
        </button>
      </div>
      {needsJava && (
        <div style={{ fontSize: 10, color: '#52525b', marginTop: 8 }}>
          ⚠ Needs Java subscriber in RobotContainer to apply on robot
        </div>
      )}
    </div>
  );
}

function PitDashboard({ ntData, isLive }: { ntData: NTData; isLive: boolean }) {
  const [scenario, setScenario] = useState(0);
  const live = isLive;

  const canFaultStr = live ? ntData.canFaultSummary : (PIT_SCENARIOS[scenario].can ?? 'OK');
  const cmdStr      = live ? ntData.sluggishCommand  : (PIT_SCENARIOS[scenario].cmd  ?? 'OK');
  const connected   = live ? true : PIT_SCENARIOS[scenario].connected;
  const canOK       = canFaultStr === 'OK';
  const cmdOK       = cmdStr === 'OK' || cmdStr.startsWith('OK:');

  const historyRef = useRef<Array<{ msg: string; time: string }>>([]);
  const [, tick] = useState(0);

  useEffect(() => {
    if (live && cmdStr && !cmdOK && !cmdStr.startsWith('Waiting') && !cmdStr.startsWith('Tracking')) {
      historyRef.current = [{ msg: cmdStr, time: new Date().toLocaleTimeString() }, ...historyRef.current].slice(0, 30);
      tick(n => n + 1);
    }
  }, [cmdStr, live, cmdOK]);

  const angles = useMemo(() =>
    MODULES.map(m => ({
      ...m,
      actual: m.base + (Math.random() - 0.5) * 3 + (!live && scenario === 1 && m.name === 'BR' ? -18 : 0),
    })), [scenario, live]);

  return (
    <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {!live && <SimBar labels={['All systems go', 'CAN fault', 'Sluggish command', 'Disconnected']} active={scenario} onChange={setScenario} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        <div style={{ background: !connected ? '#18181b' : canOK ? '#052e16' : '#1a0a0a', border: `1px solid ${!connected ? '#27272a' : canOK ? '#065f46' : '#7f1d1d'}`, borderRadius: 14, padding: '20px 22px', transition: 'all 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: !connected ? '#52525b' : canOK ? '#10b981' : '#ef4444', boxShadow: connected ? `0 0 8px ${canOK ? '#10b98180' : '#ef444480'}` : 'none' }} />
            CAN bus status
          </div>
          <div style={{ fontSize: canOK ? 40 : 17, fontWeight: 900, color: !connected ? '#52525b' : canOK ? '#10b981' : '#ef4444', lineHeight: 1.2, wordBreak: 'break-word' }}>
            {!connected ? '—' : canFaultStr}
          </div>
          <div style={{ fontSize: 11, color: '#52525b', marginTop: 10 }}>
            {!connected ? 'Waiting for connection' : canOK ? 'All 9 nodes healthy' : 'Check wiring immediately'}
          </div>
        </div>

        <div style={{ background: !connected ? '#18181b' : cmdOK ? '#052e16' : '#1c1400', border: `1px solid ${!connected ? '#27272a' : cmdOK ? '#065f46' : '#92400e'}`, borderRadius: 14, padding: '20px 22px', transition: 'all 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 14 }}>
            Action profiler · {live ? 'live' : 'mock'}
          </div>
          <div style={{ fontSize: 19, fontWeight: 800, color: !connected ? '#52525b' : cmdOK ? '#10b981' : '#f59e0b', lineHeight: 1.3, wordBreak: 'break-word' }}>
            {!connected ? '—' : cmdStr}
          </div>
          <div style={{ fontSize: 11, color: '#52525b', marginTop: 10 }}>Threshold 1.5s · shooter spin-up</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 10, alignItems: 'start' }}>
        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 14, padding: '18px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 3 }}>Swerve modules</div>
          <div style={{ fontSize: 10, color: '#52525b', marginBottom: 14 }}>Teal = target · dashed = actual</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            {angles.map(m => <SwerveModule key={m.name} name={m.name} targetAngle={m.base} actualAngle={m.actual} fault={!live && scenario === 1 && m.name === 'BR'} />)}
          </div>
        </div>

        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 14, padding: '18px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Command history</div>
              <div style={{ fontSize: 10, color: '#52525b', marginTop: 3 }}>Post-match profiler log · this session</div>
            </div>
            {historyRef.current.length > 0 && (
              <button onClick={() => { historyRef.current = []; tick(n => n + 1); }} style={{ background: 'transparent', color: '#52525b', border: '1px solid #27272a', borderRadius: 6, padding: '3px 8px', fontSize: 10, cursor: 'pointer', fontFamily: 'inherit' }}>Clear</button>
            )}
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {historyRef.current.length === 0 ? (
              <div style={{ fontSize: 12, color: '#52525b', textAlign: 'center', padding: '24px 0' }}>
                {live ? 'No sluggish commands this session ✓' : 'Connect robot to track command history'}
              </div>
            ) : (
              historyRef.current.map((e, i) => (
                <div key={i} style={{ background: '#1c1400', border: '1px solid #92400e', borderRadius: 8, padding: '8px 12px' }}>
                  <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600 }}>⚠ {e.msg}</div>
                  <div style={{ fontSize: 10, color: '#52525b', marginTop: 2 }}>{e.time}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>
          Device health · {live ? 'live NT4' : 'simulated'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
          {DEVICES.map(d => {
            const ok = !connected ? false : live ? (ntData.canNodeStatus[d.key] ?? true) : (scenario !== 1 || d.key !== 'Node_19_ShooterL');
            return (
              <div key={d.id} style={{ background: '#18181b', border: `1px solid ${!connected ? '#27272a' : ok ? '#27272a' : '#7f1d1d'}`, borderRadius: 10, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'border-color 0.3s' }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: !connected ? '#52525b' : ok ? '#f4f4f5' : '#fca5a5' }}>{d.name}</div>
                  <div style={{ fontSize: 10, color: '#52525b' }}>ID {d.id}</div>
                </div>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: !connected ? '#27272a' : ok ? '#10b981' : '#ef4444', boxShadow: connected && !ok ? '0 0 6px #ef444480' : 'none' }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DriverDashboard({ ntData, isLive, publishRPMTrim, publishAngleTrim }: {
  ntData: NTData;
  isLive: boolean;
  publishRPMTrim: (v: number) => void;
  publishAngleTrim: (v: number) => void;
}) {
  const [scenario, setScenario] = useState(0);
  const [rpmTrim, setRpmTrim] = useState(0);
  const [angleTrim, setAngleTrim] = useState(0);

  const live = isLive;
  const mock = DRIVER_SCENARIOS[scenario];

  const flywheelReady = live ? ntData.flywheelReady  : mock.flywheelReady;
  const hoodReady     = live ? ntData.hoodReady      : mock.hoodReady;
  const turretReady   = live ? ntData.turretReady    : mock.turretReady;
  const currentRPM    = live ? ntData.currentRPM     : mock.currentRPM;
  const goalRPM       = live ? ntData.goalRPM        : mock.goalRPM;
  const goalAngle     = live ? ntData.goalAngle      : mock.goalAngle;
  const autoSelected  = live ? ntData.autoSelected   : 'Blue 3-Ball Auto';
  const poseX         = live ? ntData.robotPoseX     : mock.poseX;
  const poseY         = live ? ntData.robotPoseY     : mock.poseY;
  const poseYaw       = live ? ntData.robotPoseYaw   : mock.poseYaw;
  const visionLocked  = live ? ntData.visionLocked   : mock.visionLocked;
  const tagId         = live ? ntData.detectedTagId  : mock.tagId;
  const turretAngle   = live ? ntData.turretAngleDeg : mock.turretAngleDeg;

  const allReady = flywheelReady && hoodReady && turretReady;
  const rpmPct   = goalRPM > 0 ? Math.min(100, Math.round((currentRPM / (goalRPM + rpmTrim)) * 100)) : 0;

  const handleRPMTrim = (v: number) => { setRpmTrim(v); publishRPMTrim(v); };
  const handleAngleTrim = (v: number) => { setAngleTrim(Math.round(v * 10) / 10); publishAngleTrim(Math.round(v * 10) / 10); };

  return (
    <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {!live && <SimBar labels={['Spooling up', 'System ready', 'Vision lock', 'Ready to shoot']} active={scenario} onChange={setScenario} />}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '14px 18px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 6 }}>Auto selected</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#f4f4f5' }}>{autoSelected}</div>
        </div>
        <div style={{ background: allReady ? '#052e16' : '#18181b', border: `3px solid ${allReady ? '#10b981' : '#27272a'}`, borderRadius: 14, padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.3s' }}>
          <div style={{ fontSize: 38, fontWeight: 900, color: allReady ? '#10b981' : '#52525b', textAlign: 'center' }}>
            {allReady ? 'CLEAR TO SHOOT' : 'NOT READY'}
          </div>
        </div>
      </div>

      <FieldView poseX={poseX} poseY={poseY} poseYaw={poseYaw} turretAngleDeg={turretAngle} visionLocked={visionLocked} tagId={tagId} />

      <div style={{ display: 'flex', gap: 10 }}>
        <ReadyFlag label="Flywheel" ready={flywheelReady} disabled={false} />
        <ReadyFlag label="Hood"     ready={hoodReady}     disabled={false} />
        <ReadyFlag label="Turret"   ready={turretReady}   disabled={false} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
        <div style={{ background: '#18181b', border: `1px solid ${flywheelReady ? '#065f46' : '#27272a'}`, borderRadius: 12, padding: '14px 18px', transition: 'border-color 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>Flywheel RPM</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
            <span style={{ fontSize: 34, fontWeight: 900, color: flywheelReady ? '#10b981' : '#52525b' }}>
              {Math.round(currentRPM).toLocaleString()}
            </span>
            <span style={{ fontSize: 13, color: '#52525b' }}>/ {Math.round(goalRPM + rpmTrim).toLocaleString()} RPM</span>
          </div>
          <div style={{ background: '#27272a', borderRadius: 4, height: 6, overflow: 'hidden' }}>
            <div style={{ width: `${rpmPct}%`, height: '100%', background: flywheelReady ? '#10b981' : '#f59e0b', borderRadius: 4, transition: 'width 0.2s, background 0.3s' }} />
          </div>
          <div style={{ fontSize: 10, color: '#52525b', marginTop: 5 }}>{rpmPct}% of target</div>
        </div>
        <div style={{ background: '#18181b', border: `1px solid ${hoodReady ? '#065f46' : '#27272a'}`, borderRadius: 12, padding: '14px 18px', transition: 'border-color 0.3s' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>Hood angle</div>
          <div style={{ fontSize: 34, fontWeight: 900, color: hoodReady ? '#10b981' : '#52525b' }}>
            {(goalAngle + angleTrim).toFixed(1)}
          </div>
          <div style={{ fontSize: 12, color: '#52525b' }}>degrees goal</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <TrimControl label="RPM trim" value={rpmTrim} unit="RPM" steps={[-100, -10, +10, +100]} decimals={0} onChange={handleRPMTrim} needsJava={true} />
        <TrimControl label="Angle trim" value={angleTrim} unit="deg" steps={[-2, -0.5, +0.5, +2]} decimals={1} onChange={handleAngleTrim} needsJava={true} />
      </div>
    </div>
  );
}

type View = 'pit' | 'driver';

export default function App() {
  const [view, setView] = useState<View>('pit');
  const { data: ntData, publishRPMTrim, publishAngleTrim } = useNetworkTables();
  
  // Connection is live if we're getting CAN data
  const isLive = Object.keys(ntData.canNodeStatus).length > 0;

  const allCANHealthy = isLive && Object.values(ntData.canNodeStatus).every(v => v);

  return (
    <div style={{ background: '#09090b', minHeight: '100vh', color: '#f4f4f5', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px', borderBottom: '1px solid #27272a', position: 'sticky', top: 0, background: '#09090b', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 16, fontWeight: 700 }}>Project Nexus</span>
          <span style={{ fontSize: 12, color: '#52525b' }}>Team 6560</span>
          {isLive && !allCANHealthy && (
            <span style={{ background: '#7f1d1d', color: '#fca5a5', fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 6 }}>CAN FAULT</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4, background: '#18181b', borderRadius: 10, padding: 4, border: '1px solid #27272a' }}>
          {(['pit', 'driver'] as View[]).map(v => (
            <button key={v} onClick={() => setView(v)} style={{ background: view === v ? '#27272a' : 'transparent', color: view === v ? '#f4f4f5' : '#71717a', border: 'none', borderRadius: 7, padding: '5px 16px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
              {v === 'pit' ? 'Pit' : 'Driver Station'}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#18181b', border: '1px solid #27272a', borderRadius: 8, padding: '6px 12px' }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', background: isLive ? '#10b981' : '#52525b', boxShadow: isLive ? '0 0 6px #10b98180' : 'none' }} />
          <span style={{ fontSize: 11, fontWeight: 600, color: isLive ? '#10b981' : '#71717a' }}>
            {isLive ? `Live · ${ROBOT_IP}` : `No signal · ${ROBOT_IP}`}
          </span>
        </div>
      </div>

      {view === 'pit'
        ? <PitDashboard ntData={ntData} isLive={isLive} />
        : <DriverDashboard ntData={ntData} isLive={isLive} publishRPMTrim={publishRPMTrim} publishAngleTrim={publishAngleTrim} />}
    </div>
  );
}