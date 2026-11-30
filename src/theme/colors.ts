/**
 * TaskNest palette: deep olive (#323D25) with warm cream, brass and sage.
 * Every text/background pair used by the UI is checked for WCAG AA contrast
 * in __tests__/colors.test.ts.
 */
export type Palette = {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  accent: string; // decorative only (chips, highlights); never used for body text
  accentSoft: string;
  link: string;
  danger: string;
  dangerSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  inputBackground: string;
  placeholder: string;
  overlay: string;
};

export const lightPalette: Palette = {
  background: '#F6F4EC',
  surface: '#FFFFFF',
  surfaceAlt: '#EAE7D9',
  border: '#D9D4BF',
  text: '#1C2216',
  textMuted: '#596049',
  primary: '#323D25',
  primaryPressed: '#232B19',
  onPrimary: '#FFFFFF',
  accent: '#B08D4A',
  accentSoft: '#EFE5C8',
  link: '#4A5E2B',
  danger: '#A62E26',
  dangerSoft: '#F9E3E0',
  success: '#2E6B3E',
  successSoft: '#E1F0E4',
  warning: '#8A5A00',
  inputBackground: '#FFFFFF',
  placeholder: '#6F7560',
  overlay: 'rgba(28, 34, 22, 0.5)',
};

export const darkPalette: Palette = {
  background: '#12150E',
  surface: '#1B2014',
  surfaceAlt: '#252B1C',
  border: '#363E2A',
  text: '#EEF1E3',
  textMuted: '#A8B098',
  primary: '#B9C98C',
  primaryPressed: '#A4B576',
  onPrimary: '#1A2210',
  accent: '#D2B26B',
  accentSoft: '#322D1B',
  link: '#C9D89B',
  danger: '#F2958D',
  dangerSoft: '#3E1F1C',
  success: '#86CF9A',
  successSoft: '#1D3324',
  warning: '#E6B24D',
  inputBackground: '#171B10',
  placeholder: '#939B84',
  overlay: 'rgba(0, 0, 0, 0.6)',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

/** Android ships a real serif ("serif"); used sparingly for the brand and big titles. */
export const fonts = {
  display: 'serif',
} as const;
