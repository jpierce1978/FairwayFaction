import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  ErrorState,
  LoadingState,
  Screen,
  SelectRow,
  Text,
  TextField,
} from '@/components/ui';
import {
  validateFactionInput,
  type FactionDetails,
  type FactionInput,
} from '@/domains/factions/roster';
import { describeCourse } from '@/domains/courses/setup';
import { memberPlayer, resolveGuest, type SetupPlayer } from '@/domains/rounds/setup';
import { useFactionForm, type FactionFormChoices } from '@/hooks/useFactionForm';
import { useFactions } from '@/hooks/useFactions';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import { asId, type CourseId, type RoundId } from '@/types/ids';
import { deviceTimezone } from '@/utils/clock';
import { generateId } from '@/utils/ids';
import { FactionGate } from './FactionGate';

/** A name and who plays; everything else is optional (UX_SPEC §8). `round` starts it from a round. */
export function NewFactionScreen() {
  const { round } = useLocalSearchParams<{ round?: string }>();
  const { factions } = useFactions();
  return <FormGate details={null} all={factions} roundId={round ? asId<'RoundId'>(round) : null} />;
}

export function EditFactionScreen() {
  const { factionId } = useLocalSearchParams<{ factionId: string }>();
  return (
    <FactionGate factionId={factionId}>
      {(details, all) => <FormGate details={details} all={all} roundId={null} />}
    </FactionGate>
  );
}

interface FormProps {
  /** Null for a new group. */
  details: FactionDetails | null;
  all: FactionDetails[];
  roundId: RoundId | null;
}

function FormGate(props: FormProps) {
  const { choices, failed, retry } = useFactionForm(props.roundId);
  if (failed) {
    return (
      <Screen topInset={false}>
        <ErrorState
          title="Couldn't load your golfers"
          message="Your groups and rounds are safe on this phone. Please try again."
          onRetry={retry}
        />
      </Screen>
    );
  }
  if (!choices) {
    return (
      <Screen scroll={false} topInset={false}>
        <LoadingState label="Getting your golfers…" />
      </Screen>
    );
  }
  return <Form {...props} choices={choices} />;
}

