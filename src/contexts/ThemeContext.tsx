import React, { createContext, useContext, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';

type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY_PREFIX = 'sapa-ui-theme';

const getStorageKey = (userId: string): string => `${STORAGE_KEY_PREFIX}:${userId}`;

const getStoredTheme = (storageKey: string | null): Theme | null => {
  if (typeof window === 'undefined' || !storageKey) return null;
  const stored = window.localStorage.getItem(storageKey);
  return stored === 'light' || stored === 'dark' ? stored : null;
};

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const storageKey = useMemo(() => (user?.id ? getStorageKey(user.id) : null), [user?.id]);
  const [theme, setThemeState] = useState<Theme>('light');

  useEffect(() => {
    if (loading) return;
    const nextTheme = getStoredTheme(storageKey) ?? 'light';
    setThemeState(nextTheme);
  }, [loading, storageKey]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    if (storageKey) {
      window.localStorage.setItem(storageKey, theme);
    }
  }, [theme, storageKey]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState(prev => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const value: ThemeContextValue = {
    theme,
    setTheme,
    toggleTheme,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
