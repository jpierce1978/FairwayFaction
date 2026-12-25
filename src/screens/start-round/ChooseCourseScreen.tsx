import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, EmptyState, Screen, SelectRow } from '@/components/ui';
import { describeCourse } from '@/domains/courses/setup';
import { StartRoundGate } from './StartRoundGate';

export function ChooseCourseScreen() {
  const router = useRouter();
  const addCourse = () => router.push('/start-round/new-course');
  return (
    <StartRoundGate>
      {({ courses, setup, change }) =>
        courses.length === 0 ? (
          <Screen topInset={false}>
            <EmptyState
              title="No courses yet."
              message="Add one from its scorecard. It takes about a minute, and this phone remembers it."
              actionLabel="Add a Course"
              onAction={addCourse}
            />
          </Screen>
        ) : (
          <Screen topInset={false}>
            <View className="gap-2" accessibilityRole="radiogroup">
              {courses.map((details) => (
                <SelectRow
                  key={details.course.id}
                  choose="one"
                  title={details.course.name}
                  detail={describeCourse(details)}
                  selected={details.course.id === setup.course?.course.id}
                  onPress={() => {
                    change((s) => ({ ...s, course: details }));
                    router.back();
                  }}
                />
              ))}
            </View>
            <Button label="Add a Course" variant="secondary" onPress={addCourse} />
          </Screen>
        )
      }
    </StartRoundGate>
  );
}
