import { useState, useEffect, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';

const CAN_NODES = [
  'Node_21_Hood', 'Node_22_HoodEnc', 'Node_17_Turret', 'Node_18_TurretEnc',
  'Node_19_ShooterL', 'Node_20_ShooterR',
  'Node_24_IntakeL', 'Node_25_IntakeR', 'Node_14_FeederPan',
  'Node_23_FeederPusher', 'Node_15_FeederFloor',
  'Swerve_FL_Drive', 'Swerve_FL_Steer', 'Swerve_FL_Encoder',
  'Swerve_FR_Drive', 'Swerve_FR_Steer', 'Swerve_FR_Encoder',
  'Swerve_BL_Drive', 'Swerve_BL_Steer', 'Swerve_BL_Encoder',
  'Swerve_BR_Drive', 'Swerve_BR_Steer', 'Swerve_BR_Encoder',
];

const DEVICE_NAMES: Record<string, string> = {
  'Node_21_Hood': 'Hood Motor',
  'Node_22_HoodEnc': 'Hood Absolute Encoder',
  'Node_17_Turret': 'Turret Motor',
  'Node_18_TurretEnc': 'Turret Absolute Encoder',
  'Node_19_ShooterL': 'Shooter Left Flywheel',
  'Node_20_ShooterR': 'Shooter Right Flywheel',
  'Node_24_IntakeL': 'Intake Left Motor',
  'Node_25_IntakeR': 'Intake Right Motor',
  'Node_14_FeederPan': 'Feeder Pan',
  'Node_23_FeederPusher': 'Feeder Push',
  'Node_15_FeederFloor': 'Feeder Floor',
  'Swerve_FL_Drive': 'Front Left Drive',
  'Swerve_FL_Steer': 'Front Left Steer',
  'Swerve_FL_Encoder': 'Front Left Encoder',
  'Swerve_FR_Drive': 'Front Right Drive',
  'Swerve_FR_Steer': 'Front Right Steer',
  'Swerve_FR_Encoder': 'Front Right Encoder',
  'Swerve_BL_Drive': 'Back Left Drive',
  'Swerve_BL_Steer': 'Back Left Steer',
  'Swerve_BL_Encoder': 'Back Left Encoder',
  'Swerve_BR_Drive': 'Back Right Drive',
  'Swerve_BR_Steer': 'Back Right Steer',
  'Swerve_BR_Encoder': 'Back Right Encoder',
};

const FIELD_W = 16.54;
const FIELD_H = 8.07;
const SVG_W = 420;
const scale = SVG_W / FIELD_W;
const SVG_H = FIELD_H * scale;
const toSVG = (mx: number, my: number): [number, number] => [mx * scale, SVG_H - my * scale];

const BACKEND = 'https://pit-backend-6560.loca.lt';
const LOCAL_TUNNEL_HEADERS = { 'Bypass-Tunnel-Reminder': 'true' };

export interface NexusMatchData {
  event: Record<string, unknown>;
  matches: Array<Record<string, unknown>>;
  schedule: Array<Record<string, unknown>>;
  videos: unknown[];
  eventChanged?: boolean;
}

export async function fetchEventMatches(
  eventKey: string,
  teamNumber: string | number,
): Promise<NexusMatchData> {
  const response = await fetch(`${BACKEND}/api/nexus/event`, {
    method: 'POST',
    headers: { ...LOCAL_TUNNEL_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event_key: eventKey.trim(),
      team_number: teamNumber,
    }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body?.error || `Nexus request failed with status ${response.status}`);
  }
  return body as NexusMatchData;
}

interface LogSummary {
  loaded: boolean;
  filename?: string;
  duration?: number;
  topics?: string[];
  records_count?: number;
}

export default function AnalysisDashboard() {
  const [summary, setSummary] = useState<LogSummary>({ loaded: false });
  const [subTab, setSubTab] = useState<'overview' | 'can' | 'performance' | 'field' | 'browser'>('overview');
  const [uploading, setUploading] = useState(false);
  const [rpmData, setRpmData] = useState<any[]>([]);
  const [canData, setCanData] = useState<Record<string, any[]>>({});
  const [commandData, setCommandData] = useState<any[]>([]);
  const [poseData, setPoseData] = useState<any[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [topicSearch, setTopicSearch] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [topicData, setTopicData] = useState<any[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const playRef = useRef<any>(null);

  useEffect(() => {
    fetch(`${BACKEND}/api/log-data`, { headers: LOCAL_TUNNEL_HEADERS })
      .then(r => r.json())
      .then(d => { if (d.loaded) { setSummary(d); loadSummary(); } })
      .catch(() => {});
  }, []);

  const loadSummary = async () => {
    try {
      const res = await fetch(`${BACKEND}/api/log-summary`, { headers: LOCAL_TUNNEL_HEADERS });
      const d = await res.json();
      if (!d.loaded) return;
      setRpmData((d.rpm_history || []).map((r: any) => ({ time: r.timestamp, rpm: r.value })));
      setCanData(d.can_nodes || {});
      setCommandData((d.command_alerts || []).map((r: any) => ({ time: r.timestamp, message: r.value })));
      setPoseData((d.pose_history || []).map((r: any) => ({
        time: r.timestamp,
        x: Array.isArray(r.value) ? r.value[0] : 0,
        y: Array.isArray(r.value) ? r.value[1] : 0,
        yaw: Array.isArray(r.value) ? r.value[5] : 0,
      })));
    } catch (e) {}
  };

  const handleUpload = async (file: File) => {
    if (!file.name.endsWith('.wpilog')) { alert('Upload a .wpilog file'); return; }
    setUploading(true);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(`${BACKEND}/api/upload-log`, {
        method: 'POST',
        headers: LOCAL_TUNNEL_HEADERS,
        body: form,
      });
      const d = await res.json();
      if (d.ok) {
        setSummary({ loaded: true, filename: d.filename, duration: d.duration, records_count: d.records });
        await loadSummary();
        const logRes = await fetch(`${BACKEND}/api/log-data`, { headers: LOCAL_TUNNEL_HEADERS });
        const logD = await logRes.json();
        setSummary(prev => ({ ...prev, topics: logD.topics }));
      } else {
        alert('Parse error: ' + d.error);
      }
    } catch (e) { alert('Upload failed — is backend running?'); }
    setUploading(false);
  };

  useEffect(() => {
    if (playing && summary.duration) {
      playRef.current = setInterval(() => {
        setCurrentTime(t => {
          if (t >= summary.duration!) { setPlaying(false); return summary.duration!; }
          return Math.round((t + 0.1) * 10) / 10;
        });
      }, 100);
    } else clearInterval(playRef.current);
    return () => clearInterval(playRef.current);
  }, [playing, summary.duration]);

  const currentPose = poseData.reduce((acc, p) => p.time <= currentTime ? p : acc, poseData[0] || null);
  const filteredTopics = (summary.topics || []).filter(t => t.toLowerCase().includes(topicSearch.toLowerCase()));

  const loadTopicData = async (topic: string) => {
    setSelectedTopic(topic);
    try {
      const res = await fetch(`${BACKEND}/api/log-topic?name=${encodeURIComponent(topic)}`, {
        headers: LOCAL_TUNNEL_HEADERS,
      });
      setTopicData(await res.json());
    } catch (e) {}
  };

  // ── Upload screen ──────────────────────────────────────────────────────────
  if (!summary.loaded) {
    return (
      <div style={{ padding: '32px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
        <div
          onDrop={e => { e.preventDefault(); e.dataTransfer.files[0] && handleUpload(e.dataTransfer.files[0]); }}
          onDragOver={e => e.preventDefault()}
          onClick={() => fileRef.current?.click()}
          style={{ border: '2px dashed #27272a', borderRadius: 20, padding: '60px 48px', textAlign: 'center', cursor: 'pointer', maxWidth: 480, width: '100%', background: '#18181b', transition: 'border-color 0.2s' }}
        >
          <div style={{ fontSize: 52, marginBottom: 16 }}>📂</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>
            {uploading ? 'Parsing log…' : 'Drop .wpilog file here'}
          </div>
          <div style={{ fontSize: 13, color: '#71717a', marginBottom: 16 }}>or click to browse</div>
          <div style={{ fontSize: 11, color: '#52525b' }}>
            AdvantageKit auto-saves logs to the RoboRIO at
            <span style={{ color: '#14b8a6' }}> /home/lvuser/logs/</span>
          </div>
          <input ref={fileRef} type="file" accept=".wpilog" style={{ display: 'none' }}
            onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])} />
        </div>
        <div style={{ fontSize: 11, color: '#52525b', textAlign: 'center', maxWidth: 400, lineHeight: 1.6 }}>
          Connect to the robot via USB cable, then copy .wpilog files to your laptop.
          Each match creates a new log file automatically.
        </div>
      </div>
    );
  }

  // ── Main analysis view ────────────────────────────────────────────────────
  return (
    <div style={{ padding: '16px 24px' }}>

      {/* File header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>📋 {summary.filename}</div>
          <div style={{ fontSize: 11, color: '#71717a', marginTop: 2 }}>
            {summary.records_count?.toLocaleString()} records · {summary.topics?.length} topics · {summary.duration?.toFixed(1)}s
          </div>
        </div>
        <button onClick={() => fileRef.current?.click()} style={{ background: '#27272a', color: '#f4f4f5', border: '1px solid #3f3f46', borderRadius: 8, padding: '6px 14px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>
          Load new log
        </button>
        <input ref={fileRef} type="file" accept=".wpilog" style={{ display: 'none' }}
          onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])} />
      </div>

      {/* Timeline scrubber */}
      <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <button onClick={() => setPlaying(!playing)} style={{ background: '#27272a', color: '#f4f4f5', border: 'none', borderRadius: 8, padding: '6px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>
            {playing ? '⏸ Pause' : '▶ Play'}
          </button>
          <button onClick={() => { setCurrentTime(0); setPlaying(false); }} style={{ background: 'transparent', color: '#71717a', border: '1px solid #27272a', borderRadius: 8, padding: '6px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
            ↩ Reset
          </button>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#14b8a6' }}>
            {currentTime.toFixed(1)}s
          </span>
          <span style={{ fontSize: 11, color: '#52525b' }}>/ {summary.duration?.toFixed(1)}s</span>
        </div>
        <input type="range" min={0} max={summary.duration || 0} step={0.1} value={currentTime}
          onChange={e => { setCurrentTime(parseFloat(e.target.value)); setPlaying(false); }}
          style={{ width: '100%', accentColor: '#14b8a6' }} />
      </div>

      {/* Sub tabs */}
      <div style={{ display: 'flex', gap: 4, background: '#18181b', borderRadius: 10, padding: 4, border: '1px solid #27272a', marginBottom: 14 }}>
        {[
          { key: 'overview', label: '📊 Overview' },
          { key: 'can', label: '🔌 CAN Timeline' },
          { key: 'performance', label: '⚡ Performance' },
          { key: 'field', label: '🗺 Field Replay' },
          { key: 'browser', label: '🔍 Data Browser' },
        ].map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key as any)} style={{ background: subTab === t.key ? '#27272a' : 'transparent', color: subTab === t.key ? '#f4f4f5' : '#71717a', border: 'none', borderRadius: 7, padding: '5px 14px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Overview ────────────────────────────────────────────────────────── */}
      {subTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            {[
              { label: 'Match Duration', value: `${summary.duration?.toFixed(1)}s`, color: '#14b8a6' },
              { label: 'Total Records', value: summary.records_count?.toLocaleString(), color: '#f4f4f5' },
              { label: 'Topics Logged', value: summary.topics?.length, color: '#f4f4f5' },
              { label: 'Command Alerts', value: commandData.length, color: commandData.length > 0 ? '#f59e0b' : '#10b981' },
            ].map(s => (
              <div key={s.label} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#71717a', marginBottom: 8 }}>{s.label}</div>
                <div style={{ fontSize: 32, fontWeight: 900, color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>

          {commandData.length > 0 && (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>⚠ Command Alerts This Match</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {commandData.map((c, i) => (
                  <div key={i} style={{ background: '#1c1400', border: '1px solid #92400e', borderRadius: 8, padding: '8px 12px', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600 }}>⚠ {c.message}</span>
                    <span style={{ fontSize: 11, color: '#52525b' }}>{c.time.toFixed(2)}s</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rpmData.length > 0 && (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Flywheel RPM — Full Match</div>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={rpmData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="time" stroke="#52525b" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#52525b" tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 8, fontSize: 11 }} />
                  <Line type="monotone" dataKey="rpm" stroke="#14b8a6" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* ── CAN Timeline ────────────────────────────────────────────────────── */}
      {subTab === 'can' && (
        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>CAN Device Connection Timeline</div>
          <div style={{ fontSize: 10, color: '#52525b', marginBottom: 20 }}>Green = online · Red = offline · White line = current scrubber position</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {CAN_NODES.map(node => {
              const records = canData[node] || [];
              const duration = summary.duration || 1;
              const hadFault = records.some((r: any) => !r.value);
              return (
                <div key={node} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 100, fontSize: 11, fontWeight: 600, color: hadFault ? '#fca5a5' : '#f4f4f5', textAlign: 'right', flexShrink: 0 }}>
                    {DEVICE_NAMES[node]}
                  </div>
                  <div style={{ flex: 1, height: 28, background: '#27272a', borderRadius: 6, position: 'relative', overflow: 'hidden' }}>
                    {records.length === 0 ? (
                      <div style={{ position: 'absolute', inset: 0, background: '#14532d', opacity: 0.8 }} />
                    ) : records.map((r: any, i: number) => {
                      const next = records[i + 1];
                      const start = (r.timestamp / duration) * 100;
                      const end = next ? (next.timestamp / duration) * 100 : 100;
                      return (
                        <div key={i} style={{ position: 'absolute', left: `${start}%`, width: `${end - start}%`, height: '100%', background: r.value ? '#14532d' : '#7f1d1d', opacity: 0.85 }} />
                      );
                    })}
                    <div style={{ position: 'absolute', left: `${(currentTime / duration) * 100}%`, top: 0, bottom: 0, width: 2, background: '#ffffff', zIndex: 10, opacity: 0.9 }} />
                  </div>
                  <div style={{ width: 16, flexShrink: 0, fontSize: 12 }}>
                    {hadFault ? '❌' : '✅'}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', marginLeft: 112, marginTop: 6 }}>
            {[0, 25, 50, 75, 100].map(pct => (
              <div key={pct} style={{ flex: 1, fontSize: 9, color: '#52525b', textAlign: 'center' }}>
                {((summary.duration || 0) * pct / 100).toFixed(0)}s
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Performance ─────────────────────────────────────────────────────── */}
      {subTab === 'performance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {commandData.length > 0 ? (
            <>
              <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Command Settle Times</div>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={commandData.map((c, i) => {
                    const match = String(c.message).match(/([\d.]+)\s*s/);
                    return { name: `Alert ${i + 1}`, settle: match ? parseFloat(match[1]) : 0, at: c.time.toFixed(1) };
                  })}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="name" stroke="#52525b" tick={{ fontSize: 10 }} />
                    <YAxis stroke="#52525b" tick={{ fontSize: 10 }} label={{ value: 'seconds', angle: -90, position: 'insideLeft', fill: '#52525b', fontSize: 10 }} />
                    <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 8, fontSize: 11 }}
                      formatter={(v: any, n: any, p: any) => [`${v}s at ${p.payload.at}s`, 'Settle time']} />
                    <Bar dataKey="settle" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>All Alerts</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
                  {commandData.map((c, i) => (
                    <div key={i} style={{ background: '#1c1400', border: '1px solid #92400e', borderRadius: 8, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600 }}>⚠ {c.message}</div>
                        <div style={{ fontSize: 10, color: '#52525b', marginTop: 3 }}>Match time: {c.time.toFixed(2)}s</div>
                      </div>
                      <button onClick={() => { setCurrentTime(c.time); setSubTab('can'); }}
                        style={{ background: '#27272a', color: '#f4f4f5', border: 'none', borderRadius: 6, padding: '4px 8px', fontSize: 10, cursor: 'pointer', fontFamily: 'inherit' }}>
                        View →
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '40px', textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>✅</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#10b981' }}>No sluggish commands this match</div>
              <div style={{ fontSize: 12, color: '#52525b', marginTop: 8 }}>All commands settled within 1.5s</div>
            </div>
          )}
          {rpmData.length > 0 && (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Flywheel RPM Over Match</div>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={rpmData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="time" stroke="#52525b" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#52525b" tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 8, fontSize: 11 }} />
                  <Line type="monotone" dataKey="rpm" stroke="#14b8a6" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* ── Field Replay ─────────────────────────────────────────────────────── */}
      {subTab === 'field' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '16px 20px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
              Field Position Replay · {currentTime.toFixed(1)}s
            </div>
            {poseData.length > 0 ? (
              <>
                <svg width={SVG_W} height={SVG_H} style={{ display: 'block', borderRadius: 8, overflow: 'hidden', maxWidth: '100%' }}>
                  <rect x={0} y={0} width={SVG_W} height={SVG_H} fill="#111" />
                  <rect x={0} y={0} width={SVG_W * 0.3} height={SVG_H} fill="#0d2137" />
                  <rect x={SVG_W * 0.7} y={0} width={SVG_W * 0.3} height={SVG_H} fill="#1f0a0a" />
                  <line x1={SVG_W / 2} y1={0} x2={SVG_W / 2} y2={SVG_H} stroke="#222" strokeWidth={1} strokeDasharray="4,4" />

                  {/* Path history */}
                  {poseData.filter(p => p.time <= currentTime).map((p, i, arr) => {
                    if (i === 0) return null;
                    const prev = arr[i - 1];
                    const [x1, y1] = toSVG(prev.x, prev.y);
                    const [x2, y2] = toSVG(p.x, p.y);
                    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#14b8a6" strokeWidth={1.5} opacity={0.35} />;
                  })}

                  {/* Robot */}
                  {currentPose && (() => {
                    const [rx, ry] = toSVG(currentPose.x, currentPose.y);
                    return (
                      <g transform={`translate(${rx},${ry}) rotate(${currentPose.yaw})`}>
                        <rect x={-9} y={-11} width={18} height={22} rx={3} fill="#3f3f46" stroke="#71717a" strokeWidth={1} />
                        <rect x={-4} y={-11} width={8} height={6} rx={1} fill="#14b8a6" />
                        <circle cx={0} cy={0} r={2} fill="#a1a1aa" />
                      </g>
                    );
                  })()}
                </svg>
                <div style={{ fontSize: 11, color: '#52525b', marginTop: 8, fontFamily: 'monospace' }}>
                  {currentPose ? `X: ${currentPose.x?.toFixed(3)}m  Y: ${currentPose.y?.toFixed(3)}m  Yaw: ${currentPose.yaw?.toFixed(2)}°` : 'No pose at this time'}
                </div>
              </>
            ) : (
              <div style={{ padding: '40px', textAlign: 'center', color: '#52525b' }}>
                No Limelight pose data found in this log file
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Data Browser ─────────────────────────────────────────────────────── */}
      {subTab === 'browser' && (
        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 12 }}>
          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '14px' }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>
              Topics ({filteredTopics.length})
            </div>
            <input
              value={topicSearch}
              onChange={e => setTopicSearch(e.target.value)}
              placeholder="Search topics..."
              style={{ width: '100%', background: '#09090b', border: '1px solid #27272a', borderRadius: 8, padding: '6px 10px', color: '#f4f4f5', fontSize: 11, marginBottom: 10, boxSizing: 'border-box', fontFamily: 'inherit' }}
            />
            <div style={{ maxHeight: 500, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {filteredTopics.map(topic => (
                <button
                  key={topic}
                  onClick={() => loadTopicData(topic)}
                  style={{ background: selectedTopic === topic ? '#27272a' : 'transparent', color: selectedTopic === topic ? '#f4f4f5' : '#71717a', border: 'none', borderRadius: 6, padding: '5px 8px', fontSize: 10, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', wordBreak: 'break-all' }}
                >
                  {topic}
                </button>
              ))}
            </div>
          </div>

          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 12, padding: '14px' }}>
            {selectedTopic ? (
              <>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, wordBreak: 'break-all' }}>{selectedTopic}</div>
                <div style={{ fontSize: 10, color: '#52525b', marginBottom: 12 }}>{topicData.length} records</div>

                {/* Chart if numeric */}
                {topicData.length > 0 && typeof topicData[0]?.value === 'number' && (
                  <div style={{ marginBottom: 12 }}>
                    <ResponsiveContainer width="100%" height={160}>
                      <LineChart data={topicData.map(r => ({ time: r.timestamp, value: r.value }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                        <XAxis dataKey="time" stroke="#52525b" tick={{ fontSize: 9 }} />
                        <YAxis stroke="#52525b" tick={{ fontSize: 9 }} />
                        <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #27272a', borderRadius: 8, fontSize: 10 }} />
                        <Line type="monotone" dataKey="value" stroke="#14b8a6" dot={false} strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div style={{ maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {topicData.map((r, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px', background: '#09090b', borderRadius: 6 }}>
                      <span style={{ fontSize: 10, color: '#52525b', flexShrink: 0, marginRight: 12 }}>{r.timestamp.toFixed(3)}s</span>
                      <span style={{ fontSize: 10, color: '#f4f4f5', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                        {typeof r.value === 'boolean' ? (r.value ? '✅ true' : '❌ false') :
                         Array.isArray(r.value) ? `[${r.value.slice(0, 6).join(', ')}${r.value.length > 6 ? '…' : ''}]` :
                         String(r.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ padding: '60px', textAlign: 'center', color: '#52525b' }}>
                Select a topic from the left to view its data
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
