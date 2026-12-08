import type { AppSettings, UserGoal } from '../../types';

/**
 * Settings that participate in the cycle-management interlocks.
 * Keeping this smaller than AppSettings also lets onboarding use the same
 * rules before the rest of the app settings have been created.
 */
export type SettingsInterlockState = Pick<AppSettings, 'cycleLength' | 'isOnBirthControl'> &
  Partial<Pick<AppSettings, 'cycleLengthBeforeBirthControl'>>;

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
  const pillReminder = isPillReminderOn(s);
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

type PillReminderFields = Partial<Pick<AppSettings, 'contraceptionReminder' | 'reminderPillDaily'>>;

/** A daily pill reminder is on. Same source the scheduler uses: the contraception profile wins, the legacy flag applies only without it. */
export function isPillReminderOn(s: PillReminderFields): boolean {
  return s.contraceptionReminder
    ? s.contraceptionReminder.enabled && s.contraceptionReminder.method === 'pill'
    : !!s.reminderPillDaily;
}

/** The pill reminder switched off, keeping its time and method so switching it on again restores them. */
export function withPillReminderOff<T extends PillReminderFields>(s: T): T {
  return s.contraceptionReminder
    ? { ...s, contraceptionReminder: { ...s.contraceptionReminder, enabled: false } }
    : { ...s, reminderPillDaily: false };
}

/**
 * Apply the cycle-management rules after a settings change.
 *
 * This is intentionally pure: callers can use it for interactive Settings
 * changes and onboarding presets without sharing UI state or persistence concerns.
 * Only birth control writes values. Switching it on sets a 28-day cycle, once, and keeps the
 * old length aside; a length typed afterwards survives later changes such as the pause.
 * Switching it off puts the old length back only if the cycle is still 28 (a length typed
 * meanwhile is the person's choice), then drops the kept value. Older installs have none
 * kept, so nothing is put back.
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
    next.cycleLengthBeforeBirthControl = state.cycleLength;
    next.cycleLength = 28;
  }
  if (change.isOnBirthControl === false && state.isOnBirthControl) {
    const kept = state.cycleLengthBeforeBirthControl;
    if (kept !== undefined && next.cycleLength === 28) next.cycleLength = kept;
    delete next.cycleLengthBeforeBirthControl;
  }

  return next;
}

/** The goals applyGoal handles. Pregnant is the pregnancy marker, started from Cycle Management or onboarding. */
export type PickableGoal = Exclude<UserGoal, 'pregnancy'>;

/**
 * Settings after picking a goal. It only turns on what the goal needs and never turns off what
 * the person had on (owner, 2026-12-07). Birth control goes through applySettingsInterlocks, so
 * the 28-day cycle and the length restore follow the same rule as everywhere else. Birth control
 * itself is not saved as a goal (see services/logic/goal.ts), so the saved goal is left as it is.
 * Irregular changes no switch: learning can't help with cycles over 45 days, which averages leave out.
 */
export function applyGoal(settings: AppSettings, goal: PickableGoal): AppSettings {
  if (goal === 'birthControl') return applySettingsInterlocks(settings, { isOnBirthControl: true });
  const next = { ...applySettingsInterlocks(settings, { isOnBirthControl: false }), goal };
  if (goal === 'fertility') next.showFertileWindow = true;
  return next;
}

export type GoalChangeLine =
  | { kind: 'birthControlOn' | 'birthControlOff' | 'fertileWindowOn' }
  | { kind: 'cycleLength28' | 'cycleLengthBack'; days: number };

/** What a goal change did, in the order the confirmation lists it. Empty: nothing else changes. */
export function goalChangeLines(prev: AppSettings, next: AppSettings): GoalChangeLine[] {
  const lines: GoalChangeLine[] = [];
  if (!prev.isOnBirthControl && next.isOnBirthControl) {
    lines.push({ kind: 'birthControlOn' });
    if (next.cycleLength !== prev.cycleLength) lines.push({ kind: 'cycleLength28', days: prev.cycleLength });
  }
  if (prev.isOnBirthControl && !next.isOnBirthControl) {
    lines.push({ kind: 'birthControlOff' });
    if (next.cycleLength !== prev.cycleLength) lines.push({ kind: 'cycleLengthBack', days: next.cycleLength });
  }
  if (!prev.showFertileWindow && next.showFertileWindow) lines.push({ kind: 'fertileWindowOn' });
  return lines;
}

/**
 * Settings a new person starts with when onboarding ends. The goal follows applyGoal, with two
 * differences that only make sense for someone new: the fertile window starts off (it is the
 * "Trying to get pregnant" goal that turns it on), and birth control keeps the cycle length typed
 * on the last-period screen (there is no earlier length to put back).
 */
export function onboardingSettings(
  base: AppSettings,
  goal: UserGoal,
  lengths: Pick<AppSettings, 'cycleLength' | 'periodLength'>,
): AppSettings {
  const start: AppSettings = { ...base, ...lengths, showFertileWindow: false, onboardingCompleted: true };
  // Pregnant is the pregnancy marker on the last-period day (see OnboardingWizard), never a saved goal.
  if (goal === 'pregnancy') return start;
  if (goal === 'birthControl') return { ...start, isOnBirthControl: true };
  return applyGoal(start, goal);
}
