import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { Board } from '@/components/tasks/Board';
import { CalendarGrid } from '@/components/tasks/CalendarGrid';
import { DatePickerSheet, PersonPicker } from '@/components/tasks/Pickers';
import { TaskCard } from '@/components/tasks/TaskCard';
import type { Profile } from '@/features/auth/types';
import type { Task } from '@/features/tasks/types';
import { ThemeProvider } from '@/providers/ThemeProvider';

const wrap = (ui: React.ReactElement) => <ThemeProvider>{ui}</ThemeProvider>;

const base: Task = {
  id: 't1',
  project_id: 'p1',
  title: 'Write homepage',
  description: '',
  status: 'todo',
  priority: 'urgent',
  start_date: null,
  due_date: '2000-01-01',
  reviewer_id: null,
  labels: ['design'],
  created_by: null,
  completed_at: null,
  created_at: '2030-01-01T00:00:00Z',
  updated_at: '2030-01-01T00:00:00Z',
  assignee_ids: ['u1', 'u2'],
  assignments: [],
  updated_by: null,
  parent_id: null,
};
const names: Record<string, string> = { u1: 'Asha Rao', u2: 'Ben Kumar' };
const nameOf = (id: string) => names[id] ?? '';

describe('TaskCard', () => {
  it('shows title, status, priority, label and flags overdue work', async () => {
    await render(wrap(<TaskCard task={base} nameOf={nameOf} />));
    expect(screen.getByText('Write homepage')).toBeTruthy();
    expect(screen.getByText('To Do')).toBeTruthy();
    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.getByText('design')).toBeTruthy();
    expect(screen.getByText('AR')).toBeTruthy();
  });
  it('shows who assigned it and who updated it last', async () => {
    const t: Task = { ...base, created_by: 'u1', updated_by: 'u2', updated_at: new Date().toISOString() };
    await render(wrap(<TaskCard task={t} nameOf={nameOf} />));
    expect(screen.getByText('From Asha Rao · updated just now by Ben Kumar')).toBeTruthy();
  });
  it('shows subtask progress and the main task for a subtask', async () => {
    await render(wrap(<TaskCard task={base} progress={{ done: 2, total: 5 }} nameOf={nameOf} />));
    expect(screen.getByText('Subtasks 2/5 done')).toBeTruthy();
    await render(wrap(<TaskCard task={{ ...base, parent_id: 'x' }} parentTitle="Launch campaign" nameOf={nameOf} />));
    expect(screen.getByText('Subtask of Launch campaign')).toBeTruthy();
  });
  it('opens when pressed', async () => {
    const onPress = jest.fn();
    await render(wrap(<TaskCard task={base} nameOf={nameOf} onPress={onPress} />));
    await fireEvent.press(screen.getByLabelText('Write homepage, To Do'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('CalendarGrid', () => {
  it('shows the month, selects a day and goes to the next month', async () => {
    const onSelect = jest.fn();
    const onMonthChange = jest.fn();
    await render(
      wrap(
        <CalendarGrid year={2030} month={0} onMonthChange={onMonthChange} onSelect={onSelect} marks={{ '2030-01-15': { count: 2, overdue: false } }} />,
      ),
    );
    expect(screen.getByText('January 2030')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('2030-01-15, 2 tasks'));
    expect(onSelect).toHaveBeenCalledWith('2030-01-15');
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(onMonthChange).toHaveBeenCalledWith(1);
  });
});

describe('DatePickerSheet', () => {
  it('picks a day, but refuses one before the minimum', async () => {
    const onChange = jest.fn();
    const onClose = jest.fn();
    await render(
      wrap(<DatePickerSheet visible title="Due date" value="2030-01-20" min="2030-01-10" onClose={onClose} onChange={onChange} />),
    );
    await fireEvent.press(screen.getByLabelText('2030-01-05'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Pick a day on or after/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('2030-01-25'));
    expect(onChange).toHaveBeenCalledWith('2030-01-25');
    expect(onClose).toHaveBeenCalled();
  });
  it('can clear the date', async () => {
    const onChange = jest.fn();
    await render(wrap(<DatePickerSheet visible title="Due date" value="2030-01-20" onClose={jest.fn()} onChange={onChange} />));
    await fireEvent.press(screen.getByText('Clear date'));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});

describe('PersonPicker', () => {
  const people = [
    { id: 'u1', email: 'a@x.co', full_name: 'Asha Rao', avatar_url: null, role: 'member', is_active: true, created_at: '' },
    { id: 'u2', email: 'b@x.co', full_name: 'Ben Kumar', avatar_url: null, role: 'member', is_active: true, created_at: '' },
  ] as Profile[];
  it('toggles people in multi-select mode', async () => {
    const onChange = jest.fn();
    await render(wrap(<PersonPicker visible title="Assign to" people={people} selected={['u1']} multiple onClose={jest.fn()} onChange={onChange} />));
    await fireEvent.press(screen.getByText('Ben Kumar'));
    expect(onChange).toHaveBeenLastCalledWith(['u1', 'u2']);
    await fireEvent.press(screen.getByText('Asha Rao'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
  it('single-select closes and can choose no one', async () => {
    const onChange = jest.fn();
    const onClose = jest.fn();
    await render(wrap(<PersonPicker visible title="Reviewer" people={people} selected={[]} multiple={false} allowNone onClose={onClose} onChange={onChange} />));
    await fireEvent.press(screen.getByText('Ben Kumar'));
    expect(onChange).toHaveBeenCalledWith(['u2']);
    expect(onClose).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('No one'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('Board', () => {
  const tasks: Task[] = [
    { ...base, id: 't1', title: 'Alpha', status: 'todo' },
    { ...base, id: 't2', title: 'Beta', status: 'in_review', due_date: null },
  ];
  const extras = () => ({});

  it('shows every column with its tasks', async () => {
    await render(wrap(<Board tasks={tasks} extras={extras} nameOf={nameOf} onOpen={jest.fn()} onMove={jest.fn()} />));
    for (const label of ['To Do', 'In Progress', 'In Review', 'Done']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('Beta')).toBeTruthy();
  });

  it('opens a task when tapped', async () => {
    const onOpen = jest.fn();
    await render(wrap(<Board tasks={tasks} extras={extras} nameOf={nameOf} onOpen={onOpen} onMove={jest.fn()} />));
    await fireEvent.press(screen.getByLabelText('Alpha, To Do'));
    expect(onOpen).toHaveBeenCalledWith('t1');
  });

  it('moves a task when it is pressed, held, dragged onto another column and released', async () => {
    const onMove = jest.fn();
    await render(wrap(<Board tasks={tasks} extras={extras} nameOf={nameOf} onOpen={jest.fn()} onMove={onMove} />));
    const card = screen.getByLabelText('Alpha, To Do');
    await fireEvent(card, 'longPress', { nativeEvent: { pageX: 40, pageY: 200 } });
    // Third column (In Review): 16px padding + two columns of (width + 12px gap) in.
    const x = 16 + 332 * 2 + 20;
    await fireEvent(card, 'touchMove', { nativeEvent: { pageX: x, pageY: 210 } });
    await fireEvent(card, 'touchEnd', { nativeEvent: { pageX: x, pageY: 210 } });
    expect(onMove).toHaveBeenCalledWith('t1', 'in_review');
  });

  it('does nothing when a task is dropped back on its own column', async () => {
    const onMove = jest.fn();
    await render(wrap(<Board tasks={tasks} extras={extras} nameOf={nameOf} onOpen={jest.fn()} onMove={onMove} />));
    const card = screen.getByLabelText('Alpha, To Do');
    await fireEvent(card, 'longPress', { nativeEvent: { pageX: 40, pageY: 200 } });
    await fireEvent(card, 'touchEnd', { nativeEvent: { pageX: 60, pageY: 200 } });
    expect(onMove).not.toHaveBeenCalled();
  });
});
