from networktables import NetworkTables
from flask import Flask, jsonify
from flask_cors import CORS
import threading
import time

app = Flask(__name__)
CORS(app)

ROBOT_IP = '10.65.60.2'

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

last_data_time = time.time()

def init_nt():
    try:
        print(f'🚀 Connecting to {ROBOT_IP}...')
        NetworkTables.initialize(server=ROBOT_IP)
        print('⏳ Waiting for connection...')
    except Exception as e:
        print(f'❌ NT4 init error: {e}')

def connection_listener(connected, info):
    global last_data_time
    nt_data['connected'] = connected
    status = '✅ Connected to robot' if connected else '❌ Disconnected from robot'
    print(status)
    if connected:
        last_data_time = time.time()

def poll_nt():
    global last_data_time
    while True:
        try:
            # Check if we're getting data
            current_time = time.time()
            time_since_last_data = current_time - last_data_time
            
            # If no data in 2 seconds, mark as disconnected
            if time_since_last_data > 2.0:
                nt_data['connected'] = False
                time.sleep(0.5)
                continue
            
            sd = NetworkTables.getTable('AdvantageKit').getSubTable('RealOutputs')
            
            # Try to read CAN fault - if this fails, we're not connected
            can_fault = sd.getSubTable('PitApp').getSubTable('Alerts').getString('CAN_Fault', None)
            if can_fault is not None:
                nt_data['connected'] = True
                last_data_time = current_time
            else:
                nt_data['connected'] = False
                time.sleep(0.5)
                continue
            
            nt_data['canFaultSummary'] = can_fault
            nt_data['sluggishCommand'] = sd.getSubTable('PitApp').getSubTable('Alerts').getString('SluggishCommand', 'OK')
            
            pit_can = sd.getSubTable('PitApp').getSubTable('CAN')
            for node in CAN_NODES:
                nt_data['canNodeStatus'][node] = pit_can.getBoolean(node, True)
            
            shooter = sd.getSubTable('Shooter')
            nt_data['flywheelReady'] = shooter.getBoolean('AtTarget', False)
            nt_data['currentRPM'] = shooter.getNumber('CurrentRPM', 0)
            nt_data['goalRPM'] = shooter.getNumber('GoalRPM', 0)
            
            hood = sd.getSubTable('Hood')
            nt_data['hoodReady'] = hood.getBoolean('AtTarget', False)
            nt_data['goalAngle'] = hood.getNumber('TargetAngleDeg', 0)
            
            turret = sd.getSubTable('Turret')
            nt_data['turretReady'] = turret.getBoolean('AtTarget', False)
            nt_data['turretAngleDeg'] = turret.getNumber('CurrentAngleDegrees', 0)
            
            dashboard = NetworkTables.getTable('SmartDashboard')
            auto_table = dashboard.getSubTable('Auto Chooser')
            nt_data['autoSelected'] = auto_table.getString('active', 'None')
            
            limelight = NetworkTables.getTable('limelight-br')
            pose = limelight.getNumberArray('botpose_wpiblue', [])
            if len(pose) >= 6:
                nt_data['robotPoseX'] = pose[0]
                nt_data['robotPoseY'] = pose[1]
                nt_data['robotPoseYaw'] = pose[5]
            nt_data['visionLocked'] = limelight.getNumber('tv', 0) == 1
            nt_data['detectedTagId'] = int(limelight.getNumber('tid', -1))
            
        except Exception as e:
            nt_data['connected'] = False
        
        time.sleep(0.05)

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
    NetworkTables.addConnectionListener(connection_listener)
    init_nt()
    poll_thread = threading.Thread(target=poll_nt, daemon=True)
    poll_thread.start()
    print('\n🌐 Backend running on http://localhost:3001\n')
    app.run(port=3001, debug=False)