import { PlaceholderScreen } from './PlaceholderScreen';

export function GpsShellScreen() {
  return (
    <PlaceholderScreen
      title="GPS"
      description="Front / center / back distances. Score entry stays fully usable when GPS is unavailable."
      planned={['Distance to green', 'Hole map (later)']}
    />
  );
}
