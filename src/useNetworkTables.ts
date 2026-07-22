import { useEffect, useState } from 'react';

export interface NTData {
  connected: boolean;
  canFaultSummary: string;
  sluggishCommand: string;
  canNodeStatus: Record<string, boolean>;
  flywheelReady: boolean;
  hoodReady: boolean;
  turretReady: boolean;
  currentRPM: number;
  goalRPM: number;
  goalAngle: number;
  turretAngleDeg: number;
  autoSelected: string;
  robotPoseX: number;
  robotPoseY: number;
  robotPoseYaw: number;
  visionLocked: boolean;
  detectedTagId: number;
}

export interface NTHook {
  data: NTData;
  publishRPMTrim: (v: number) => void;
  publishAngleTrim: (v: number) => void;
}

const DEFAULT: NTData = {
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

export function useNetworkTables(): NTHook {
  const [data, setData] = useState<NTData>(DEFAULT);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const res = await fetch('http://localhost:3002/api/data');
        const newData = await res.json();
        setData(newData);
      } catch (e) {
        console.error('Backend fetch failed:', e);
      }
    };

    // Fetch immediately
    fetchData();
    
    // Then poll every 50ms
    const interval = setInterval(fetchData, 50);
    return () => clearInterval(interval);
  }, []);

  const publishRPMTrim = (v: number) => {
    fetch('http://localhost:3002/api/trim/rpm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: v }),
    }).catch(e => console.error('Publish failed:', e));
  };

  const publishAngleTrim = (v: number) => {
    fetch('http://localhost:3002/api/trim/angle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: v }),
    }).catch(e => console.error('Publish failed:', e));
  };

  return { data, publishRPMTrim, publishAngleTrim };
}