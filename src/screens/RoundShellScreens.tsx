import { PlaceholderScreen } from './PlaceholderScreen';

export function GamesShellScreen() {
  return (
    <PlaceholderScreen
      title="Games"
      description="Live standings for every game attached to the round, rendered from module-calculated results."
      planned={[
        'Saturday Best Ball, Skins, Nassau, Dots',
        'Results are displayed, never calculated, by the UI',
      ]}
    />
  );
}

export function GpsShellScreen() {
  return (
    <PlaceholderScreen
      title="GPS"
      description="Front / center / back distances. Score entry stays fully usable when GPS is unavailable."
      planned={['Distance to green', 'Hole map (later)']}
    />
  );
}
