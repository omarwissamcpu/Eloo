import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { saveCrash, takeLastCrash } from './src/crash';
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

/** If a screen fails, show what happened (so testers can send a screenshot) instead of closing. */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: any) {
    return { error: `${e?.name || 'Error'}: ${e?.message || String(e)}\n${String(e?.stack || '').split('\n').slice(0, 8).join('\n')}` };
  }
  componentDidCatch() {
    if (this.state.error) saveCrash(this.state.error);
    SplashScreen.hideAsync().catch(() => {});
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <CrashNote text={this.state.error} onClose={() => this.setState({ error: null })} />;
  }
}

function CrashNote({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#12262E', padding: 24, paddingTop: 64 }}>
      <Text style={{ color: '#68DBC0', fontSize: 22, fontWeight: '700', marginBottom: 8 }}>eloo hit a problem</Text>
      <Text style={{ color: '#FFFFFF', fontSize: 15, marginBottom: 16 }}>Please send a screenshot of this screen. / أرسل لقطة شاشة لهذه الصفحة.</Text>
      <ScrollView style={{ flex: 1, backgroundColor: '#0B1A20', borderRadius: 12, padding: 12 }}>
        <Text selectable style={{ color: '#E6EEEC', fontSize: 12, fontFamily: 'monospace' }}>{text}</Text>
      </ScrollView>
      <Pressable onPress={onClose} style={{ marginTop: 16, height: 52, borderRadius: 16, backgroundColor: '#68DBC0', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#12262E', fontSize: 17, fontWeight: '700' }}>Continue / متابعة</Text>
      </Pressable>
    </View>
  );
}

/** Shows the previous launch's crash once (test builds), then the app. */
function LastCrash({ children }: { children: React.ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    takeLastCrash().then(setText);
  }, []);
  if (text) return <CrashNote text={text} onClose={() => setText(null)} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
    <LastCrash>
    <SafeAreaProvider>
      <SettingsProvider>
        <SessionProvider>
          <Root />
        </SessionProvider>
      </SettingsProvider>
    </SafeAreaProvider>
    </LastCrash>
    </ErrorBoundary>
  );
}
