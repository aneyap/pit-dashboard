"""NT4 telemetry bridge for the FRC Team 6560 pit dashboard.

The bridge keeps robot credentials and NetworkTables traffic out of the browser,
normalizes AdvantageKit/AdvantageScope topics into one stable payload, and
streams snapshots over WebSocket with an HTTP fallback.
"""

from __future__ import annotations

import os
import json
import threading
import time
from copy import deepcopy
from http import HTTPStatus
from pathlib import Path
from typing import Any, Callable, TypeVar
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_sock import Sock
from ntcore import NetworkTableInstance
from dotenv import load_dotenv


ROOT_DIRECTORY = Path(__file__).resolve().parent
ENV_FILE = ROOT_DIRECTORY / ".env"
LOCAL_ENV_FILE = ROOT_DIRECTORY / ".env.local"
load_dotenv(ENV_FILE)
# Local credentials override shared development settings and remain git-ignored.
load_dotenv(LOCAL_ENV_FILE, override=True)


app = Flask(__name__)
CORS(app)
sock = Sock(app)

TEAM_NUMBER = int(os.getenv("TEAM_NUMBER", "6560"))
ROBOT_IP = os.getenv("ROBOT_IP", "10.65.60.2").strip()
NT_CLIENT_NAME = os.getenv("NT_CLIENT_NAME", "ChargingPitDashboard")
POLL_SECONDS = max(0.02, float(os.getenv("NT_POLL_SECONDS", "0.05")))
STALE_SECONDS = max(0.5, float(os.getenv("NT_STALE_SECONDS", "2.0")))
WS_PUSH_SECONDS = max(0.05, float(os.getenv("WS_PUSH_SECONDS", "0.1")))

# Logger.recordOutput("PitApp/CAN/...", value) is exposed by AdvantageKit below
# /AdvantageKit/RealOutputs. Keep the relative path in the WebSocket payload so
# the browser is not coupled to AdvantageKit's transport-level root.
CAN_STATUS_PREFIX = "PitApp/CAN/"
ADVANTAGEKIT_OUTPUT_PREFIX = "/AdvantageKit/RealOutputs/"
CAN_NODES = (
    "Node_21_Hood",
    "Node_22_HoodEnc",
    "Node_17_Turret",
    "Node_18_TurretEnc",
    "Node_19_ShooterL",
    "Node_20_ShooterR",
    "Node_24_IntakeL",
    "Node_25_IntakeR",
    "Node_14_FeederPan",
    "Node_23_FeederPusher",
    "Node_15_FeederFloor",
    "Swerve_FL_Drive",
    "Swerve_FL_Steer",
    "Swerve_FL_Encoder",
    "Swerve_FR_Drive",
    "Swerve_FR_Steer",
    "Swerve_FR_Encoder",
    "Swerve_BL_Drive",
    "Swerve_BL_Steer",
    "Swerve_BL_Encoder",
    "Swerve_BR_Drive",
    "Swerve_BR_Steer",
    "Swerve_BR_Encoder",
)

NEXUS_POLL_SECONDS = max(5.0, float(os.getenv("NEXUS_POLL_SECONDS", "15")))
HISTORY_FILE = Path(
    os.getenv("PIT_HISTORY_FILE", str(ROOT_DIRECTORY / ".pit-dashboard-history.json"))
)

DEFAULT_DATA: dict[str, Any] = {
    "bridgeConnected": True,
    "connected": False,
    "stale": True,
    "server": ROBOT_IP,
    "sequence": 0,
    "serverTimestamp": 0,
    "lastRobotUpdate": 0,
    "canFaultSummary": "WAITING",
    "sluggishCommand": "OK",
    "canNodeStatus": {},
    "encoderStatus": {},
    "canUtilization": 0,
    "canErrorRate": 0,
    "canTxCount": 0,
    "canBusLoad": 0,
    "flywheelReady": False,
    "hoodReady": False,
    "turretReady": False,
    "currentRPM": 0,
    "goalRPM": 0,
    "goalAngle": 0,
    "turretAngleDeg": 0,
    "autoSelected": "None",
    "robotPoseX": 0,
    "robotPoseY": 0,
    "robotPoseYaw": 0,
    "visionLocked": False,
    "detectedTagId": -1,
}

