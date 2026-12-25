import { useEffect, useState } from 'react';

function initialDarkMode() {
  try {
    const preference = window.localStorage.getItem('powercircle-theme');
    if (preference) return preference === 'dark';
  } catch { /* Continue with the existing document/system preference. */ }
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) return true;
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}

export function useThemeMode() {
  const [darkMode, setDarkMode] = useState(initialDarkMode);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try { window.localStorage.setItem('powercircle-theme', darkMode ? 'dark' : 'light'); } catch { /* Theme still works until the page reloads. */ }
  }, [darkMode]);
  return { darkMode, toggleDarkMode: () => setDarkMode((current) => !current) };
}
