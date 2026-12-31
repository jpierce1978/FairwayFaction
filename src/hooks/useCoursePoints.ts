import { useCallback, useEffect, useState } from 'react';
import { isGreenKind, type CoursePoint } from '@/domains/courses/holeDistances';
import { mappedCourseFor, type MappedCourse } from '@/domains/courses/mappedGreens';
import type { Course } from '@/domains/courses/types';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { Saved, Saves } from './useSaves';

/** Points on a course, from the golfer and from open map data. Changes are saved before they show. */
export function useCoursePoints(course: Course, saves: Saves) {
  const { coursePoints } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id;
  const [marked, setMarked] = useState<CoursePoint[]>([]);
  const [mapped, setMapped] = useState<MappedCourse | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const { id, name, numberOfHoles, catalogKey } = course;

  const load = useCallback(async () => {
    try {
      const points = await coursePoints.list(id);
      const choice = await coursePoints.mapChoice(id);
      setMarked(points);
      setMapped(mappedCourseFor({ name, numberOfHoles, catalogKey }, choice));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [catalogKey, coursePoints, id, name, numberOfHoles]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every update follows a database read
    void load();
  }, [load]);

  const change = (work: () => Promise<Saved | null>) => saves.run(work, load);

  return {
    status,
    marked,
    mapped,
    reload: () => void load(),
    /** `text` is what the golfer is told, e.g. "Bunker marked on hole 4". */
    mark: (input: Parameters<typeof coursePoints.mark>[0], text: string) => {
      if (!userId) return;
      const replaced = isGreenKind(input.kind)
        ? marked.find((p) => p.holeId === input.holeId && p.kind === input.kind)
        : undefined;
      change(async () => {
        const point = await coursePoints.mark(input, userId);
        const undo = () =>
          replaced ? coursePoints.save(replaced, userId) : coursePoints.remove(point.id);
        return { text, undo };
      });
    },
    remove: (point: CoursePoint, text: string) => {
      if (!userId) return;
      change(async () => {
        await coursePoints.remove(point.id);
        return { text, undo: () => coursePoints.save(point, userId) };
      });
    },
    chooseMap: (choice: string) =>
      change(async () => {
        await coursePoints.chooseMap(id, choice);
        return null;
      }),
  };
}
