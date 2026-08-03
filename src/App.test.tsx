import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

beforeEach(() => {
  window.localStorage.clear();
});

test('renders the Team 6560 three-column pit dashboard', () => {
  render(<App />);

  expect(screen.getByRole('button', { name: 'Pit' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Analysis / Replay' })).toBeInTheDocument();

  expect(screen.getByText('CHARGING PIT')).toBeInTheDocument();
  expect(screen.getByText(/FRC Team 6560 \| CHARGING CHAMPIONS Robotics/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'ROBOT TELEMETRY' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'MATCH SCHEDULE' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'PRE-MATCH CHECKLIST' })).toBeInTheDocument();
  expect(screen.getByText('DETAILED CAN DEVICE INVENTORY')).toBeInTheDocument();
  expect(screen.getByText('NETWORK SUMMARY')).toBeInTheDocument();
  ['Hood', 'Turret', 'Shooter', 'Intake', 'Feeder'].forEach((subsystem) => {
    expect(screen.getByRole('heading', { name: subsystem })).toBeInTheDocument();
  });
  expect(screen.getByText('SWERVE DRIVE')).toBeInTheDocument();
  ['Front Left', 'Front Right', 'Back Left', 'Back Right'].forEach((module) => {
    expect(screen.getByRole('heading', { name: module })).toBeInTheDocument();
  });
  expect(screen.getAllByText('Drive Motor')).toHaveLength(4);
  expect(screen.getAllByText('Steer Motor')).toHaveLength(4);
  [
    'Absolute Encoder',
    'Left Flywheel',
    'Right Flywheel',
    'Left Motor',
    'Right Motor',
    'Pan',
    'Pusher',
    'Floor',
  ].forEach((device) => {
    expect(screen.getAllByText(device).length).toBeGreaterThan(0);
  });
  [14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25].forEach((canId) => {
    expect(screen.getByText(`CAN ID ${canId}`)).toBeInTheDocument();
  });
  expect(screen.getByText('BATTERY ROTATION')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mark Checklist as Complete' })).toBeDisabled();
});

test('requires every checklist item and a reviewer name before sign-off', () => {
  render(<App />);
  const submit = screen.getByRole('button', { name: 'Mark Checklist as Complete' });

  screen.getAllByRole('checkbox').forEach((checkbox) => fireEvent.click(checkbox));
  expect(submit).toBeDisabled();

  fireEvent.change(screen.getByLabelText('Reviewer Name'), { target: { value: 'Alex' } });
  expect(submit).toBeEnabled();
});

test('edits battery rotation from settings and updates the active checklist', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

  expect(screen.getByRole('dialog', { name: 'SETTINGS' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Bat-2' }));

  expect(screen.getByText('Load Match Battery: Bat-3')).toBeInTheDocument();
});
