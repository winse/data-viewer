import React from 'react';
import { useIsDarkTheme } from '../hooks/useTheme';
import { I18nProvider } from '../i18n';

export interface ThemedShellProps {
  children: React.ReactNode;
  locale?: string;
  className?: string;
}

export const ThemedShell: React.FC<ThemedShellProps> = ({ children, locale, className = '' }) => {
  const isDark = useIsDarkTheme();
  return (
    <I18nProvider initialLocale={locale}>
      <div
        className={`data-viewer-theme-root ${isDark ? 'bp6-dark vscode-dark' : 'vscode-light'} ${className}`}
        style={{ width: '100%', height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
      >
        {children}
      </div>
    </I18nProvider>
  );
};
