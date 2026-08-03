import { NTData } from '../useNetworkTables';

interface CanDevice {
  name: string;
  path: string;
  canId?: number;
}

interface CanDeviceGroup {
  name: string;
  devices: CanDevice[];
}

export const CAN_SUBSYSTEMS: CanDeviceGroup[] = [
  {
    name: 'Hood',
    devices: [
      { name: 'Motor', canId: 21, path: 'PitApp/CAN/Node_21_Hood' },
      { name: 'Absolute Encoder', canId: 22, path: 'PitApp/CAN/Node_22_HoodEnc' },
    ],
  },
  {
    name: 'Turret',
    devices: [
      { name: 'Motor', canId: 17, path: 'PitApp/CAN/Node_17_Turret' },
      { name: 'Absolute Encoder', canId: 18, path: 'PitApp/CAN/Node_18_TurretEnc' },
    ],
  },
  {
    name: 'Shooter',
    devices: [
      { name: 'Left Flywheel', canId: 19, path: 'PitApp/CAN/Node_19_ShooterL' },
      { name: 'Right Flywheel', canId: 20, path: 'PitApp/CAN/Node_20_ShooterR' },
    ],
  },
  {
    name: 'Intake',
    devices: [
      { name: 'Left Motor', canId: 24, path: 'PitApp/CAN/Node_24_IntakeL' },
      { name: 'Right Motor', canId: 25, path: 'PitApp/CAN/Node_25_IntakeR' },
    ],
  },
  {
    name: 'Feeder',
    devices: [
      { name: 'Pan', canId: 14, path: 'PitApp/CAN/Node_14_FeederPan' },
      { name: 'Pusher', canId: 23, path: 'PitApp/CAN/Node_23_FeederPusher' },
      { name: 'Floor', canId: 15, path: 'PitApp/CAN/Node_15_FeederFloor' },
    ],
  },
];

export const SWERVE_MODULES: CanDeviceGroup[] = [
  {
    name: 'Front Left',
    devices: [
      { name: 'Drive Motor', path: 'PitApp/CAN/Swerve_FL_Drive' },
      { name: 'Steer Motor', path: 'PitApp/CAN/Swerve_FL_Steer' },
      { name: 'Absolute Encoder', path: 'PitApp/CAN/Swerve_FL_Encoder' },
    ],
  },
  {
    name: 'Front Right',
    devices: [
      { name: 'Drive Motor', path: 'PitApp/CAN/Swerve_FR_Drive' },
      { name: 'Steer Motor', path: 'PitApp/CAN/Swerve_FR_Steer' },
      { name: 'Absolute Encoder', path: 'PitApp/CAN/Swerve_FR_Encoder' },
    ],
  },
  {
    name: 'Back Left',
    devices: [
      { name: 'Drive Motor', path: 'PitApp/CAN/Swerve_BL_Drive' },
      { name: 'Steer Motor', path: 'PitApp/CAN/Swerve_BL_Steer' },
      { name: 'Absolute Encoder', path: 'PitApp/CAN/Swerve_BL_Encoder' },
    ],
  },
  {
    name: 'Back Right',
    devices: [
      { name: 'Drive Motor', path: 'PitApp/CAN/Swerve_BR_Drive' },
      { name: 'Steer Motor', path: 'PitApp/CAN/Swerve_BR_Steer' },
      { name: 'Absolute Encoder', path: 'PitApp/CAN/Swerve_BR_Encoder' },
    ],
  },
];

export const CAN_DEVICES = [...CAN_SUBSYSTEMS, ...SWERVE_MODULES].flatMap(
  (subsystem) => subsystem.devices,
);

function canonicalCanPath(path: string) {
  const normalized = path.replace(/^\/+|\/+$/g, '');
  const marker = 'PitApp/CAN/';
  const markerIndex = normalized.indexOf(marker);
  return markerIndex >= 0 ? normalized.slice(markerIndex) : `${marker}${normalized}`;
}

export function canDeviceIsOnline(data: NTData, expectedPath: string) {
  if (!data.connected || data.stale) return false;
  const canonicalExpectedPath = canonicalCanPath(expectedPath);
  const match = Object.entries(data.canNodeStatus).find(
    ([incomingPath]) => canonicalCanPath(incomingPath) === canonicalExpectedPath,
  );
  return match?.[1] === true;
}

function number(value: number, digits = 0) {
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: digits })
    : '—';
}

export function robotIsHealthy(data: NTData) {
  return (
    data.connected &&
    !data.stale &&
    data.canFaultSummary.toUpperCase() === 'OK' &&
    CAN_DEVICES.every((device) => canDeviceIsOnline(data, device.path))
  );
}