nt_data = deepcopy(DEFAULT_DATA)
data_lock = threading.Lock()
stop_event = threading.Event()
nexus_lock = threading.Lock()


def load_persisted_pit_state() -> dict[str, Any]:
    try:
        value = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
        if isinstance(value, dict):
            return {
                "eventKey": str(value.get("eventKey", "")),
                "history": value.get("history", []) if isinstance(value.get("history"), list) else [],
            }
    except (OSError, ValueError, TypeError):
        pass
    return {"eventKey": "", "history": []}


persisted_pit_state = load_persisted_pit_state()
nexus_state: dict[str, Any] = {
    "eventKey": persisted_pit_state["eventKey"],
    "event": None,
    "error": None,
    "revision": 0,
    "serverTimestamp": 0,
}
match_history: list[dict[str, Any]] = persisted_pit_state["history"]

nt = NetworkTableInstance.getDefault()
# Team discovery tries USB/mDNS/DS routes. The static competition address remains
# an explicit fallback and is used immediately when supplied.
if ROBOT_IP:
    nt.setServer([ROBOT_IP, f"roborio-{TEAM_NUMBER}-frc.local"])
else:
    nt.setServerTeam(TEAM_NUMBER)
nt.startClient4(NT_CLIENT_NAME)
nt.startDSClient()

advantage_outputs = nt.getTable("AdvantageKit").getSubTable("RealOutputs")
smart_dashboard = nt.getTable("SmartDashboard")
limelight = nt.getTable("limelight-br")

# Subscribe once instead of creating entries in the polling loop. The direct
# prefix is retained as a compatibility route for simulations that publish the
# documented relative path without AdvantageKit's RealOutputs root.
can_status_subscribers = {
    f"{CAN_STATUS_PREFIX}{node}": (
        nt.getBooleanTopic(
            f"{ADVANTAGEKIT_OUTPUT_PREFIX}{CAN_STATUS_PREFIX}{node}"
        ).subscribe(False),
        nt.getBooleanTopic(f"/{CAN_STATUS_PREFIX}{node}").subscribe(False),
    )
    for node in CAN_NODES
}

rpm_trim_publisher = nt.getDoubleTopic("/PitDashboard/Controls/RPMTrim").publish()
angle_trim_publisher = nt.getDoubleTopic("/PitDashboard/Controls/HoodAngleTrim").publish()

T = TypeVar("T")


def first_value(readers: list[Callable[[], T]], default: T) -> T:
    """Return the first available configured topic value."""
    for reader in readers:
        try:
            value = reader()
            if value is not None:
                return value
        except (TypeError, ValueError):
            continue
    return default


def double_from(paths: list[str], default: float = 0.0) -> float:
    readers: list[Callable[[], float | None]] = []
    for path in paths:
        entry = nt.getEntry(path)
        readers.append(
            lambda entry=entry: entry.getDouble(float("nan"))
            if entry.exists()
            else None
        )
    value = first_value(readers, default)
    return default if value != value else float(value)  # NaN guard


def read_can_statuses() -> dict[str, bool]:
    """Return all configured CAN paths; unpublished/null topics are offline."""
    statuses: dict[str, bool] = {}
    for path, subscribers in can_status_subscribers.items():
        published = next((subscriber for subscriber in subscribers if subscriber.exists()), None)
        statuses[path] = published.get() is True if published is not None else False
    return statuses


