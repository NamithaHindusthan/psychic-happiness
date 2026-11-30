import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockReplace = jest.fn();
const mockMutate = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: mockReplace, push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ profile: { id: 'me' }, isAdmin: false }) }));
jest.mock('@/features/people/api', () => ({
  useDirectory: () => ({
    active: [
      { id: 'me', full_name: 'Me Myself', email: 'me@x.com' },
      { id: 'u2', full_name: 'Asha Rao', email: 'asha@x.com' },
    ],
    nameOf: (id: string | null) => (id === 'me' ? 'Me Myself' : id === 'u2' ? 'Asha Rao' : ''),
  }),
}));
jest.mock('@/features/tasks/api', () => ({
  useProjects: () => ({
    isSuccess: true,
    data: [
      { id: 'p1', name: 'Website', color: '#323D25', archived: false },
      { id: 'p2', name: 'Launch', color: '#B08D4A', archived: false },
    ],
  }),
  useCreateTask: () => ({ mutate: mockMutate, isPending: false }),
}));

import NewTaskScreen from '@/app/(app)/task/new';
import { ThemeProvider } from '@/providers/ThemeProvider';

const ui = () => (
  <ThemeProvider>
    <NewTaskScreen />
  </ThemeProvider>
);

beforeEach(() => jest.clearAllMocks());

describe('New task screen', () => {
  it('asks for a title first and does not create without one', async () => {
    await render(ui());
    await fireEvent.press(screen.getByText('Create task'));
    expect(screen.getByText('Give the task a title.')).toBeTruthy();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('creates a task from just a title, defaulting to the first project and to me', async () => {
    await render(ui());
    await fireEvent.changeText(screen.getByPlaceholderText('Task title'), '  Write the homepage ');
    await fireEvent.press(screen.getByText('Create task'));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const input = mockMutate.mock.calls[0][0];
    expect(input).toMatchObject({ project_id: 'p1', title: '  Write the homepage ', assignee_ids: ['me'], priority: 'medium', due_date: null });
  });

  it('lets you pick project, people, quick due date and priority with one tap each', async () => {
    await render(ui());
    await fireEvent.changeText(screen.getByPlaceholderText('Task title'), 'Plan launch');
    await fireEvent.press(screen.getByText('Launch'));
    await fireEvent.press(screen.getByText('Asha Rao'));
    await fireEvent.press(screen.getByText('Me')); // un-assign myself
    await fireEvent.press(screen.getByText('Tomorrow'));
    await fireEvent.press(screen.getByText('Urgent'));
    await fireEvent.press(screen.getByText('Create task'));
    const input = mockMutate.mock.calls[0][0];
    expect(input).toMatchObject({ project_id: 'p2', assignee_ids: ['u2'], priority: 'urgent' });
    expect(input.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps reviewer, start date, labels and notes under "More details"', async () => {
    await render(ui());
    expect(screen.queryByText('Reviewer')).toBeNull();
    await fireEvent.press(screen.getByText('More details'));
    expect(screen.getByText('Reviewer')).toBeTruthy();
    expect(screen.getByText('Start date')).toBeTruthy();
  });
});
