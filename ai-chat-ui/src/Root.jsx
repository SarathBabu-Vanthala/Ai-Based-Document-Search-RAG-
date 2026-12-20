import { useCallback, useEffect, useState } from 'react';
import App from './App';
import PageIntro from './components/PageIntro';
import WelcomeScreen from './components/WelcomeScreen';

const CONFIG_KEY = 'knowledgeai_config_v2';
const THEME_KEY = 'knowledgeai_theme_wunder_v1';

export default function Root() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false; // Default to crisp WunderUI white + sky-blue theme
  });

  const [config, setConfig] = useState(() => {
    try {
      const saved = localStorage.getItem(CONFIG_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [darkMode]);

  const [pendingPrompt, setPendingPrompt] = useState('');
  const [appRevealed, setAppRevealed] = useState(false);
  const handleRevealStart = useCallback(() => setAppRevealed(true), []);

  const handleGetStarted = (nextConfig, initialPrompt = '') => {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(nextConfig));
    } catch {
      // Ignore storage errors
    }
    setPendingPrompt(initialPrompt);
    setConfig(nextConfig);
  };

  const handleUpdateConfig = (nextConfig) => {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(nextConfig));
    } catch {
      // Ignore storage errors
    }
    setConfig(nextConfig);
  };

  const revealClass = appRevealed
    ? 'opacity-100 translate-y-0 transition-all duration-500 ease-out'
    : 'opacity-0 translate-y-2 pointer-events-none';

  if (!config) {
    return (
      <>
        <PageIntro onRevealStart={handleRevealStart} />
        <div className={revealClass}>
          <WelcomeScreen
            darkMode={darkMode}
            onToggleTheme={() => setDarkMode((d) => !d)}
            onGetStarted={handleGetStarted}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <PageIntro onRevealStart={handleRevealStart} />
      <div className={`h-full ${revealClass}`}>
        <App
          userConfig={config}
          onUpdateConfig={handleUpdateConfig}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          initialPrompt={pendingPrompt}
          onConsumeInitialPrompt={() => setPendingPrompt('')}
          onGoHome={() => {
            localStorage.removeItem(CONFIG_KEY);
            setConfig(null);
          }}
        />
      </div>
    </>
  );
}