def poll_networktables() -> None:
    """Continuously create a thread-safe, freshness-aware NT4 snapshot."""
    sequence = 0
    last_connection_state: bool | None = None
    last_robot_update = 0.0

    while not stop_event.is_set():
        loop_started = time.time()
        connected = nt.isConnected()
        if connected:
            last_robot_update = loop_started

        if connected != last_connection_state:
            state = "Connected to" if connected else "Disconnected from"
            print(f"{state} robot NT4 ({ROBOT_IP or f'team {TEAM_NUMBER}'})", flush=True)
            last_connection_state = connected

        stale = not connected or loop_started - last_robot_update > STALE_SECONDS
        sequence += 1
        next_values: dict[str, Any] = {
            "bridgeConnected": True,
            "connected": connected and not stale,
            "stale": stale,
            "sequence": sequence,
            "serverTimestamp": int(loop_started * 1000),
            "lastRobotUpdate": int(last_robot_update * 1000) if last_robot_update else 0,
        }

        if connected and not stale:
            pit_app = advantage_outputs.getSubTable("PitApp")
            alerts = pit_app.getSubTable("Alerts")
            shooter = advantage_outputs.getSubTable("Shooter")
            hood = advantage_outputs.getSubTable("Hood")
            turret = advantage_outputs.getSubTable("Turret")

            utilization = double_from(
                [
                    "/AdvantageKit/RealOutputs/PitApp/CAN/Utilization",
                    "/AdvantageKit/RealOutputs/CAN/Utilization",
                    "/SmartDashboard/CANUtilization",
                ]
            )
            # Normalize robot code that publishes a 0..1 ratio into a percentage.
            utilization = utilization * 100 if 0 < utilization <= 1 else utilization
            utilization = max(0.0, min(100.0, utilization))
            error_rate = double_from(
                [
                    "/AdvantageKit/RealOutputs/PitApp/CAN/ErrorRate",
                    "/AdvantageKit/RealOutputs/CAN/ErrorRate",
                    "/SmartDashboard/CANErrorRate",
                ]
            )
            tx_count = double_from(
                [
                    "/AdvantageKit/RealOutputs/PitApp/CAN/TxCount",
                    "/AdvantageKit/RealOutputs/CAN/TxCount",
                    "/SmartDashboard/CANTxCount",
                ]
            )
            bus_load = double_from(
                [
                    "/AdvantageKit/RealOutputs/PitApp/CAN/BusLoad",
                    "/AdvantageKit/RealOutputs/CAN/BusLoad",
                    "/SmartDashboard/CANBusLoad",
                ],
                utilization,
            )
            bus_load = bus_load * 100 if 0 < bus_load <= 1 else bus_load

            next_values.update(
                {
                    "canFaultSummary": alerts.getEntry("CAN_Fault").getString("OK"),
                    "sluggishCommand": alerts.getEntry("SluggishCommand").getString("OK"),
                    "canNodeStatus": read_can_statuses(),
                    "encoderStatus": {},
                    "canUtilization": utilization,
                    "canErrorRate": max(0.0, error_rate),
                    "canTxCount": max(0, int(tx_count)),
                    "canBusLoad": max(0.0, min(100.0, bus_load)),
                    "flywheelReady": shooter.getEntry("AtTarget").getBoolean(False),
                    "currentRPM": shooter.getEntry("CurrentRPM").getDouble(0.0),
                    "goalRPM": shooter.getEntry("GoalRPM").getDouble(0.0),
                    "hoodReady": hood.getEntry("AtTarget").getBoolean(False),
                    "goalAngle": hood.getEntry("TargetAngleDeg").getDouble(0.0),
                    "turretReady": turret.getEntry("AtTarget").getBoolean(False),
                    "turretAngleDeg": turret.getEntry("CurrentAngleDegrees").getDouble(0.0),
                    "autoSelected": smart_dashboard.getSubTable("Auto Chooser")
                    .getEntry("active")
                    .getString("None"),
                    "visionLocked": limelight.getEntry("tv").getDouble(0.0) == 1.0,
                    "detectedTagId": int(limelight.getEntry("tid").getDouble(-1.0)),
                }
            )

            pose = limelight.getEntry("botpose_wpiblue").getDoubleArray([])
            if len(pose) >= 6:
                next_values.update(
                    robotPoseX=pose[0],
                    robotPoseY=pose[1],
                    robotPoseYaw=pose[5],
                )
        else:
            next_values.update(
                canFaultSummary="WAITING",
                canNodeStatus={},
                encoderStatus={},
                canUtilization=0,
                canErrorRate=0,
                canTxCount=0,
                canBusLoad=0,
            )

        with data_lock:
            nt_data.update(next_values)

        stop_event.wait(max(0.0, POLL_SECONDS - (time.time() - loop_started)))


