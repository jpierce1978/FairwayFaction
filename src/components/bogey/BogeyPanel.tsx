import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, TextInput, View } from 'react-native';
import { Button, Card, Text } from '@/components/ui';
import type { CommandPreview } from '@/domains/voice/preview';
import { readback } from '@/domains/voice/readback';
import { useThemeColors } from '@/hooks/useThemeColors';
import { sayAloud, stopTalking } from '@/utils/speech';

export interface BogeyPanelProps<P extends CommandPreview> {
  examples: readonly string[];
  /** Reads the words as they arrive. Must change nothing. */
  preview: (text: string) => P;
  save: (plan: P) => Promise<'saved' | 'changed' | 'failed'>;
  onClose: () => void;
  /** Shown under Save. */
  reassurance?: string;
}

/**
 * Say it, check it, save it. Words come from the phone's own keyboard microphone (or typing),
 * so this needs no paid service and no custom build.
 */
export function BogeyPanel<P extends CommandPreview>({
  examples,
  preview,
  save,
  onClose,
  reassurance = 'Nothing is saved until you tap Save.',
}: BogeyPanelProps<P>) {
  const colors = useThemeColors();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = useMemo(() => preview(text), [preview, text]);
  const heardSomething = text.trim().length > 0;

  const [talking, setTalking] = useState<'no' | 'yes' | 'failed'>('no');
  const [hasTalked, setHasTalked] = useState(false);
  // Counts readings, so an old one ending cannot mark a newer one as finished.
  const reading = useRef(0);

  const hush = () => {
    reading.current += 1;
    setTalking('no');
    stopTalking();
  };
  useEffect(() => stopTalking, []);

  const readAloud = () => {
    // Closing the keyboard ends dictation; otherwise the microphone would type Bogey's own words.
    Keyboard.dismiss();
    const mine = ++reading.current;
    setHasTalked(true);
    setTalking('yes');
    sayAloud(readback(plan), (result) => {
      if (mine === reading.current) setTalking(result === 'failed' ? 'failed' : 'no');
    });
  };

  const confirm = async () => {
    if (talking === 'yes') hush();
    setSaving(true);
    setError(null);
    const outcome = await save(plan);
    if (outcome === 'saved') return onClose();
    setSaving(false);
    setError(
      outcome === 'changed'
        ? 'A score changed since you said this. Check it again, then save.'
        : 'Nothing was saved. Please try again.',
    );
  };

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-3 px-4 py-3"
      keyboardShouldPersistTaps="handled"
    >
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="heading" accessibilityRole="header">
          Tell Bogey
        </Text>
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </View>
      {/* Left uncontrolled, because replacing the text while someone is dictating can stop the microphone. */}
      <TextInput
        accessibilityLabel="What happened"
        accessibilityHint="Tap the microphone on your keyboard and speak"
        autoFocus
        multiline
        autoCorrect={false}
        placeholder="Tap the keyboard microphone and speak"
        placeholderTextColor={colors.contentMuted}
        onChangeText={(next) => {
          // What is being read no longer matches. Dictation may also repeat the same words as it ends.
          if (talking === 'yes' && next !== text) hush();
          setText(next);
          setError(null);
        }}
        className="min-h-touch rounded-xl border-2 border-border bg-surface px-4 py-3 text-[17px] text-content"
      />
      {heardSomething ? (
        <Card className="gap-2">
          <Text variant="label" tone="muted" accessibilityRole="header">
            CHECK THIS
          </Text>
          {plan.lines.map((line) => (
            <View key={line.key} accessible className="flex-row flex-wrap items-baseline gap-x-2">
              <Text variant="label">{line.title}</Text>
              <Text>{line.detail}</Text>
              {line.was ? (
                <Text variant="caption" tone="muted">
                  {line.was}
                </Text>
              ) : null}
            </View>
          ))}
          {plan.problems.map((problem) => (
            <Text key={problem} tone="danger" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          ))}
          {plan.notes.map((note) => (
            <Text key={note} variant="caption" tone="muted">
              {note}
            </Text>
          ))}
        </Card>
      ) : (
        <View className="gap-1">
          <Text tone="muted">You could say:</Text>
          {examples.map((example) => (
            <Text key={example}>“{example}”</Text>
          ))}
        </View>
      )}
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {heardSomething ? (
        <Button
          label="Save"
          disabled={!plan.canSave}
          loading={saving}
          onPress={() => void confirm()}
        />
      ) : null}
      {heardSomething ? (
        <Button
          label={talking === 'yes' ? 'Stop Reading' : 'Read It to Me'}
          variant="secondary"
          onPress={talking === 'yes' ? hush : readAloud}
        />
      ) : null}
      {talking === 'failed' ? (
        <Text tone="muted" accessibilityLiveRegion="polite">
          This phone couldn&apos;t read it aloud. You can still check it above and save.
        </Text>
      ) : hasTalked && Platform.OS === 'ios' ? (
        <Text variant="caption" tone="muted">
          No sound? Check that silent mode is off and the volume is up.
        </Text>
      ) : null}
      <Text variant="caption" tone="muted">
        {reassurance}
      </Text>
    </ScrollView>
  );
}
