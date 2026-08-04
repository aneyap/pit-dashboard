import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';

const WORKFLOW_KEY = 'nexus-pitbeacon-match-workflow-v1';
const CONFIG_KEY = 'nexus-pitbeacon-config-v1';

const oldHistory = {
  id: 'old-entry',
  matchId: '2025old:QM 1',
  matchLabel: 'QM 1',
  timestamp: '2025-01-01T00:00:00.000Z',
  reviewer: 'Pit Crew',
  status: 'Completed',
  battery: 'Bat-1',
  completedTasks: 5,
  totalTasks: 5,
};

function seedHistory() {
  window.localStorage.setItem(
    WORKFLOW_KEY,
    JSON.stringify({
      batteryOrder: ['Bat-1', 'Bat-2', 'Bat-3'],
      batteryCursor: 1,
      current: null,
      history: [oldHistory],
    }),
  );
}

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 400, statusText = '') {
  return Promise.resolve({
    ok,
    status,
    statusText,
    text: () => Promise.resolve(JSON.stringify(body)),
  } as Response);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('submits a Nexus event search and clears prior-event browser history', async () => {
  seedHistory();
  const nexusEvent = {
    eventKey: '2026cafr',
    dataAsOfTime: Date.now(),
    matches: [
      {
        label: 'QM 42',
        status: 'Scheduled',
        redTeams: ['6560', '1', '2'],
        blueTeams: ['3', '4', '5'],
        times: { estimatedStartTime: Date.now() + 60_000 },
      },
    ],
  };
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    if (url.endsWith('/api/nexus/event') && init?.method === 'POST') {
      return jsonResponse({ event: nexusEvent, eventChanged: true, history: [] });
    }
    if (url.includes('/api/nexus/event/')) return jsonResponse(nexusEvent);
    if (url.endsWith('/api/history')) return jsonResponse({ eventKey: '2026cafr', history: [] });
    return jsonResponse({});
  });

  render(<App />);
  fireEvent.change(screen.getByLabelText('Nexus event key'), {
    target: { value: '2026cafr' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'SEARCH' }));

  await waitFor(() => expect(screen.getAllByText('QM 42')).toHaveLength(2));
  expect(fetchMock).toHaveBeenCalledWith(
    'https://pit-backend-6560.loca.lt/api/nexus/event',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Bypass-Tunnel-Reminder': 'true' }),
      body: JSON.stringify({ event_key: '2026cafr' }),
    }),
  );

  fireEvent.click(screen.getByRole('button', { name: 'History' }));
  expect(screen.getByText('No match records yet')).toBeInTheDocument();
});

test('shows match results and expands completed alliance, score, and RP details', async () => {
  window.localStorage.setItem(
    CONFIG_KEY,
    JSON.stringify({ eventKey: '2024test', teamNumber: '6560' }),
  );
  const completedEvent = {
    eventKey: '2024test',
    dataAsOfTime: Date.now(),
    matches: [
      {
        label: 'QM 7',
        status: 'Completed',
        redTeams: ['6560', '1', '2'],
        blueTeams: ['3', '4', '5'],
        alliances: {
          red: { team_keys: ['frc6560', 'frc1', 'frc2'], score: 120 },
          blue: { team_keys: ['frc3', 'frc4', 'frc5'], score: 95 },
        },
        winning_alliance: 'red',
        score_breakdown: { red: { rp: 3 }, blue: { rp: 1 } },
      },
    ],
  };
  jest.spyOn(global, 'fetch').mockImplementation((input) => {
    const url = String(input);
    if (url.includes('/api/nexus/event/')) return jsonResponse(completedEvent);
    if (url.endsWith('/api/history')) return jsonResponse({ eventKey: '2024test', history: [] });
    return jsonResponse({});
  });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /COMPLETED MATCHES \+\s+1/ }));

  const completedMatch = screen.getByRole('button', { name: /QM 7 Completed WIN/ });
  expect(completedMatch).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(completedMatch);

  expect(completedMatch).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Red Alliance')).toBeInTheDocument();
  expect(screen.getByText('Blue Alliance')).toBeInTheDocument();
  expect(screen.getByText(/120.*95/)).toBeInTheDocument();
  expect(screen.getByText('3 RP')).toBeInTheDocument();
});

test('submits a custom alphanumeric event key and displays the backend response', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    if (url.endsWith('/api/nexus/event') && init?.method === 'POST') {
      return jsonResponse({ error: 'Not Found' }, false, 404, 'Not Found');
    }
    return jsonResponse({});
  });

  render(<App />);
  fireEvent.change(screen.getByLabelText('Nexus event key'), {
    target: { value: 'Offseason123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'SEARCH' }));

  expect(await screen.findByText('Error 404: Not Found')).toBeInTheDocument();
  expect(screen.queryByText(/Enter a valid Nexus event key/i)).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    'https://pit-backend-6560.loca.lt/api/nexus/event',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Bypass-Tunnel-Reminder': 'true' }),
      body: JSON.stringify({ event_key: 'offseason123' }),
    }),
  );
});

test('manually clears reactive frontend history and calls the backend delete API', async () => {
  seedHistory();
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() => jsonResponse({ ok: true, history: [] }));

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'History' }));
  expect(screen.getByText('QM 1')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Clear History' }));
  expect(screen.getByText('No match records yet')).toBeInTheDocument();
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      'https://pit-backend-6560.loca.lt/api/history',
      {
        method: 'DELETE',
        headers: { 'Bypass-Tunnel-Reminder': 'true' },
      },
    ),
  );
});

test('displays the backend HTTP status and Nexus error detail', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    if (url.endsWith('/api/nexus/event') && init?.method === 'POST') {
      return jsonResponse({ error: 'Unauthorized' }, false, 401, 'Unauthorized');
    }
    return jsonResponse({});
  });

  render(<App />);
  fireEvent.change(screen.getByLabelText('Nexus event key'), {
    target: { value: '2026cafr' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'SEARCH' }));

  expect(await screen.findByText('Error 401: Unauthorized')).toBeInTheDocument();
  expect(console.error).toHaveBeenCalledWith(
    'Nexus event search failed:',
    'Error 401: Unauthorized',
    expect.any(Error),
  );
});

test('displays a browser network failure instead of generic fetch text', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

  render(<App />);
  fireEvent.change(screen.getByLabelText('Nexus event key'), {
    target: { value: '2026cafr' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'SEARCH' }));

  expect(await screen.findByText('Network Error: Failed to fetch')).toBeInTheDocument();
  expect(console.error).toHaveBeenCalled();
});