function Form({ details, all, roundId, choices }: FormProps & { choices: FactionFormChoices }) {
  const router = useRouter();
  const { factions } = useServices();
  const { session, profile } = useAuth();
  const userId = session!.user.id;
  const { courses, fromRound } = choices;

  const members: SetupPlayer[] = details
    ? details.roster.filter((g) => g.userId !== null)
    : [memberPlayer(userId, profile?.displayName ?? 'You', null)];
  // The group's own guests come first, so removing one never means searching for them.
  const [start] = useState(
    () => details?.roster.filter((g) => g.guestProfileId !== null) ?? fromRound?.guests ?? [],
  );
  const [guests, setGuests] = useState<SetupPlayer[]>(() => [
    ...start,
    ...choices.guests.filter((g) => !start.some((s) => s.key === g.key)),
  ]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(start.map((g) => g.key)));
  const [name, setName] = useState(details?.faction.name ?? '');
  const [courseId, setCourseId] = useState<CourseId | null>(
    details ? details.faction.homeCourseId : (fromRound?.courseId ?? null),
  );
  const [guestName, setGuestName] = useState('');
  const [guestError, setGuestError] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const busy = useRef(false);

  const roster = guests.filter((g) => picked.has(g.key));
  const input: FactionInput = {
    name,
    homeCourseId: courseId,
    guests: roster.flatMap((g) =>
      g.guestProfileId ? [{ id: g.guestProfileId, displayName: g.name }] : [],
    ),
  };
  const validation = validateFactionInput(
    input,
    members.map((m) => m.name),
    all.flatMap((f) => (f.faction.id === details?.faction.id ? [] : f.faction.name)),
  );
  const issue = (path: string) =>
    validation.valid ? null : (validation.issues.find((i) => i.path === path)?.message ?? null);

  const toggle = (key: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const addGuest = () => {
    const found = resolveGuest(
      { players: [...members, ...roster] },
      guests,
      guestName,
      generateId,
      'already in the group',
    );
    if (!found.ok) {
      setGuestError(found.message);
      return;
    }
    const { player } = found;
    setGuests((current) =>
      current.some((g) => g.key === player.key) ? current : [...current, player],
    );
    setPicked((current) => new Set(current).add(player.key));
    setGuestName('');
    setGuestError(null);
  };

  const run = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setSaveFailed(false);
    try {
      await work();
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
    busy.current = false;
  };
  const save = () => {
    // A name still in the box is almost always someone they meant to add.
    if (guestName.trim().length > 0) {
      setGuestError('Tap Add Golfer to add this name, or clear it.');
      return;
    }
    if (!validation.valid) {
      setShowIssues(true);
      return;
    }
    void run(async () => {
      if (details) {
        await factions.update(userId, details.faction.id, input);
        router.back();
        return;
      }
      const id = await factions.create(userId, {
        ...input,
        timezone: deviceTimezone(),
        ...(roundId ? { roundId } : {}),
      });
      router.replace(`/faction/${id}`);
    });
  };
  const count = members.length + roster.length;

  return (
    <Screen topInset={false}>
      <TextField
        label="Group name"
        value={name}
        onChangeText={setName}
        error={showIssues ? issue('name') : null}
        placeholder="Saturday Golf"
        autoCapitalize="words"
        returnKeyType="done"
      />

      <View className="gap-2">
        <Text variant="heading" accessibilityRole="header">
          Who plays?
        </Text>
        <Text tone="muted" accessibilityLiveRegion="polite">
          {`${count} ${count === 1 ? 'golfer' : 'golfers'}, including ${members.length === 1 ? 'you' : `${members.length} with accounts`}`}
        </Text>
        {guests.map((guest) => (
          <SelectRow
            key={guest.key}
            choose="many"
            title={guest.name}
            selected={picked.has(guest.key)}
            onPress={() => toggle(guest.key)}
          />
        ))}
        {showIssues && issue('guests') ? (
          <Text tone="danger" accessibilityRole="alert">
            {issue('guests')}
          </Text>
        ) : null}
      </View>
      <TextField
        label="Add a golfer"
        value={guestName}
        onChangeText={(text) => {
          setGuestName(text);
          setGuestError(null);
        }}
        error={guestError}
        placeholder="Name"
        autoCapitalize="words"
        autoCorrect={false}
        submitBehavior="submit"
        returnKeyType="done"
        onSubmitEditing={addGuest}
      />
      <Button label="Add Golfer" variant="secondary" onPress={addGuest} />

      {courses.length > 0 ? (
        <View className="gap-2" accessibilityRole="radiogroup">
          <Text variant="heading" accessibilityRole="header">
            Home course (optional)
          </Text>
          <SelectRow
            choose="one"
            title="No home course"
            detail="Rounds start at the last course played"
            selected={courseId === null}
            onPress={() => setCourseId(null)}
          />
          {courses.map((c) => (
            <SelectRow
              key={c.course.id}
              choose="one"
              title={c.course.name}
              detail={describeCourse(c)}
              selected={courseId === c.course.id}
              onPress={() => setCourseId(c.course.id)}
            />
          ))}
        </View>
      ) : null}

      {showIssues && !validation.valid ? (
        <Text tone="danger" accessibilityRole="alert">
          {validation.issues[0]?.message}
        </Text>
      ) : null}
      {saveFailed ? (
        <Text tone="danger" accessibilityRole="alert">
          Nothing was changed. Your choices are still here. Please try again.
        </Text>
      ) : null}
      <Button label="Save Group" loading={saving} onPress={save} />
      {details ? (
        <DeleteGroup
          name={details.faction.name}
          disabled={saving}
          onDelete={() =>
            void run(async () => {
              await factions.delete(userId, details.faction.id);
              router.dismissTo('/groups');
            })
          }
        />
      ) : null}
    </Screen>
  );
}

function DeleteGroup({
  name,
  disabled,
  onDelete,
}: {
  name: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        label="Delete Group"
        variant="ghost"
        disabled={disabled}
        onPress={() => setAsking(true)}
      />
    );
  }
  return (
    <Card className="gap-3">
      <Text variant="heading">{`Delete ${name}?`}</Text>
      <Text>
        {
          "Its rounds, scores and golfers stay on this phone, but this group's standings go. This can't be undone."
        }
      </Text>
      <Button label="Delete This Group" variant="danger" disabled={disabled} onPress={onDelete} />
      <Button
        label="Keep Group"
        variant="secondary"
        disabled={disabled}
        onPress={() => setAsking(false)}
      />
    </Card>
  );
}
