import type { Migration } from '../migrator';
import { migration001 } from './001_core_schema';
import { migration002 } from './002_hole_awards';
import { migration003 } from './003_course_setup';
import { migration004 } from './004_course_points';
import { migration005 } from './005_shots';

/** Append new migrations here. Order and ids are permanent. */
export const MIGRATIONS: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
];