def snapshot() -> dict[str, Any]:
    with data_lock:
        return deepcopy(nt_data)


def nexus_snapshot() -> dict[str, Any]:
    with nexus_lock:
        return deepcopy(nexus_state)


def persist_pit_state_locked() -> None:
    """Persist the active event and checklist log while nexus_lock is held."""
    payload = {
        "eventKey": nexus_state["eventKey"],
        "history": match_history,
    }
    temporary_file = HISTORY_FILE.with_suffix(f"{HISTORY_FILE.suffix}.tmp")
    temporary_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    temporary_file.replace(HISTORY_FILE)


def validate_event_key(value: Any) -> str:
    event_key = value.strip().lower() if isinstance(value, str) else ""
    if not event_key:
        raise ValueError("A Nexus event key is required.")
    return event_key


def validate_team_number(value: Any) -> str | None:
    """Normalize an optional FRC team number supplied by the frontend."""
    if value is None or value == "":
        return None
    team_number = str(value).strip()
    if not team_number.isdigit():
        raise ValueError("team_number must be numeric.")
    return team_number


class NexusRequestError(Exception):
    """An actionable Nexus failure safe to return through the backend proxy."""

    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def nexus_http_error_message(error: HTTPError) -> str:
    """Preserve both the HTTP reason and any useful error returned by Nexus."""
    reason = error.reason or HTTPStatus(error.code).phrase
    try:
        raw_detail = error.read().decode("utf-8", errors="replace").strip()
        parsed_detail = json.loads(raw_detail) if raw_detail else None
        if isinstance(parsed_detail, dict):
            detail = next(
                (
                    str(parsed_detail[key]).strip()
                    for key in ("error", "message", "detail")
                    if parsed_detail.get(key)
                ),
                "",
            )
        elif isinstance(parsed_detail, str):
            detail = parsed_detail.strip()
        else:
            detail = raw_detail
    except (OSError, ValueError, TypeError):
        detail = ""

    if detail and detail.lower() != str(reason).lower():
        return f"{reason} — {detail}"
    return str(reason)


def fetch_nexus_event(event_key: str) -> dict[str, Any]:
    """Fetch Nexus server-side so the API key never enters the browser."""
    api_key = os.getenv("NEXUS_API_KEY", "").strip()
    if not api_key:
        raise NexusRequestError(
            503,
            "NEXUS_API_KEY is not configured on the Python backend.",
        )

    nexus_request = Request(
        f"https://frc.nexus/api/v1/event/{event_key}",
        headers={
            "Nexus-Api-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "ChargingPitDashboard/1.0",
        },
    )
    try:
        with urlopen(nexus_request, timeout=8) as response:
            body = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        raise NexusRequestError(
            error.code,
            nexus_http_error_message(error),
        ) from error
    except (URLError, TimeoutError, OSError) as error:
        reason = getattr(error, "reason", error)
        raise NexusRequestError(
            502,
            f"Unable to reach FRC Nexus: {reason}",
        ) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise NexusRequestError(
            502,
            "FRC Nexus returned an invalid JSON response.",
        ) from error

    if not isinstance(body, dict) or not isinstance(body.get("matches"), list):
        raise NexusRequestError(502, "FRC Nexus returned an invalid event schedule.")
    body["eventKey"] = str(body.get("eventKey") or event_key)
    return body


def tba_match_label(match: dict[str, Any]) -> str:
    """Convert a TBA match identifier into the label used by Nexus."""
    level = str(match.get("comp_level") or "").lower()
    match_number = match.get("match_number")
    set_number = match.get("set_number")
    prefix = {
        "qm": "QM",
        "ef": "EF",
        "qf": "QF",
        "sf": "SF",
        "f": "F",
    }.get(level, level.upper() or "Match")
    if level == "qm" or not set_number:
        return f"{prefix} {match_number}"
    return f"{prefix} {set_number}-{match_number}"


