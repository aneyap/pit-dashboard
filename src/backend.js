const express = require('express');
const { NetworkTables } = require('node-ntcore');
const cors = require('cors');

const app = express();
app.use(cors());

const ROBOT_IP = '10.65.60.2';
let ntData = {
  connected: false,
  canFaultSummary: 'OK',
  sluggishCommand: 'OK',
  canNodeStatus: {},
  flywheelReady: false,
  hoodReady: false,
  turretReady: false,
  currentRPM: 0,
  goalRPM: 0,
  goalAngle: 0,
  turretAngleDeg: 0,
  autoSelected: 'None',
  robotPoseX: 0,
  robotPoseY: 0,
  robotPoseYaw: 0,
  visionLocked: false,
  detectedTagId: -1,
};

const CAN_NODES = [
  { key: 'Node_21_Hood',         id: 21 },
  { key: 'Node_17_Turret',       id: 17 },
  { key: 'Node_19_ShooterL',     id: 19 },
  { key: 'Node_20_ShooterR',     id: 20 },
  { key: 'Node_24_IntakeL',      id: 24 },
  { key: 'Node_25_IntakeR',      id: 25 },
  { key: 'Node_14_FeederPan',    id: 14 },
  { key: 'Node_23_FeederPusher', id: 23 },
  { key: 'Node_15_FeederFloor',  id: 15 },
];

async function initNT() {
  try {
    console.log(`🚀 Connecting to ${ROBOT_IP}...`);
    const nt = NetworkTables.getInstanceByURI(ROBOT_IP);

    console.log('✅ NT4 Connected');

    // CAN alerts
    nt.getEntry('/AdvantageKit/RealOutputs/PitApp/Alerts/CAN_Fault').subscribe((v) => {
      if (v !== null) {
        ntData.canFaultSummary = v;
        ntData.connected = true;
        console.log('✅ CAN_Fault:', v);
      }
    });

    nt.getEntry('/AdvantageKit/RealOutputs/PitApp/Alerts/SluggishCommand').subscribe((v) => {
      if (v !== null) {
        ntData.sluggishCommand = v;
        console.log('✅ SluggishCommand:', v);
      }
    });

    // Individual CAN nodes
    CAN_NODES.forEach(({ key }) => {
      nt.getEntry(`/AdvantageKit/RealOutputs/PitApp/CAN/${key}`).subscribe((v) => {
        if (v !== null) {
          ntData.canNodeStatus[key] = v;
          ntData.connected = true;
          console.log(`✅ ${key}:`, v);
        }
      });
    });

    // Shooter
    nt.getEntry('/AdvantageKit/RealOutputs/Shooter/AtTarget').subscribe((v) => {
      if (v !== null) {
        ntData.flywheelReady = v;
        console.log('✅ Shooter/AtTarget:', v);
      }
    });

    nt.getEntry('/AdvantageKit/RealOutputs/Shooter/CurrentRPM').subscribe((v) => {
      if (v !== null) {
        ntData.currentRPM = v;
        console.log('✅ Shooter/CurrentRPM:', v);
      }
    });

    nt.getEntry('/AdvantageKit/RealOutputs/Shooter/GoalRPM').subscribe((v) => {
      if (v !== null) {
        ntData.goalRPM = v;
        console.log('✅ Shooter/GoalRPM:', v);
      }
    });

    // Hood
    nt.getEntry('/AdvantageKit/RealOutputs/Hood/AtTarget').subscribe((v) => {
      if (v !== null) {
        ntData.hoodReady = v;
        console.log('✅ Hood/AtTarget:', v);
      }
    });

    nt.getEntry('/AdvantageKit/RealOutputs/Hood/TargetAngleDeg').subscribe((v) => {
      if (v !== null) {
        ntData.goalAngle = v;
        console.log('✅ Hood/TargetAngleDeg:', v);
      }
    });

    // Turret
    nt.getEntry('/AdvantageKit/RealOutputs/Turret/AtTarget').subscribe((v) => {
      if (v !== null) {
        ntData.turretReady = v;
        console.log('✅ Turret/AtTarget:', v);
      }
    });

    nt.getEntry('/AdvantageKit/RealOutputs/Turret/CurrentAngleDegrees').subscribe((v) => {
      if (v !== null) {
        ntData.turretAngleDeg = v;
        console.log('✅ Turret/CurrentAngleDegrees:', v);
      }
    });

    // Auto
    nt.getEntry('/SmartDashboard/Auto Chooser/active').subscribe((v) => {
      if (v !== null) {
        ntData.autoSelected = v;
        console.log('✅ Auto Chooser:', v);
      }
    });

    // Limelight
    nt.getEntry('/limelight-br/botpose_wpiblue').subscribe((v) => {
      if (v !== null && Array.isArray(v) && v.length >= 6) {
        ntData.robotPoseX = v[0];
        ntData.robotPoseY = v[1];
        ntData.robotPoseYaw = v[5];
        console.log('✅ Limelight/botpose:', v);
      }
    });

    nt.getEntry('/limelight-br/tv').subscribe((v) => {
      if (v !== null) {
        ntData.visionLocked = v === 1;
        console.log('✅ Limelight/tv:', v);
      }
    });

    nt.getEntry('/limelight-br/tid').subscribe((v) => {
      if (v !== null) {
        ntData.detectedTagId = Math.round(v);
        console.log('✅ Limelight/tid:', v);
      }
    });

  } catch (e) {
    console.error('❌ NT4 connection failed:', e);
    ntData.connected = false;
  }
}

// HTTP endpoints
app.get('/api/data', (req, res) => {
  res.json(ntData);
});

app.post('/api/trim/rpm', express.json(), (req, res) => {
  console.log('📤 RPM Trim:', req.body.value);
  res.json({ ok: true });
});

app.post('/api/trim/angle', express.json(), (req, res) => {
  console.log('📤 Angle Trim:', req.body.value);
  res.json({ ok: true });
});

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`\n🌐 Backend running on http://localhost:${PORT}`);
  console.log(`📡 Fetching data from NT4...\n`);
  initNT();
});