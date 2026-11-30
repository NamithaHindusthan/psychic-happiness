import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { secureStorage } from '@/lib/secureStorage';
import { darkPalette, lightPalette, type Palette } from '@/theme/colors';

export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'tasknest.themeMode';
export const DEFAULT_THEME_MODE: ThemeMode = 'light';

export function parseThemeMode(value: string | null | undefined): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : DEFAULT_THEME_MODE;
}

type ThemeValue = {
  colors: Palette;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeValue>({
  colors: lightPalette,
  isDark: false,
  mode: DEFAULT_THEME_MODE,
  setMode: () => {},
});

export function ThemeProvider({ children, initialMode }: { children: ReactNode; initialMode?: ThemeMode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(initialMode ?? DEFAULT_THEME_MODE);

  // Restore the saved choice (light is used until it has loaded, and if nothing was saved).
  useEffect(() => {
    if (initialMode) return;
    let active = true;
    void secureStorage.getItem(THEME_STORAGE_KEY).then((saved) => {
      if (active && saved) setModeState(parseThemeMode(saved));
    });
    return () => {
      active = false;
    };
  }, [initialMode]);

  // Make system pieces (alerts, keyboards, scrollbars) follow the choice too.
  useEffect(() => {
    try {
      Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
    } catch {
      // Not available in some environments (tests); the palette below still applies.
    }
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void secureStorage.setItem(THEME_STORAGE_KEY, next);
  }, []);

  const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
  const value = useMemo<ThemeValue>(
    () => ({ isDark, colors: isDark ? darkPalette : lightPalette, mode, setMode }),
    [isDark, mode, setMode],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
