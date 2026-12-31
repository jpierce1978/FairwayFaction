import type { Migration } from '../migrator';
import { migration001 } from './001_core_schema';
import { migration002 } from './002_hole_awards';

/** Append new migrations here. Order and ids are permanent. */
export const MIGRATIONS: readonly Migration[] = [migration001, migration002];
