import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsProvider, useSettings } from './src/state/settings';
import { SessionProvider, useSession } from './src/state/session';
import { Onboarding } from './src/screens/Onboarding';
import { MapScreen } from './src/screens/MapScreen';

// Keep the Mint splash (brand p. 36) up until settings and session have loaded.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 400, fade: true });

function Root() {
  const settings = useSettings();
  const session = useSession();
  const [onboarding, setOnboarding] = useState<boolean | null>(null);

  // Decide once both stores have loaded; go back to onboarding after sign-out.
  useEffect(() => {
    if (!settings.ready || !session.ready) return;
    if (onboarding === null) setOnboarding(!session.token || !settings.lang);
    else if (!session.token) setOnboarding(true);
  }, [settings.ready, session.ready, session.token, settings.lang, onboarding]);

  useEffect(() => {
    if (onboarding !== null) SplashScreen.hideAsync().catch(() => {});
  }, [onboarding]);

  if (onboarding === null) return <View style={{ flex: 1, backgroundColor: '#68DBC0' }} />;

  return (
    <>
      <StatusBar style={onboarding || settings.scheme === 'dark' ? 'light' : 'dark'} />
      {onboarding ? <Onboarding onDone={() => setOnboarding(false)} /> : <MapScreen />}
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <SessionProvider>
          <Root />
        </SessionProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
