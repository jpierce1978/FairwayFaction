import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Button, Card, Screen, Text } from '@/components/ui';
import { readBuildInfo } from '@/domains/build';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { MutationStatus } from '@/infrastructure/sync/types';

export function MeScreen() {
  const router = useRouter();
  const { profile, session, signOut } = useAuth();
  const { mutationQueue, db } = useServices();
  const build = readBuildInfo(Constants.expoConfig);
  const [counts, setCounts] = useState<Record<MutationStatus, number> | null>(null);

  useEffect(() => {
    mutationQueue.countByStatus(db).then(setCounts);
  }, [mutationQueue, db]);

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Me
      </Text>
      <Card className="gap-1">
        <Text variant="heading">{profile?.displayName ?? 'Golfer'}</Text>
        {profile?.fullName ? <Text tone="muted">{profile.fullName}</Text> : null}
        {session?.user.email ? <Text tone="muted">{session.user.email}</Text> : null}
        <Text tone="muted">
          Handicap:{' '}
          {profile?.handicapIndex !== null && profile?.handicapIndex !== undefined
            ? profile.handicapIndex
            : 'Not set'}
        </Text>
      </Card>

      <Button label="Statistics" onPress={() => router.push('/statistics')} />
      <Button label="My Bag" variant="secondary" onPress={() => router.push('/my-bag')} />

      <Card className="gap-1">
        <Text variant="label">Saved on this phone</Text>
        <Text variant="caption" tone="muted">
          {counts
            ? `${counts.PENDING} waiting to sync • ${counts.FAILED} failed • ${counts.CONFLICT} conflicts`
            : 'Checking…'}
        </Text>
        <Text variant="caption" tone="muted">
          Cloud sync is not connected yet; everything stays safely on this device.
        </Text>
      </Card>

      <Button
        label="Settings"
        variant="secondary"
        accessibilityHint="Shows which version of the app this is"
        onPress={() => router.push('/settings')}
      />
      <Text variant="caption" tone="muted" className="text-center">
        Version {build.version} • {build.commit}
      </Text>

      <Button label="Sign Out" variant="secondary" onPress={() => void signOut()} />
    </Screen>
  );
}
