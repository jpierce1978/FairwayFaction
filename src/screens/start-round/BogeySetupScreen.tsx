import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { BogeyPanel } from '@/components/bogey/BogeyPanel';
import { Screen } from '@/components/ui';
import { planSetupCommand, type SetupPlan } from '@/domains/voice/setupCommand';
import { useAuth } from '@/providers/AuthProvider';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

/** Pick players, teams and groups by voice. The same choices stay editable by hand. */
export function BogeySetupScreen() {
  return <StartRoundGate>{(state) => <Setup state={state} />}</StartRoundGate>;
}

function Setup({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const { session } = useAuth();
  const { setup, people, registry, change } = state;
  const myKey = session?.user.id ?? '';
  const preview = useCallback(
    (text: string) => planSetupCommand(text, setup, people, myKey, registry),
    [myKey, people, registry, setup],
  );
  const save = async (plan: SetupPlan) => {
    change(() => plan.setup);
    return 'saved' as const;
  };

  const [first, second, third] = people.map((p) => p.name);
  return (
    <Screen scroll={false} gutters={false} topInset={false}>
      <BogeyPanel
        examples={
          first && second && third
            ? [
                `Playing today: ${first}, ${second} and ${third}`,
                `Team 1 is ${first} and ${second}`,
                `${first} versus ${second}`,
                `Swap ${second} and ${third}`,
              ]
            : first && second
              ? [`Playing today: ${first} and ${second}`, `${first} versus ${second}`]
              : ['Add your guests under Players first, then say who is on each team.']
        }
        preview={preview}
        save={save}
        reassurance="Nothing changes until you tap Save. You can still edit everything by hand."
        onClose={() => router.back()}
      />
    </Screen>
  );
}
