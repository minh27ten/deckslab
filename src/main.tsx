import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { APP_VERSION, IS_FULL_EDITION } from './core/edition.ts';
import { formatSplashBadge, initBootSplash } from './core/splashScreen.ts';
import './fonts.ts';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

initBootSplash({
  badgeText: formatSplashBadge(APP_VERSION, IS_FULL_EDITION),
});
