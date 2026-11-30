import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { ThemeProvider, THEME_STORAGE_KEY, parseThemeMode, useTheme } from '@/providers/ThemeProvider';
import { lightPalette, darkPalette } from '@/theme/colors';
import { secureStorage } from '@/lib/secureStorage';

jest.mock('@/lib/secureStorage', () => ({
  secureStorage: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));

const holder: { api: ReturnType<typeof useTheme> } = { api: undefined as never };
function Probe() {
  const theme = useTheme();
  useEffect(() => {
    holder.api = theme;
  });
  return <Text>{theme.mode}:{theme.colors.primary}</Text>;
}

beforeEach(() => {
  jest.clearAllMocks();
  (secureStorage.getItem as jest.Mock).mockResolvedValue(null);
  (secureStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('ThemeProvider', () => {
  it('defaults to the light theme', async () => {
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByText(`light:${lightPalette.primary}`)).toBeTruthy();
    expect(holder.api.isDark).toBe(false);
    expect(lightPalette.primary).toBe('#323D25');
  });

  it('switches to dark and saves the choice', async () => {
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await act(async () => holder.api.setMode('dark'));
    expect(holder.api.isDark).toBe(true);
    expect(holder.api.colors).toBe(darkPalette);
    expect(secureStorage.setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'dark');
  });

  it('restores a saved choice', async () => {
    (secureStorage.getItem as jest.Mock).mockResolvedValue('dark');
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await act(async () => {});
    expect(holder.api.mode).toBe('dark');
  });

  it('ignores junk values', () => {
    expect(parseThemeMode('purple')).toBe('light');
    expect(parseThemeMode(null)).toBe('light');
    expect(parseThemeMode('system')).toBe('system');
  });
});
