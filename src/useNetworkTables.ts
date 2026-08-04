import { useEffect, useState } from 'react';

export interface NTData {
  bridgeConnected: boolean;
  connected: boolean;
  stale: boolean;
  server: string;
  sequence: number;
  serverTimestamp: number;
  lastRobotUpdate: number;
  canFaultSummary: string;
  sluggishCommand: string;
  canNodeStatus: Record<string, boolean | null>;
  encoderStatus: Record<string, boolean>;
  canUtilization: number;
  canErrorRate: number;
  canTxCount: number;
  canBusLoad: number;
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
  error: string | null;
  lastUpdated: Date | null;
  transport: 'websocket' | 'http' | 'disconnected';
}

const BACKEND_URL = (process.env.REACT_APP_TELEMETRY_URL || 'https://pit-backend-6560.loca.lt').replace(/\/$/, '');
const WEBSOCKET_URL = `${BACKEND_URL.replace(/^http/, 'ws')}/ws/telemetry`;
const LOCAL_TUNNEL_HEADERS = { 'Bypass-Tunnel-Reminder': 'true' };
const HTTP_POLL_INTERVAL_MS = 1000;
const MAX_RECONNECT_MS = 10_000;

export const DEFAULT_DATA: NTData = {
  bridgeConnected: false,
  connected: false,
  stale: true,
  server: process.env.REACT_APP_ROBOT_IP || '10.65.60.2',
  sequence: 0,
  serverTimestamp: 0,
  lastRobotUpdate: 0,
  canFaultSummary: 'WAITING',
  sluggishCommand: 'OK',
  canNodeStatus: {},
  encoderStatus: {},
  canUtilization: 0,
  canErrorRate: 0,
  canTxCount: 0,
  canBusLoad: 0,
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

function normalizeCanNodeStatus(
  statuses: Partial<NTData>['canNodeStatus'],
): Record<string, boolean | null> {
  if (!statuses || typeof statuses !== 'object' || Array.isArray(statuses)) return {};

  return Object.fromEntries(
    Object.entries(statuses).map(([path, status]) => [path, status === true ? true : status === false ? false : null]),
  );
}

export function normalizeData(payload: Partial<NTData>): NTData {
  return {
    ...DEFAULT_DATA,
    ...payload,
    canNodeStatus: normalizeCanNodeStatus(payload.canNodeStatus),
    encoderStatus: payload.encoderStatus || {},
    bridgeConnected: true,
  };
}

export function useNetworkTables(): NTHook {
  const [data, setData] = useState<NTData>(DEFAULT_DATA);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [transport, setTransport] = useState<NTHook['transport']>('disconnected');

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectAttempts = 0;
    let websocketLive = false;

    const acceptSnapshot = (payload: Partial<NTData>, source: 'websocket' | 'http') => {
      if (!active) return;
      setData(normalizeData(payload));
      setError(null);
      setLastUpdated(new Date());
      setTransport(source);
    };

    const poll = async () => {
      if (!active || websocketLive) return;
      try {
        const response = await fetch(`${BACKEND_URL}/api/data`, {
          cache: 'no-store',
          headers: LOCAL_TUNNEL_HEADERS,
        });
        if (!response.ok) throw new Error(`Telemetry bridge returned ${response.status}`);
        acceptSnapshot((await response.json()) as Partial<NTData>, 'http');
      } catch (requestError) {
        if (!active) return;
        setData((current) => ({
          ...current,
          bridgeConnected: false,
          connected: false,
          stale: true,
          canNodeStatus: {},
          encoderStatus: {},
        }));
        setTransport('disconnected');
        setError(requestError instanceof Error ? requestError.message : 'Telemetry bridge unavailable');
      } finally {
        if (active && !websocketLive) {
          pollTimer = setTimeout(poll, HTTP_POLL_INTERVAL_MS);
        }
      }
    };

    const connectWebSocket = () => {
      if (!active || typeof WebSocket === 'undefined') return;
      socket = new WebSocket(WEBSOCKET_URL);

      socket.onopen = () => {
        reconnectAttempts = 0;
      };
      socket.onmessage = (message) => {
        try {
          websocketLive = true;
          if (pollTimer) clearTimeout(pollTimer);
          acceptSnapshot(JSON.parse(message.data) as Partial<NTData>, 'websocket');
        } catch {
          setError('Telemetry bridge sent an invalid snapshot');
        }
      };
      socket.onerror = () => socket?.close();
      socket.onclose = () => {
        if (!active) return;
        websocketLive = false;
        poll();
        const delay = Math.min(1000 * 2 ** reconnectAttempts, MAX_RECONNECT_MS);
        reconnectAttempts += 1;
        reconnectTimer = setTimeout(connectWebSocket, delay);
      };
    };

    poll();
    connectWebSocket();
    return () => {
      active = false;
      if (pollTimer) clearTimeout(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  return { data, error, lastUpdated, transport };
}
