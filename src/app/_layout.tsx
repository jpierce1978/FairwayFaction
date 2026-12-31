import '../global.css';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BackupNotice } from '@/components/BackupNotice';
import { LoadingState } from '@/components/ui';
import { useThemeColors } from '@/hooks/useThemeColors';
import { AppProviders } from '@/providers/AppProviders';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Auth gating via protected route groups. Which group is reachable is decided in one
 * place from AuthStatus; individual screens never check "is the user signed in".
 */
function RootNavigator() {
  const { status } = useAuth();
  const colors = useThemeColors();
  if (status === 'loading') return <LoadingState label="Signing you in…" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.content,
      }}
    >
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needsProfile'}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="games/index" options={{ headerShown: false }} />
        <Stack.Screen name="games/[gameId]" options={{ headerShown: false }} />
        <Stack.Screen name="round/[roundId]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="start-round" />
        <Stack.Screen name="faction/[factionId]" options={{ headerShown: true, title: 'Group' }} />
        <Stack.Screen name="faction/new" options={{ headerShown: true, title: 'New Group' }} />
        <Stack.Screen
          name="faction/edit/[factionId]"
          options={{ headerShown: true, title: 'Edit Group' }}
        />
        <Stack.Screen
          name="round-group/[roundId]"
          options={{ headerShown: true, title: 'Counts For' }}
        />
        <Stack.Screen
          name="round-preview/[scheduledRoundId]"
          options={{ headerShown: true, title: 'Round' }}
        />
        <Stack.Screen
          name="round-check/[roundId]"
          options={{ headerShown: true, title: 'Round Check' }}
        />
        <Stack.Screen name="round-pars/[roundId]" options={{ headerShown: true, title: 'Pars' }} />
        <Stack.Screen
          name="round-results/[roundId]"
          options={{ headerShown: true, title: 'Results' }}
        />
        <Stack.Screen name="my-bag" options={{ headerShown: true, title: 'My Bag' }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
        <Stack.Screen
          name="statistics/index"
          options={{ headerShown: true, title: 'Statistics' }}
        />
        <Stack.Screen
          name="statistics/standings"
          options={{ headerShown: true, title: 'Standings' }}
        />
        <Stack.Screen
          name="statistics/[personId]"
          options={{ headerShown: true, title: 'Golfer' }}
        />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AppProviders>
      <StatusBar style="auto" />
      <BackupNotice />
      <RootNavigator />
    </AppProviders>
  );
}
