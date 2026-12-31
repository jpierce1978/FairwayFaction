import type { HomeData } from '@/domains/rounds/home';
import { asId, type FactionId } from '@/types/ids';

/** DEVELOPMENT DATA ONLY. Shown on Home until saved groups exist (issue #22). */
export const MOCK_GROUPS: HomeData['factions'] = [
  {
    id: asId<'FactionId'>('00000000-0000-4000-8000-0000000000c1') as FactionId,
    name: 'Saturday Golf',
    subtitle: '13 going',
  },
  {
    id: asId<'FactionId'>('00000000-0000-4000-8000-0000000000c2') as FactionId,
    name: 'Family Scramble',
    subtitle: 'Next round Oct 18',
  },
];
