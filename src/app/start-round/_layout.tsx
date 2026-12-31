import { Stack } from 'expo-router';
import { useThemeColors } from '@/hooks/useThemeColors';
import { StartRoundProvider } from '@/providers/StartRoundProvider';

/** Start Round (UX_SPEC §13-17). The setup lives in the provider, so it is gone once the flow closes. */
export default function StartRoundLayout() {
  const colors = useThemeColors();
  return (
    <StartRoundProvider>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.primary,
          headerTitleStyle: { color: colors.content },
          headerBackTitle: 'Back',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="course" options={{ title: 'Course' }} />
        <Stack.Screen name="new-course" options={{ title: 'Add a Course' }} />
        <Stack.Screen name="pars" options={{ title: 'Pars' }} />
        <Stack.Screen name="players" options={{ title: 'Players' }} />
        <Stack.Screen name="groups" options={{ title: 'Playing Groups' }} />
        <Stack.Screen name="games" options={{ title: 'Games' }} />
        <Stack.Screen name="teams" options={{ title: 'Teams' }} />
        <Stack.Screen name="bogey" options={{ title: 'Bogey' }} />
      </Stack>
    </StartRoundProvider>
  );
}
