import { DEFAULT_DATA } from '../useNetworkTables';
import {
  canDeviceIsOnline,
  CAN_DEVICES,
  robotIsHealthy,
  SWERVE_MODULES,
} from './TelemetryPanel';

const connectedData = {
  ...DEFAULT_DATA,
  connected: true,
  stale: false,
  canFaultSummary: 'OK',
};

test('maps full AdvantageKit, relative, and node-only CAN paths', () => {
  expect(
    canDeviceIsOnline(
      {
        ...connectedData,
        canNodeStatus: {
          '/AdvantageKit/RealOutputs/PitApp/CAN/Node_19_ShooterL': true,
        },
      },
      'PitApp/CAN/Node_19_ShooterL',
    ),
  ).toBe(true);

  expect(
    canDeviceIsOnline(
      {
        ...connectedData,
        canNodeStatus: { Node_22_HoodEnc: true },
      },
      'PitApp/CAN/Node_22_HoodEnc',
    ),
  ).toBe(true);
});

test('treats false, null, missing, and stale device values as offline', () => {
  const path = 'PitApp/CAN/Node_18_TurretEnc';

  expect(canDeviceIsOnline({ ...connectedData, canNodeStatus: { [path]: false } }, path)).toBe(false);
  expect(canDeviceIsOnline({ ...connectedData, canNodeStatus: { [path]: null } }, path)).toBe(false);
  expect(canDeviceIsOnline({ ...connectedData, canNodeStatus: {} }, path)).toBe(false);
  expect(
    canDeviceIsOnline(
      { ...connectedData, stale: true, canNodeStatus: { [path]: true } },
      path,
    ),
  ).toBe(false);
});

test('requires every configured inventory device for overall robot health', () => {
  const allOnline = Object.fromEntries(CAN_DEVICES.map((device) => [device.path, true]));

  expect(robotIsHealthy({ ...connectedData, canNodeStatus: allOnline })).toBe(true);
  expect(
    robotIsHealthy({
      ...connectedData,
      canNodeStatus: { ...allOnline, [CAN_DEVICES[0].path]: false },
    }),
  ).toBe(false);
});

test('includes all four three-device YAGSL swerve modules', () => {
  expect(SWERVE_MODULES).toHaveLength(4);
  expect(SWERVE_MODULES.flatMap((module) => module.devices).map((device) => device.path)).toEqual([
    'PitApp/CAN/Swerve_FL_Drive',
    'PitApp/CAN/Swerve_FL_Steer',
    'PitApp/CAN/Swerve_FL_Encoder',
    'PitApp/CAN/Swerve_FR_Drive',
    'PitApp/CAN/Swerve_FR_Steer',
    'PitApp/CAN/Swerve_FR_Encoder',
    'PitApp/CAN/Swerve_BL_Drive',
    'PitApp/CAN/Swerve_BL_Steer',
    'PitApp/CAN/Swerve_BL_Encoder',
    'PitApp/CAN/Swerve_BR_Drive',
    'PitApp/CAN/Swerve_BR_Steer',
    'PitApp/CAN/Swerve_BR_Encoder',
  ]);
});
