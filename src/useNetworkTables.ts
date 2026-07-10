import { useEffect, useState } from 'react';

export interface NTData {
  connected: boolean;
  canFaultSummary: string;
  sluggishCommand: string;
  canNodeStatus: Record<string, boolean>;
  hasGamePiece: boolean;
  flywheelReady: boolean;
  hoodReady: boolean;
  turretReady: boolean;
  currentRPM: number;
  goalRPM: number;
  goalAngle: number;
  autoSelected: string;
}

const DEFAULT: NTData = {
  connected: false,
  canFaultSummary: 'OK',
  sluggishCommand: 'OK',
  canNodeStatus: {},
  hasGamePiece: false,
  flywheelReady: false,
  hoodReady: false,
  turretReady: false,
  currentRPM: 0,
  goalRPM: 0,
  goalAngle: 0,
  autoSelected: 'None',
};

const CAN_NODES = [
  { key: 'Node_21_Hood',         path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_21_Hood'         },
  { key: 'Node_17_Turret',       path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_17_Turret'       },
  { key: 'Node_19_ShooterL',     path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_19_ShooterL'     },
  { key: 'Node_20_ShooterR',     path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_20_ShooterR'     },
  { key: 'Node_24_IntakeL',      path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_24_IntakeL'      },
  { key: 'Node_25_IntakeR',      path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_25_IntakeR'      },
  { key: 'Node_14_FeederPan',    path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_14_FeederPan'    },
  { key: 'Node_23_FeederPusher', path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_23_FeederPusher' },
  { key: 'Node_15_FeederFloor',  path: '/AdvantageKit/RealOutputs/PitApp/CAN/Node_15_FeederFloor'  },
];

export function useNetworkTables(robotIP: string): NTData {
  const [data, setData] = useState<NTData>(DEFAULT);

  const patch = (p: Partial<NTData>) =>
    setData(prev => ({ ...prev, ...p }));

  useEffect(() => {
    const init = async () => {
      try {
        const { NetworkTables, NetworkTablesTypeInfos } =
          await import('ntcore-ts-client');

        const nt = NetworkTables.getInstanceByURI(robotIP);

        // ── Pit: CAN alerts ──────────────────────────────────────────
        nt.createTopic<string>(
          '/AdvantageKit/RealOutputs/PitApp/Alerts/CAN_Fault',
          NetworkTablesTypeInfos.kString, 'OK'
        ).subscribe((v: string | null) => {
          if (v !== null) patch({ canFaultSummary: v, connected: true });
        });

        nt.createTopic<string>(
          '/AdvantageKit/RealOutputs/PitApp/Alerts/SluggishCommand',
          NetworkTablesTypeInfos.kString, 'OK'
        ).subscribe((v: string | null) => {
          if (v !== null) patch({ sluggishCommand: v });
        });

        // ── Pit: individual CAN node booleans ────────────────────────
        CAN_NODES.forEach(({ key, path }) => {
          nt.createTopic<boolean>(path, NetworkTablesTypeInfos.kBoolean, false)
            .subscribe((v: boolean | null) => {
              if (v !== null) {
                setData(prev => ({
                  ...prev,
                  connected: true,
                  canNodeStatus: { ...prev.canNodeStatus, [key]: v },
                }));
              }
            });
        });

        // ── Driver: game piece ───────────────────────────────────────
        // ⚠️ Verify path tomorrow — expand Intake in AdvantageScope
        nt.createTopic<boolean>(
          '/AdvantageKit/RealOutputs/Intake/HasGamePiece',
          NetworkTablesTypeInfos.kBoolean, false
        ).subscribe((v: boolean | null) => {
          if (v !== null) patch({ hasGamePiece: v });
        });

        // ── Driver: system ready flags ───────────────────────────────
        // ✅ Confirmed from AdvantageScope screenshot
        nt.createTopic<boolean>(
          '/AdvantageKit/RealOutputs/Shooter/AtTarget',
          NetworkTablesTypeInfos.kBoolean, false
        ).subscribe((v: boolean | null) => {
          if (v !== null) patch({ flywheelReady: v });
        });

        // ⚠️ Verify path tomorrow — expand Hood in AdvantageScope
        nt.createTopic<boolean>(
          '/AdvantageKit/RealOutputs/Hood/AtTarget',
          NetworkTablesTypeInfos.kBoolean, false
        ).subscribe((v: boolean | null) => {
          if (v !== null) patch({ hoodReady: v });
        });

        // ⚠️ Verify path tomorrow — expand Turret in AdvantageScope
        nt.createTopic<boolean>(
          '/AdvantageKit/RealOutputs/Turret/AtTarget',
          NetworkTablesTypeInfos.kBoolean, false
        ).subscribe((v: boolean | null) => {
          if (v !== null) patch({ turretReady: v });
        });

        // ── Driver: RPM telemetry ✅ confirmed from screenshot ───────
        nt.createTopic<number>(
          '/AdvantageKit/RealOutputs/Shooter/CurrentRPM',
          NetworkTablesTypeInfos.kDouble, 0
        ).subscribe((v: number | null) => {
          if (v !== null) patch({ currentRPM: v });
        });

        nt.createTopic<number>(
          '/AdvantageKit/RealOutputs/Shooter/GoalRPM',
          NetworkTablesTypeInfos.kDouble, 0
        ).subscribe((v: number | null) => {
          if (v !== null) patch({ goalRPM: v });
        });

        // ── Driver: hood angle ───────────────────────────────────────
        nt.createTopic<number>(
          '/AdvantageKit/RealOutputs/Hood/GoalAngle',
          NetworkTablesTypeInfos.kDouble, 0
        ).subscribe((v: number | null) => {
          if (v !== null) patch({ goalAngle: v });
        });

        // ── Auto chooser ─────────────────────────────────────────────
        nt.createTopic<string>(
          '/SmartDashboard/Auto Chooser/active',
          NetworkTablesTypeInfos.kString, 'None'
        ).subscribe((v: string | null) => {
          if (v !== null) patch({ autoSelected: v });
        });

      } catch (e) {
        console.error('NT4 init error:', e);
        patch({ connected: false });
      }
    };

    const timer = setTimeout(init, 150);
    return () => clearTimeout(timer);
  }, [robotIP]);

  return data;
}