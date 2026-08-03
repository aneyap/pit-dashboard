# Charging Pit Dashboard

A three-column FRC pit interface for Team 6560. The primary view combines live
robot health, Team 6560's Nexus schedule, battery rotation, and a persistent
pre-match checklist. Analysis / Replay remains a separate view.

## Implementation plan and architecture

### 1. Backend telemetry first

1. Start one NT4 client with Team 6560 discovery, Driver Station discovery, the
   robot mDNS hostname, and `10.65.60.2` as the explicit competition-network
   fallback.
2. Read the dashboard's existing `AdvantageKit/RealOutputs` values plus
   SmartDashboard and Limelight topics into a locked normalized snapshot.
3. Include connection freshness, monotonic snapshot sequence, timestamps,
   per-device CAN state, CAN utilization, error rate, TX count, and bus load.
4. Push new snapshots at 10 Hz over `/ws/telemetry`; retain `/api/data` as a
   low-rate browser fallback and `/api/health` for bridge diagnostics.
5. Reconnect automatically in the browser with exponential backoff and resume
   HTTP polling whenever WebSocket transport is unavailable.
6. Keep trim publishing and the Nexus credential proxy server-side.

The main AdvantageKit topic families are:

- `/AdvantageKit/RealOutputs/PitApp/Alerts/CAN_Fault`
- `/AdvantageKit/RealOutputs/PitApp/CAN/<device>` (the robot-side
  `PitApp/CAN/` prefix)
- `/AdvantageKit/RealOutputs/PitApp/CAN/{Utilization,ErrorRate,TxCount,BusLoad}`
- `/AdvantageKit/RealOutputs/Shooter/{AtTarget,CurrentRPM,GoalRPM}`
- `/AdvantageKit/RealOutputs/Hood/{AtTarget,TargetAngleDeg}`

CAN summary values also accept `/AdvantageKit/RealOutputs/CAN/*` and
`/SmartDashboard/CAN*` fallbacks, so the robot project can publish them in any
of those established locations. The device inventory subscribes to all 23
boolean `PitApp/CAN/*` topics: eleven superstructure motors/encoders and twelve
YAGSL drive, steer, and absolute-encoder statuses across the four Swerve modules.
Missing, null, stale, and disconnected device values are always treated as offline.

### 2. React and Tailwind UI

1. `App.tsx` owns the header, live clock, transport status, and the existing
   Pit / History / Analysis-Replay routing.
2. The Pit view uses a Tailwind arbitrary three-column grid:
   robot telemetry, match schedule, and pre-match checklist.
3. `TelemetryPanel.tsx` derives overall health from the real NT4 connection,
   stale state, CAN alert, and node statuses. It renders the two-column device
   inventory and four-value network summary.
4. `PitBeaconPanel.tsx` provides a shared Nexus/checklist state provider to the
   center and right columns. Only Team 6560 matches are retained; checklist,
   history, and battery cursor continue to persist in local storage.
5. Preview schedule data keeps the layout useful before an event key is entered.
   It is replaced automatically by live Nexus data.
6. The log browser, charts, CAN timeline, and field Replay continue to render
   through the Analysis / Replay tab using the same 23-device inventory.

Brand colors and the requested font stacks live in `tailwind.config.js` and
`src/index.css`. The named team fonts are used when installed on the pit
computer, with system fallbacks for development.

## Configuration

The robot address defaults to `10.65.60.2` and the team to `6560`. Override them
with `ROBOT_IP` and `TEAM_NUMBER`. The frontend bridge URL defaults to
`http://localhost:3002`; override it with `REACT_APP_TELEMETRY_URL`.

## Run locally

Install the frontend and bridge dependencies:

```sh
npm install
python3 -m pip install -r requirements.txt
```

Start both processes with:

```sh
./restart.sh
```

Or run them separately:

```sh
python3 backend.py
npm start
```

## Nexus integration

The schedule and checklist follow Team 6560's upcoming matches in FRC Nexus.
It automatically creates a match checklist, rotates the assigned battery, and
records submitted checklists in the History tab. Workflow state persists in
browser local storage.

The backend loads the Nexus API key from the root `.env` using
`python-dotenv`. Create that ignored file locally (or set the environment
variable in the process that starts the backend):

```sh
NEXUS_API_KEY="your-key-from-frc.nexus"
```

The React app only calls the Python bridge's `/api/nexus/*` routes. The bridge
adds the required `Nexus-Api-Key` header to requests sent to FRC Nexus, so the
credential stays server-side and the browser does not make a cross-origin
request to Nexus.

Configure a non-default Python bridge address with
`REACT_APP_TELEMETRY_URL`; do not point this variable at `frc.nexus`. The event
key can be searched in the Pit panel or supplied as
`REACT_APP_NEXUS_EVENT_KEY`. The team defaults to 6560 and can be overridden
with `REACT_APP_NEXUS_TEAM_NUMBER`. The bridge refreshes the selected event and
pushes schedule revisions over `/ws/nexus`. Selecting a different valid event
clears checklist history in both browser and backend storage; the History tab
also provides a manual Clear History action. Nexus credentials remain server-side.

## Verification

```sh
npm run build
npm test -- --watchAll=false
```
