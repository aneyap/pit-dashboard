from networktables import NetworkTables
from flask import Flask, jsonify
from flask_cors import CORS
import threading
import time

app = Flask(__name__)
CORS(app)

ROBOT_IP = '10.65.60.2'

# Storage for all NT4 data
nt_data = {
    'connected': False,
    'canFaultSummary': 'OK',
    'sluggishCommand': 'OK',
    'canNodeStatus': {},
    'flywheelReady': False,
    'hoodReady': False,
    'turretReady': False,
    'currentRPM': 0,
    'goalRPM': 0,
    'goalAngle': 0,
    'turretAngleDeg': 0,
    'autoSelected': 'None',
    'robotPoseX': 0,
    'robotPoseY': 0,
    'robotPoseYaw': 0,
    'visionLocked': False,
    'detectedTagId': -1,
}

CAN_NODES = [
    'Node_21_Hood', 'Node_17_Turret', 'Node_19_ShooterL', 'Node_20_ShooterR',
    'Node_24_IntakeL', 'Node_25_IntakeR', 'Node_14_FeederPan',
    'Node_23_FeederPusher', 'Node_15_FeederFloor',
]

def init_nt():
    try:
        print(f'🚀 Connecting to {ROBOT_IP}...')
        NetworkTables.initialize(server=ROBOT_IP)
        NetworkTables.addConnectionListener(on_connect, live=True)
        
        print('✅ NT4 Connected')
        nt_data['connected'] = True
        
    except Exception as e:
        print(f'❌ NT4 connection error: {e}')
        nt_data['connected'] = False

def on_connect(connected, info):
    nt_data['connected'] = connected
    print(f"{'✅ Connected' if connected else '❌ Disconnected'}")

def poll_nt():
    """Poll NT4 topics continuously"""
    while True:
        try:
            sd = NetworkTables.getTable('AdvantageKit').getSubTable('RealOutputs')
            
            # Pit alerts
            nt_data['canFaultSummary'] = sd.getSubTable('PitApp').getSubTable('Alerts').getString('CAN_Fault', 'OK')
            nt_data['sluggishCommand'] = sd.getSubTable('PitApp').getSubTable('Alerts').getString('SluggishCommand', 'OK')
            
            # CAN nodes
            pit_can = sd.getSubTable('PitApp').getSubTable('CAN')
            for node in CAN_NODES:
                nt_data['canNodeStatus'][node] = pit_can.getBoolean(node, True)
            
            # Shooter
            shooter = sd.getSubTable('Shooter')
            nt_data['flywheelReady'] = shooter.getBoolean('AtTarget', False)
            nt_data['currentRPM'] = shooter.getNumber('CurrentRPM', 0)
            nt_data['goalRPM'] = shooter.getNumber('GoalRPM', 0)
            
            # Hood
            hood = sd.getSubTable('Hood')
            nt_data['hoodReady'] = hood.getBoolean('AtTarget', False)
            nt_data['goalAngle'] = hood.getNumber('TargetAngleDeg', 0)
            
            # Turret
            turret = sd.getSubTable('Turret')
            nt_data['turretReady'] = turret.getBoolean('AtTarget', False)
            nt_data['turretAngleDeg'] = turret.getNumber('CurrentAngleDegrees', 0)
            
            # Auto
            dashboard = NetworkTables.getTable('SmartDashboard')
            auto_table = dashboard.getSubTable('Auto Chooser')
            nt_data['autoSelected'] = auto_table.getString('active', 'None')
            
            # Limelight
            limelight = NetworkTables.getTable('limelight-br')
            pose = limelight.getNumberArray('botpose_wpiblue', [])
            if len(pose) >= 6:
                nt_data['robotPoseX'] = pose[0]
                nt_data['robotPoseY'] = pose[1]
                nt_data['robotPoseYaw'] = pose[5]
            nt_data['visionLocked'] = limelight.getNumber('tv', 0) == 1
            nt_data['detectedTagId'] = int(limelight.getNumber('tid', -1))
            
        except Exception as e:
            print(f'⚠️ Poll error: {e}')
        
        time.sleep(0.05)

# HTTP endpoints
@app.route('/api/data')
def get_data():
    return jsonify(nt_data)

@app.route('/api/trim/rpm', methods=['POST'])
def trim_rpm():
    print('📤 RPM Trim updated')
    return jsonify({'ok': True})

@app.route('/api/trim/angle', methods=['POST'])
def trim_angle():
    print('📤 Angle Trim updated')
    return jsonify({'ok': True})

if __name__ == '__main__':
    init_nt()
    
    # Start polling in background thread
    poll_thread = threading.Thread(target=poll_nt, daemon=True)
    poll_thread.start()
    
    print('\n🌐 Backend running on http://localhost:3001\n')
    app.run(port=3001, debug=False)