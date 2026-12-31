import { fromIssues, type ValidationIssue, type ValidationResult } from '@/types/validation';
import type { Course, Hole } from './types';

/** A course with everything needed to keep score on it. */
export interface CourseDetails {
  course: Course;
  /** In hole order. */
  holes: Hole[];
}

/** What a golfer types in from the scorecard. */
export interface NewCourseInput {
  name: string;
  numberOfHoles: 9 | 18;
  /** Par by hole, starting with hole 1. */
  pars: readonly number[];
}

export const COURSE_NAME_MAX_LENGTH = 60;
export const PAR_CHOICES = [3, 4, 5, 6] as const;

/** What a round is called when the golfer doesn't name the course, e.g. "Quick Round Dec 31". */
export function quickRoundName(now: Date): string {
  return `Quick Round ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

export function totalPar(pars: readonly number[]): number {
  return pars.reduce((sum, par) => sum + par, 0);
}

/** "18 holes • Par 72" */
export function describeCourse({ course, holes }: CourseDetails): string {
  return `${course.numberOfHoles} holes • Par ${totalPar(holes.map((h) => h.par))}`;
}

export function validateNewCourse(input: NewCourseInput): ValidationResult {
  const issues: ValidationIssue[] = [];
  const name = input.name.trim();
  if (name.length === 0) {
    issues.push({ code: 'NAME_REQUIRED', message: 'Enter the course name.', path: 'name' });
  } else if (name.length > COURSE_NAME_MAX_LENGTH) {
    issues.push({
      code: 'NAME_TOO_LONG',
      message: `Keep the name to ${COURSE_NAME_MAX_LENGTH} characters or fewer.`,
      path: 'name',
    });
  }
  const validPars = input.pars.every((par) => PAR_CHOICES.some((choice) => choice === par));
  if (input.pars.length !== input.numberOfHoles || !validPars) {
    issues.push({ code: 'INVALID_PARS', message: 'Choose a par for every hole.', path: 'pars' });
  }
  return fromIssues(issues);
}
