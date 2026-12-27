import { Stack } from 'expo-router';

/** Welcome is declared first so it is the screen a signed-out launch opens (UX_SPEC §6). */
export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="create-account" />
      <Stack.Screen name="sign-in" />
    </Stack>
  );
}
