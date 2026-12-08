import type { AppSettings, SavedGoal, UserGoal } from '../../types';
import type { PregnancySpan } from './cycle';

/** The goals Mooneva shows, in picker order. */
export const USER_GOALS: readonly UserGoal[] = ['track', 'fertility', 'birthControl', 'pregnancy', 'irregular'];

/**
 * The goals that can be saved. Pregnant and Birth control are never saved: they are facts kept
 * elsewhere (the pregnancy marker, `isOnBirthControl`) that old app versions, restores and a period
 * ending a pregnancy all change without touching `goal`. Working them out keeps the two from disagreeing.
 */
export const SAVED_GOALS: readonly SavedGoal[] = ['track', 'fertility', 'irregular'];

export const isSavedGoal = (value: unknown): value is SavedGoal =>
    typeof value === 'string' && (SAVED_GOALS as readonly string[]).includes(value);

/**
 * The goal to show: a pregnancy running now, then birth control on, then the saved goal, then Track.
 * Installs from before the goal existed get the same, for display only: nothing is saved and no switch
 * is changed (owner, 2026-12-07). The fertile window and paused predictions say nothing about the goal:
 * the fertile window was on by default for years, and a pause covers irregular cycles as well as the
 * old "Pregnancy Mode".
 */
export const displayGoal = (
    settings: Pick<AppSettings, 'goal' | 'isOnBirthControl'>,
    pregnancySpans: readonly PregnancySpan[],
): UserGoal => {
    if (pregnancySpans.some(span => span.isOngoing)) return 'pregnancy';
    if (settings.isOnBirthControl) return 'birthControl';
    return isSavedGoal(settings.goal) ? settings.goal : 'track';
};
