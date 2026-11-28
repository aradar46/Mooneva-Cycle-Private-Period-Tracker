import type { AppSettings } from '../../types';

/**
 * Settings that participate in the cycle-management interlocks.
 * Keeping this smaller than AppSettings also lets onboarding use the same
 * rules before the rest of the app settings have been created.
 */
export type SettingsInterlockState = Pick<AppSettings, 'cycleLength' | 'isOnBirthControl'>;

/**
 * Adaptive prediction is in effect: on, and neither birth control nor a pause rules it out.
 * The stored setting is kept, so switching birth control or the pause off brings it back.
 * The cycle model uses it to decide whether to learn the lengths; the toggles show it.
 */
export function isAdaptiveActive(s: Pick<AppSettings, 'adaptivePrediction' | 'isOnBirthControl' | 'predictionsPaused'>) {
  return !!s.adaptivePrediction && !s.isOnBirthControl && !s.predictionsPaused;
}

/**
 * What the cycle UI shows. The only place these display rules live: predictions
 * and the cycle model always hold the facts, every surface asks this.
 * Fertile wording and ovulation can be shown separately; the fertile window
 * implies ovulation, and birth control hides both. A pause hides fertile, ovulation
 * and PMS. Birth control also hides the natural phase names (follicular, ovulation, luteal):
 * the pill stops those phases. The settings themselves are never rewritten, so they come back unchanged.
 * Birth control also decides the withdrawal question and the pill log (records already
 * saved are shown by the caller regardless).
 */
export function getCycleVisibility(
  s: Pick<AppSettings, 'isOnBirthControl' | 'predictionsPaused' | 'showFertileWindow' | 'showOvulation' | 'showPMS'> &
    Partial<Pick<AppSettings, 'contraceptionReminder' | 'reminderPillDaily'>>
) {
  // Same source the scheduler uses: the contraception reminder wins, the legacy daily pill flag applies only without it.
  const pillReminder = s.contraceptionReminder
    ? s.contraceptionReminder.enabled && s.contraceptionReminder.method === 'pill'
    : !!s.reminderPillDaily;
  const hidden = s.isOnBirthControl || s.predictionsPaused;
  return {
    fertile: s.showFertileWindow && !hidden,
    ovulation: !hidden && (s.showFertileWindow || s.showOvulation === true),
    pms: !!s.showPMS && !s.predictionsPaused,
    phase: !s.isOnBirthControl,
    // Daily log: the withdrawal-bleed question follows birth control; "Took pill" also follows a pill reminder.
    withdrawalQuestion: !!s.isOnBirthControl,
    pillLog: !!s.isOnBirthControl || pillReminder,
  };
}

/**
 * Apply the cycle-management rules after a settings change.
 *
 * This is intentionally pure: callers can use it for interactive Settings
 * changes and onboarding presets without sharing UI state or persistence concerns.
 * Only switching birth control on writes a value (a 28-day cycle), once, at that
 * moment: a length typed afterwards survives later changes such as the pause.
 * Everything else birth control or a pause rules out is hidden by
 * getCycleVisibility / isAdaptiveActive instead, so the user's own choices survive
 * switching them off again.
 */
export function applySettingsInterlocks<T extends SettingsInterlockState>(
  state: T,
  change: Partial<T>
): T {
  const next = { ...state, ...change };

  if (change.isOnBirthControl && !state.isOnBirthControl) {
    next.cycleLength = 28;
  }

  return next;
}
