import { View } from 'react-native';
import Constants from 'expo-constants';
import { Card, Screen, Text } from '@/components/ui';
import { readBuildInfo } from '@/domains/build';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="label" selectable>
        {value}
      </Text>
    </View>
  );
}

/** Settings holds only what exists so far: which build is running. */
export function SettingsScreen() {
  const { isDevelopmentMock } = useAuth();
  const { deviceId } = useServices();
  const build = readBuildInfo(Constants.expoConfig);
  return (
    <Screen topInset={false}>
      <Card className="gap-3">
        <Text variant="heading">About This Build</Text>
        <Row label="Version" value={build.version} />
        <Row label="Commit" value={build.commit} />
        <Row label="Branch" value={build.branch} />
      </Card>
      {__DEV__ ? (
        <Card className="gap-3">
          <Text variant="heading">Development</Text>
          <Row
            label="Sign-in"
            value={isDevelopmentMock ? 'On this phone only (no cloud account)' : 'Supabase'}
          />
          <Row label="Device" value={deviceId.slice(0, 8)} />
        </Card>
      ) : null}
    </Screen>
  );
}
