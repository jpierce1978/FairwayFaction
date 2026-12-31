import { Share } from 'react-native';

export const copyLabel = 'Share Scores';

export async function shareText(text: string): Promise<void> {
  await Share.share({ message: text });
}