export default function TelemetryPanel({ data }: { data: NTData }) {
  const healthy = robotIsHealthy(data);
  const waiting = !data.connected;
  const onlineDeviceCount = CAN_DEVICES.filter((device) =>
    canDeviceIsOnline(data, device.path),
  ).length;

  const stats = [
    { label: 'UTILIZATION', value: `${number(data.canUtilization, 1)}%` },
    { label: 'ERROR RATE', value: number(data.canErrorRate, 2) },
    { label: 'TX COUNT', value: number(data.canTxCount) },
    { label: 'BUS LOAD', value: `${number(data.canBusLoad, 1)}%` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <article
        className={`rounded-xl border p-5 ${
          healthy
            ? 'border-emerald-500/35 bg-emerald-500/[.06]'
            : waiting
              ? 'border-pit-line bg-pit-panel'
              : 'border-red-500/35 bg-red-500/[.06]'
        }`}
      >
        <div className="flex items-center gap-4">
          <span
            className={`grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 text-3xl ${
              healthy
                ? 'border-emerald-400 bg-emerald-400/10 text-emerald-400'
                : waiting
                  ? 'border-slate-600 text-slate-500'
                  : 'border-red-400 bg-red-400/10 text-red-400'
            }`}
            aria-hidden="true"
          >
            {healthy ? '✓' : waiting ? '…' : '×'}
          </span>
          <div>
            <p className="m-0 font-headline text-[1.65rem] tracking-wide text-white">
              STATUS: {healthy ? 'GOOD' : waiting ? 'WAITING' : 'ATTENTION'}
            </p>
            <p className="m-0 mt-1 font-body text-xs text-slate-400">
              {healthy
                ? 'All systems nominal'
                : waiting
                  ? 'Waiting for live robot telemetry'
                  : data.canFaultSummary === 'OK'
                    ? 'One or more CAN devices are offline'
                    : data.canFaultSummary}
            </p>
          </div>
        </div>
      </article>

      <article className="rounded-xl border border-pit-line bg-pit-panel p-4">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <p className="m-0 font-headline text-lg tracking-wide text-white">DETAILED CAN DEVICE INVENTORY</p>
            <p className="m-0 mt-1 font-subhead text-xs text-slate-500">Live status by device group</p>
          </div>
          <span className="font-body text-[10px] uppercase tracking-[.16em] text-slate-500">
            {onlineDeviceCount}/{CAN_DEVICES.length} live
          </span>
        </div>
        <p className="mb-2 mt-0 font-body text-[9px] uppercase tracking-[.16em] text-slate-500">
          Superstructure
        </p>
        <div className="grid grid-cols-2 gap-2">
          {CAN_SUBSYSTEMS.map((subsystem) => (
            <CanDeviceCard data={data} group={subsystem} key={subsystem.name} />
          ))}
        </div>

        <div className="mb-2 mt-4 flex items-center justify-between border-t border-pit-line/70 pt-4">
          <p className="m-0 font-headline text-base tracking-wide text-white">SWERVE DRIVE</p>
          <span className="font-body text-[8px] uppercase tracking-[.16em] text-slate-600">YAGSL</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {SWERVE_MODULES.map((module) => (
            <CanDeviceCard data={data} group={module} key={module.name} />
          ))}
        </div>
      </article>

      <article className="rounded-xl border border-pit-line bg-pit-panel px-2 py-4">
        <p className="mb-3 ml-2 mt-0 font-headline text-lg tracking-wide text-white">NETWORK SUMMARY</p>
        <div className="grid grid-cols-4 divide-x divide-pit-line">
          {stats.map((stat) => (
            <div className="min-w-0 px-2 text-center" key={stat.label}>
              <p className="m-0 truncate font-body text-[8px] tracking-[.12em] text-slate-500">{stat.label}</p>
              <p className="m-0 mt-2 truncate font-headline text-xl text-pit-cyan">{data.connected ? stat.value : '—'}</p>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function CanDeviceCard({ data, group }: { data: NTData; group: CanDeviceGroup }) {
  return (
    <section className="rounded-lg border border-pit-line/80 bg-pit-black/70 p-3">
      <h2 className="m-0 mb-2 font-headline text-sm tracking-wide text-white">{group.name}</h2>
      <div className="space-y-2">
        {group.devices.map((device) => {
          const online = canDeviceIsOnline(data, device.path);
          return (
            <div className="flex min-w-0 items-center gap-2" key={device.path}>
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  online
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.8)]'
                    : 'bg-red-500'
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate font-body text-[11px] text-slate-100">{device.name}</p>
                <p className="m-0 mt-0.5 truncate font-body text-[9px] text-slate-600">
                  {device.canId === undefined ? 'YAGSL CAN device' : `CAN ID ${device.canId}`}
                </p>
              </div>
              <span className={`font-body text-[9px] ${online ? 'text-emerald-400' : 'text-red-400'}`}>
                {online ? 'Online' : 'Offline'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