def tba_team_numbers(alliance: Any) -> list[str]:
    """Strip TBA's ``frc`` prefix so teams match the Nexus contract."""
    if not isinstance(alliance, dict) or not isinstance(alliance.get("team_keys"), list):
        return []
    return [
        team_key[3:] if team_key.lower().startswith("frc") else team_key
        for raw_team_key in alliance["team_keys"]
        if (team_key := str(raw_team_key).strip())
    ]


def tba_timestamp_ms(value: Any) -> int | None:
    """Translate TBA's Unix-second timestamps to browser-friendly milliseconds."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    return int(value * 1000)


def normalize_tba_event(event_key: str, matches: list[Any]) -> dict[str, Any]:
    """Shape TBA match data like a Nexus event for existing frontend consumers."""
    normalized_matches: list[dict[str, Any]] = []
    videos: list[Any] = []
    seen_videos: set[tuple[str, str]] = set()

    for raw_match in matches:
        if not isinstance(raw_match, dict):
            continue
        alliances = raw_match.get("alliances")
        alliances = alliances if isinstance(alliances, dict) else {}
        red_alliance = alliances.get("red")
        blue_alliance = alliances.get("blue")
        red_alliance = red_alliance if isinstance(red_alliance, dict) else {}
        blue_alliance = blue_alliance if isinstance(blue_alliance, dict) else {}

        predicted_time = tba_timestamp_ms(raw_match.get("predicted_time"))
        scheduled_time = tba_timestamp_ms(raw_match.get("time"))
        actual_time = tba_timestamp_ms(raw_match.get("actual_time"))
        times: dict[str, int] = {}
        estimated_start_time = predicted_time or scheduled_time
        if estimated_start_time is not None:
            times["estimatedStartTime"] = estimated_start_time
        if actual_time:
            times["actualStartTime"] = actual_time

        match_videos = raw_match.get("videos")
        match_videos = match_videos if isinstance(match_videos, list) else []
        for video in match_videos:
            if not isinstance(video, dict):
                continue
            identity = (str(video.get("type") or ""), str(video.get("key") or ""))
            if identity not in seen_videos:
                seen_videos.add(identity)
                videos.append(video)

        scores = (red_alliance.get("score"), blue_alliance.get("score"))
        played = bool(actual_time) or any(
            isinstance(score, (int, float)) and not isinstance(score, bool) and score >= 0
            for score in scores
        )
        normalized_matches.append(
            {
                # Preserve the complete TBA match payload for result details and
                # future game-specific score breakdown fields.
                **raw_match,
                "label": tba_match_label(raw_match),
                "status": "Completed" if played else "Scheduled",
                "redTeams": tba_team_numbers(red_alliance),
                "blueTeams": tba_team_numbers(blue_alliance),
                "times": times,
                "videos": match_videos,
                "tbaMatchKey": str(raw_match.get("key") or ""),
                "alliances": alliances,
                "winning_alliance": raw_match.get("winning_alliance"),
                "score_breakdown": raw_match.get("score_breakdown"),
            }
        )

    return {
        "eventKey": event_key,
        "dataAsOfTime": int(time.time() * 1000),
        "nowQueuing": None,
        "matches": normalized_matches,
        "videos": videos,
        "source": "tba",
    }


def fetch_tba_event(event_key: str) -> dict[str, Any]:
    """Fetch and normalize historical match data from The Blue Alliance."""
    api_key = os.getenv("TBA_API_KEY", "").strip()
    if not api_key:
        raise NexusRequestError(
            503,
            "TBA_API_KEY is not configured on the Python backend.",
        )

    tba_request = Request(
        f"https://www.thebluealliance.com/api/v3/event/{event_key}/matches",
        headers={
            "X-TBA-Auth-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "ChargingPitDashboard/1.0",
        },
    )
    try:
        with urlopen(tba_request, timeout=8) as response:
            body = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        raise NexusRequestError(
            error.code,
            f"The Blue Alliance request failed: {nexus_http_error_message(error)}",
        ) from error
    except (URLError, TimeoutError, OSError) as error:
        reason = getattr(error, "reason", error)
        raise NexusRequestError(
            502,
            f"Unable to reach The Blue Alliance: {reason}",
        ) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise NexusRequestError(
            502,
            "The Blue Alliance returned an invalid JSON response.",
        ) from error

    if not isinstance(body, list):
        raise NexusRequestError(502, "The Blue Alliance returned an invalid event schedule.")
    return normalize_tba_event(event_key, body)


def fetch_event(event_key: str) -> dict[str, Any]:
    """Prefer live Nexus data, falling back to TBA for unsupported events."""
    try:
        return fetch_nexus_event(event_key)
    except NexusRequestError as nexus_error:
        app.logger.info(
            "Nexus event fetch failed (%s); trying The Blue Alliance: %s",
            nexus_error.status_code,
            nexus_error.message,
        )
        try:
            return fetch_tba_event(event_key)
        except NexusRequestError as tba_error:
            raise NexusRequestError(
                tba_error.status_code,
                f"Nexus failed ({nexus_error.message}); TBA fallback failed ({tba_error.message})",
            ) from tba_error


def update_nexus_event(event_key: str, clear_for_new_event: bool) -> tuple[dict[str, Any], bool]:
    """Fetch an event, publish it to WebSocket clients, and rotate history."""
    event = fetch_event(event_key)
    with nexus_lock:
        event_changed = nexus_state["eventKey"].lower() != event_key.lower()
        if event_changed and clear_for_new_event:
            match_history.clear()
        nexus_state.update(
            eventKey=event_key,
            event=event,
            error=None,
            revision=nexus_state["revision"] + 1,
            serverTimestamp=int(time.time() * 1000),
        )
        persist_pit_state_locked()
        return deepcopy(event), event_changed


def nexus_poll_loop() -> None:
    """Refresh the selected event and push schedule revisions to connected UIs."""
    while not stop_event.is_set():
        with nexus_lock:
            event_key = nexus_state["eventKey"]
        if event_key:
            try:
                update_nexus_event(event_key, clear_for_new_event=False)
            except NexusRequestError as error:
                with nexus_lock:
                    nexus_state.update(
                        error=f"Error {error.status_code}: {error.message}",
                        revision=nexus_state["revision"] + 1,
                        serverTimestamp=int(time.time() * 1000),
                    )
        stop_event.wait(NEXUS_POLL_SECONDS)


@app.get("/api/data")
def get_data():
    return jsonify(snapshot())


@app.get("/api/health")
def get_health():
    data = snapshot()
    return jsonify(
        ok=True,
        bridgeConnected=True,
        robotConnected=data["connected"],
        stale=data["stale"],
        server=data["server"],
    )


@sock.route("/ws/telemetry")
def telemetry_socket(websocket):
    """Push only new telemetry snapshots; disconnects are isolated per client."""
    last_sequence = -1
    while True:
        data = snapshot()
        if data["sequence"] != last_sequence:
            try:
                websocket.send(app.json.dumps(data))
            except Exception:
                break
            last_sequence = data["sequence"]
        time.sleep(WS_PUSH_SECONDS)


@app.get("/api/nexus/event/<event_key>")
def get_nexus_event(event_key: str):
    """Refresh a selected Nexus event without exposing its API key."""
    try:
        normalized_key = validate_event_key(event_key)
        event, _ = update_nexus_event(normalized_key, clear_for_new_event=True)
        return jsonify(event)
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    except NexusRequestError as error:
        app.logger.warning("Nexus event fetch failed (%s): %s", error.status_code, error.message)
        return jsonify({"error": error.message, "status": error.status_code}), error.status_code


@app.post("/api/nexus/event")
def select_nexus_event():
    """Fetch and select a Nexus event; successful changes start fresh history."""
    payload = request.get_json(silent=True) or {}
    try:
        # `event_key` is the public API contract. Keep accepting the original
        # camelCase field so older dashboard builds continue to work.
        event_key = validate_event_key(
            payload.get("event_key") or payload.get("eventKey")
        )
        team_number = validate_team_number(payload.get("team_number"))
        event, event_changed = update_nexus_event(event_key, clear_for_new_event=True)
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    except NexusRequestError as error:
        app.logger.warning("Nexus event search failed (%s): %s", error.status_code, error.message)
        return jsonify({"error": error.message, "status": error.status_code}), error.status_code
    schedule = event.get("matches", [])
    team_matches = schedule
    if team_number:
        team_matches = [
            match
            for match in schedule
            if team_number in match.get("redTeams", [])
            or team_number in match.get("blueTeams", [])
        ]
    video_data = event.get("videos") or event.get("webcasts") or []
    return jsonify(
        {
            "event": event,
            "eventChanged": event_changed,
            "history": deepcopy(match_history),
            "matches": team_matches,
            "schedule": schedule,
            "videos": video_data,
        }
    )


@sock.route("/ws/nexus")
def nexus_socket(websocket):
    """Push selected-event schedule updates whenever the backend refreshes Nexus."""
    last_revision = -1
    while True:
        data = nexus_snapshot()
        if data["revision"] != last_revision:
            try:
                websocket.send(app.json.dumps(data))
            except Exception:
                break
            last_revision = data["revision"]
        time.sleep(WS_PUSH_SECONDS)


@app.get("/api/history")
def get_history():
    with nexus_lock:
        return jsonify({"eventKey": nexus_state["eventKey"], "history": deepcopy(match_history)})


@app.post("/api/history")
def add_history_entry():
    payload = request.get_json(silent=True) or {}
    entry = payload.get("entry")
    event_key = str(payload.get("eventKey", "")).strip().lower()
    if not isinstance(entry, dict) or not entry.get("id") or not entry.get("matchId"):
        return jsonify({"error": "A valid history entry is required."}), 400
    with nexus_lock:
        if event_key != nexus_state["eventKey"].lower():
            return jsonify({"error": "History event key does not match the selected event."}), 409
        match_history[:] = [
            existing for existing in match_history if existing.get("matchId") != entry["matchId"]
        ]
        match_history.append(deepcopy(entry))
        persist_pit_state_locked()
        return jsonify({"ok": True, "history": deepcopy(match_history)})


@app.delete("/api/history")
def clear_history():
    with nexus_lock:
        match_history.clear()
        persist_pit_state_locked()
    return jsonify({"ok": True, "history": []})


def numeric_request_value() -> float:
    payload = request.get_json(silent=True) or {}
    value = payload.get("value")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("value must be numeric")
    return float(value)


@app.post("/api/trim/rpm")
def trim_rpm():
    try:
        value = numeric_request_value()
    except ValueError as error:
        return jsonify({"ok": False, "error": str(error)}), 400
    rpm_trim_publisher.set(value)
    return jsonify({"ok": True, "value": value})


@app.post("/api/trim/angle")
def trim_angle():
    try:
        value = numeric_request_value()
    except ValueError as error:
        return jsonify({"ok": False, "error": str(error)}), 400
    angle_trim_publisher.set(value)
    return jsonify({"ok": True, "value": value})


if __name__ == "__main__":
    poll_thread = threading.Thread(
        target=poll_networktables,
        name="nt4-poller",
        daemon=True,
    )
    poll_thread.start()
    nexus_thread = threading.Thread(
        target=nexus_poll_loop,
        name="nexus-poller",
        daemon=True,
    )
    nexus_thread.start()
    print(
        f"Telemetry bridge listening on http://localhost:3002 "
        f"(robot {ROBOT_IP or f'team {TEAM_NUMBER}'})",
        flush=True,
    )
    app.run(host=os.getenv("BRIDGE_HOST", "127.0.0.1"), port=3002, threaded=True, debug=False)
