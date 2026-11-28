/**
 * Local notification scheduling for reminders.
 * Runs only on native (Android/iOS) via Capacitor.
 */

import { Capacitor } from '@capacitor/core';
import type { LocalNotificationSchema, LocalNotificationsPlugin } from '@capacitor/local-notifications';
import type { AppSettings, ContraceptionReminder } from '../types';
import Logger from './logger';
import { getCycleVisibility } from './logic/settingsInterlocks';
import type { CycleModel } from './logic/cycleModel';
import { addDays, parseStrictLocalDate, toLocalISOString } from '../utils/dateUtils';

import i18n from './i18n';

/** Days of late-period checks after the expected start. */
const LATE_CHECK_DAYS = 7;
/** Patch and ring reminders are scheduled this many 28-day cycles ahead. */
const CONTRACEPTION_CYCLES_AHEAD = 6;
const PATCH_PHASES = [[0, 'apply'], [7, 'change'], [14, 'change'], [21, 'remove']] as const;
const RING_PHASES = [[0, 'insert'], [21, 'remove']] as const;
/** Lab "still overdue" reminders, this many hours after the device was due. */
const LAB_OVERDUE_HOURS = [1, 3, 6] as const;
/**
 * Pill "repeat until taken": up to PILL_REPEATS more reminders, PILL_REPEAT_MINUTES apart, after
 * the daily pill time, for today and the next PILL_REPEAT_DAYS - 1 days. 30 minutes x 3 keeps them
 * inside the 3-hour window of a progestin-only pill. The numbers are spelled out in
 * notifications.contraception_pill_repeat_desc in every locale.
 */
const PILL_REPEAT_MINUTES = 30;
const PILL_REPEATS = 3;
const PILL_REPEAT_DAYS = 7;

/**
 * Every local-notification id the app uses: one block of consecutive ids per kind of
 * reminder. Scheduling and cancelling both read this table, so nothing can be scheduled
 * under an id the sync does not cancel.
 *
 * Ids already scheduled on users' phones have to keep their meaning across app updates,
 * because the first sync after an update cancels by id. So:
 * - never move a block. A new kind gets a new block of ids no other block uses;
 *   tests/notificationIds.test.ts fails if two blocks overlap.
 * - when a kind is retired, keep its block here so the sync still cancels what an older
 *   version left scheduled.
 * Id 8 has never been used. `lab` blocks are cancelled by Lab's own sync
 * (services/lab/reminder.ts), never by Cycle's.
 */
export const NOTIFICATION_IDS = {
  reminderPeriodStart: { first: 1, count: 1 },
  reminderPeriodEnd: { first: 2, count: 1 },
  reminderPeriodInput: { first: 3, count: 1 },
  reminderFertility: { first: 4, count: 1 },
  reminderOvulation: { first: 5, count: 1 },
  reminderDailyLog: { first: 6, count: 1 },
  reminderPMS: { first: 7, count: 1 },
  /** Legacy daily pill, only without a contraception profile. */
  reminderPill: { first: 9, count: 1 },
  /** LATE_CHECK_DAYS are used; 80-89 has always been the range cancelled. */
  reminderLate: { first: 80, count: 10 },
  contraceptionPill: { first: 100, count: 1 },
  contraceptionPatch: { first: 101, count: CONTRACEPTION_CYCLES_AHEAD * PATCH_PHASES.length },
  contraceptionRing: { first: 125, count: CONTRACEPTION_CYCLES_AHEAD * RING_PHASES.length },
  contraceptionDue: { first: 137, count: 1 },
  contraceptionWarning: { first: 138, count: 1 },
  contraceptionStringCheck: { first: 139, count: 1 },
  labDevice: { first: 140, count: 1, lab: true },
  labOverdue: { first: 141, count: LAB_OVERDUE_HOURS.length, lab: true },
  contraceptionPillRepeat: { first: 200, count: PILL_REPEATS * PILL_REPEAT_DAYS },
} as const satisfies Record<string, { first: number; count: number; lab?: true }>;

type NotificationKind = keyof typeof NOTIFICATION_IDS;

/** Id of the `index`-th notification of a kind. Throws past the end of its block. */
export function notificationId(kind: NotificationKind, index = 0): number {
  const { first, count } = NOTIFICATION_IDS[kind];
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new RangeError(`${kind} has ${count} notification ids, not #${index}`);
  }
  return first + index;
}

/** Every id Cycle's sync owns: all blocks except Lab's. Cancelled on every sync. */
const CYCLE_NOTIFICATION_IDS = Object.values(NOTIFICATION_IDS)
  .filter(block => !('lab' in block))
  .flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => first + i));

type CycleReminderType =
  | 'reminderPeriodStart' | 'reminderPeriodEnd' | 'reminderPeriodInput' | 'reminderFertility'
  | 'reminderOvulation' | 'reminderDailyLog' | 'reminderPMS' | 'reminderPill' | 'reminderLate';

const getNotifContent = (type: CycleReminderType, isDiscrete: boolean) => {
  const baseKey = type === 'reminderPeriodStart' ? 'period_starts' :
    type === 'reminderPeriodEnd' ? 'period_ends' :
      type === 'reminderPeriodInput' ? 'period_input_reminder' :
        type === 'reminderFertility' ? 'fertility_reminder' :
          type === 'reminderOvulation' ? 'ovulation_reminder' :
            type === 'reminderDailyLog' ? 'daily_log' :
              type === 'reminderPMS' ? 'pms_reminder' :
                type === 'reminderPill' ? 'pill_reminder' :
                  type === 'reminderLate' ? 'late_period' : '';

  const titleKey = isDiscrete ? `notifications.${baseKey}_discrete` : `notifications.${baseKey}`;
  const bodyKey = isDiscrete ? `notifications.${baseKey}_desc_discrete` : `notifications.${baseKey}_desc`;

  return {
    title: i18n.t(titleKey),
    body: i18n.t(bodyKey)
  };
};

const CHANNEL_ID = 'mooneva_reminders';

/**
 * Discrete mode gets its own channel purely to hide reminders from the lock screen.
 *
 * Android freezes a channel's behaviour once it exists — only the name and description
 * stay editable — so `visibility` cannot be flipped on the channel already installed.
 * A second id is the supported way round that.
 *
 * This is the only part of discrete mode that actually defeats a glance at a locked
 * phone. The app name in the notification header is drawn by the system from the
 * application label and cannot be changed at runtime, so neutral wording hides *what*
 * the reminder says, never *which app* sent it.
 */
const CHANNEL_ID_PRIVATE = 'mooneva_reminders_private';

/**
 * The one rule for discreet reminders: discrete mode, or the Notifications page switch
 * (settings.discreetNotifications, absent = off). Texts and channel both follow it.
 */
export const isDiscreetNotifications = (
  settings: Pick<AppSettings, 'discreteMode' | 'discreetNotifications'>,
): boolean => !!settings.discreteMode || settings.discreetNotifications === true;

export const channelFor = (discrete: boolean): string => (discrete ? CHANNEL_ID_PRIVATE : CHANNEL_ID);

/**
 * Notification id of the Lab device reminder (services/lab/reminder.ts). A `lab` block, so
 * Cycle's sync never cancels it and Lab never touches Cycle's ids.
 */
export const LAB_REMINDER_ID = notificationId('labDevice');
/** Lab "still overdue" reminders, 1, 3 and 6 hours after the device was due (ids 141-143). */
export const LAB_OVERDUE_REMINDERS = LAB_OVERDUE_HOURS.map((hours, i) => ({ id: notificationId('labOverdue', i), hours }));
const DEFAULT_TIME = '09:00';

export const REMINDER_DEFAULT_TIMES = {
  reminderPeriodStartTime: '08:00',
  reminderFertilityTime: '08:15',
  reminderOvulationTime: '08:30',
  reminderPillDailyTime: '09:00',
  reminderPeriodLateTime: '10:00',
  reminderPMSTime: '19:00',
  reminderPeriodInputTime: '20:00',
  reminderPeriodEndTime: '20:15',
  reminderDailyLogTime: '20:30',
} as const;

/** Parse YYYY-MM-DD as local date (not UTC) to avoid timezone off-by-one */
function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function parseTimeHHmm(value: string | undefined, fallback = DEFAULT_TIME): { hour: number; minute: number } {
  const str = value || fallback;
  const [h, m] = str.split(':').map(Number);
  return { hour: isNaN(h) ? 9 : h, minute: isNaN(m) ? 0 : m };
}

function parseStrictTime(value: string): { hour: number; minute: number } | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return undefined;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function isContraceptionReminderSchedulable(
  profile: ContraceptionReminder,
  now = new Date(),
): boolean {
  const time = parseStrictTime(profile.time);
  if (!time) return false;

  switch (profile.method) {
    case 'pill':
      return true;
    case 'patch':
    case 'ring':
      return parseStrictLocalDate(profile.anchorDate) !== undefined;
    case 'injection':
    case 'iud':
    case 'implant': {
      const dueDate = parseStrictLocalDate(profile.nextDate);
      const warningDays = profile.warningDays;
      if (
        !dueDate ||
        (warningDays !== undefined && (
          !Number.isInteger(warningDays) || warningDays < 0 || warningDays > 365
        ))
      ) {
        return false;
      }
      dueDate.setHours(time.hour, time.minute, 0, 0);
      return dueDate.getTime() > now.getTime();
    }
    default:
      assertNever(profile);
      return false;
  }
}

function localCalendarDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

function contraceptionContent(discrete: boolean, bodyKey = 'notifications.contraception_reminder_desc') {
  return {
    title: i18n.t('notifications.contraception_reminder', { defaultValue: 'Reminder' }),
    body: i18n.t(
      discrete ? 'notifications.contraception_reminder_desc_discrete' : bodyKey,
      { defaultValue: 'You have a scheduled reminder.' },
    ),
  };
}

function addContraceptionOneShot(
  notifications: LocalNotificationSchema[],
  id: number,
  target: Date,
  now: Date,
  method: ContraceptionReminder['method'],
  action: string,
  discrete: boolean,
  bodyKey?: string,
) {
  if (target.getTime() <= now.getTime()) return;
  notifications.push({
    id,
    ...contraceptionContent(discrete, bodyKey),
    channelId: channelFor(discrete),
    extra: { method, action },
    schedule: { at: target, repeats: false, allowWhileIdle: true },
  });
}

function addContraceptionCycle(
  notifications: LocalNotificationSchema[],
  method: 'patch' | 'ring',
  anchorDate: string,
  time: { hour: number; minute: number },
  now: Date,
  discrete: boolean,
) {
  const anchor = parseStrictLocalDate(anchorDate);
  if (!anchor) return;

  const phases = method === 'patch' ? PATCH_PHASES : RING_PHASES;
  const kind = method === 'patch' ? 'contraceptionPatch' : 'contraceptionRing';
  const elapsedCycles = Math.max(0, Math.floor((localCalendarDay(now) - localCalendarDay(anchor)) / 28));

  for (let cycle = 0; cycle < CONTRACEPTION_CYCLES_AHEAD; cycle += 1) {
    for (let phaseIndex = 0; phaseIndex < phases.length; phaseIndex += 1) {
      const phase = phases[phaseIndex];
      if (!phase) continue;
      const target = new Date(anchor);
      target.setDate(target.getDate() + ((elapsedCycles + cycle) * 28) + phase[0]);
      target.setHours(time.hour, time.minute, 0, 0);
      addContraceptionOneShot(
        notifications,
        notificationId(kind, (cycle * phases.length) + phaseIndex),
        target,
        now,
        method,
        phase[1],
        discrete,
      );
    }
  }
}

/** IUD string check: this many days after a period ends. */
const STRING_CHECK_DAYS_AFTER_PERIOD = 3;

/**
 * One string-check reminder, 3 days after the current cycle's period ends, or after the
 * expected next period once that day has passed. Both dates come from the cycle model, so
 * with no forecast (paused, stale, awaiting a period after a pregnancy, no data) nothing is scheduled.
 */
function addIudStringCheck(
  notifications: LocalNotificationSchema[],
  cycleModel: CycleModel,
  time: { hour: number; minute: number },
  now: Date,
  discrete: boolean,
) {
  const { nextPeriod } = cycleModel;
  if (!nextPeriod) return;
  const current = cycleModel.at(toLocalISOString(now));
  const periodEnds = current.cycleStart && current.periodLength
    ? [addDays(current.cycleStart, current.periodLength - 1), nextPeriod.end]
    : [nextPeriod.end];
  for (const end of periodEnds) {
    const target = parseLocalDate(addDays(end, STRING_CHECK_DAYS_AFTER_PERIOD));
    target.setHours(time.hour, time.minute, 0, 0);
    if (target.getTime() > now.getTime()) {
      addContraceptionOneShot(
        notifications,
        notificationId('contraceptionStringCheck'),
        target,
        now,
        'iud',
        'string_check',
        discrete,
        'notifications.contraception_string_check_notification_desc',
      );
      return;
    }
  }
}

/**
 * The pill repeats as one-shots, so today's can be left out once the pill is logged while
 * later days keep theirs. Day 0 is today; its repeats are skipped when `pillTakenToday`, even
 * the ones that fall after midnight. Days the app is not opened beyond PILL_REPEAT_DAYS get
 * only the daily reminder until the next sync.
 */
function addPillRepeats(
  notifications: LocalNotificationSchema[],
  time: { hour: number; minute: number },
  now: Date,
  discrete: boolean,
  pillTakenToday: boolean,
) {
  for (let day = pillTakenToday ? 1 : 0; day < PILL_REPEAT_DAYS; day += 1) {
    for (let repeat = 1; repeat <= PILL_REPEATS; repeat += 1) {
      const target = new Date(now);
      target.setDate(target.getDate() + day);
      target.setHours(time.hour, time.minute + repeat * PILL_REPEAT_MINUTES, 0, 0);
      addContraceptionOneShot(
        notifications,
        notificationId('contraceptionPillRepeat', day * PILL_REPEATS + repeat - 1),
        target,
        now,
        'pill',
        'take',
        discrete,
      );
    }
  }
}

function assertNever(value: never): void {
  void value;
}

function staggerNotificationCollisions(notifications: LocalNotificationSchema[]): void {
  const scheduled = notifications.filter((notification) => notification.schedule?.at instanceof Date);
  const used = new Set<number>();
  for (const notification of [...scheduled].sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime())) {
    const at = new Date(notification.schedule!.at!);
    while (used.has(at.getTime())) at.setMinutes(at.getMinutes() + 15);
    notification.schedule!.at = at;
    used.add(at.getTime());
  }
}

function addContraceptionReminders(
  profile: ContraceptionReminder,
  notifications: LocalNotificationSchema[],
  now: Date,
  discrete: boolean,
  cycleModel: CycleModel,
  pillTakenToday: boolean,
) {
  if (!profile.enabled || !isContraceptionReminderSchedulable(profile, now)) return;
  const time = parseStrictTime(profile.time);
  if (!time) return;

  switch (profile.method) {
    case 'pill':
      notifications.push({
        id: notificationId('contraceptionPill'),
        ...contraceptionContent(discrete),
        channelId: channelFor(discrete),
        extra: { method: profile.method, action: 'take' },
        schedule: { on: time, allowWhileIdle: true },
      });
      if (profile.repeatUntilTaken === true) addPillRepeats(notifications, time, now, discrete, pillTakenToday);
      return;
    case 'patch':
    case 'ring':
      addContraceptionCycle(notifications, profile.method, profile.anchorDate, time, now, discrete);
      return;
    case 'injection':
    case 'iud':
    case 'implant': {
      const dueDate = parseStrictLocalDate(profile.nextDate);
      if (!dueDate) return;
      dueDate.setHours(time.hour, time.minute, 0, 0);
      addContraceptionOneShot(
        notifications,
        notificationId('contraceptionDue'),
        dueDate,
        now,
        profile.method,
        'due',
        discrete,
      );
      const warningDays = profile.warningDays;
      if (warningDays !== undefined) {
        const warningDate = new Date(dueDate);
        warningDate.setDate(warningDate.getDate() - warningDays);
        addContraceptionOneShot(
          notifications,
          notificationId('contraceptionWarning'),
          warningDate,
          now,
          profile.method,
          'warning',
          discrete,
        );
      }
      if (profile.method === 'iud' && profile.stringCheck === true) {
        addIudStringCheck(notifications, cycleModel, time, now, discrete);
      }
      return;
    }
    default:
      return assertNever(profile);
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const { display } = await LocalNotifications.checkPermissions();
    if (display === 'granted') return true;
    const result = await LocalNotifications.requestPermissions();
    return result.display === 'granted';
  } catch {
    return false;
  }
}

export async function canScheduleExactAlarms(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    const ExactAlarm = registerPlugin<{ canSchedule(): Promise<{ granted: boolean }> }>('ExactAlarm');
    const { granted } = await ExactAlarm.canSchedule();
    return granted;
  } catch (e) {
    Logger.warn('canScheduleExactAlarms failed', e);
    return true;
  }
}

export async function openExactAlarmSettings(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    const ExactAlarm = registerPlugin<{ openSettings(): Promise<void> }>('ExactAlarm');
    await ExactAlarm.openSettings();
  } catch (e) {
    Logger.warn('openExactAlarmSettings failed', e);
  }
}

/**
 * Android: create the reminder channel (required for Android 8+). Only the one in use, so the
 * system notification list does not grow a second entry the user never asked for.
 *
 * The description is what shows in system Settings > Apps > Notifications, so it must
 * not name the subject either. It said "Period and daily log reminders" while this feature was being built;
 * name and description are the two fields Android does let an app update in place,
 * so that fix reaches existing installs on the next launch.
 *
 * Shared with Lab, whose reminder needs the channel to exist before it schedules.
 */
export async function createReminderChannel(
  LocalNotifications: Pick<LocalNotificationsPlugin, 'createChannel'>,
  discrete: boolean,
): Promise<void> {
  if (Capacitor.getPlatform() === 'android') {
    await LocalNotifications.createChannel({
      id: channelFor(discrete),
      name: 'Reminders',
      description: 'Scheduled reminders',
      importance: 5, // MAX importance for heads-up
      visibility: discrete ? -1 : 1, // -1 secret: nothing on the lock screen
      vibration: true,
      lights: true
    });
  }
}

let reminderSyncQueue = Promise.resolve();

/**
 * `pillTakenToday`: today's log has `pillTakenAt`. Only the pill "repeat until taken"
 * reminders read it.
 */
export function syncReminderNotifications(settings: AppSettings, cycleModel: CycleModel, pillTakenToday = false): Promise<void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve();

  const nextSync = reminderSyncQueue.then(() => syncReminderNotificationsNow(settings, cycleModel, pillTakenToday));
  reminderSyncQueue = nextSync.catch(() => { });
  return nextSync;
}

async function syncReminderNotificationsNow(settings: AppSettings, cycleModel: CycleModel, pillTakenToday: boolean): Promise<void> {
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');

    const discrete = isDiscreetNotifications(settings);
    const vis = getCycleVisibility(settings);

    await createReminderChannel(LocalNotifications, discrete);

    // Cancel all existing reminders to prevent duplicates
    await LocalNotifications.cancel({ notifications: CYCLE_NOTIFICATION_IDS.map(id => ({ id })) });

    const notifications: LocalNotificationSchema[] = [];
    const now = new Date();

    // --- 1. Daily Repeating Reminders (Only Daily Log today) ---
    // Note: We only keep Daily Log as a repeating daily reminder.
    // Period Start/End etc are date-specific and scheduled below.
    if (settings.reminderDailyLog) {
      const { hour, minute } = parseTimeHHmm(settings.reminderDailyLogTime, REMINDER_DEFAULT_TIMES.reminderDailyLogTime);
      const content = getNotifContent('reminderDailyLog', discrete);
      notifications.push({
        id: notificationId('reminderDailyLog'),
        ...content,
        channelId: channelFor(discrete),
        schedule: {
          on: { hour, minute },
          allowWhileIdle: true
        }
      });
    }

    // --- 1.5 Medication / Pill Reminder ---
    if (settings.contraceptionReminder) {
      addContraceptionReminders(settings.contraceptionReminder, notifications, now, discrete, cycleModel, pillTakenToday);
    } else if (settings.reminderPillDaily) {
      const { hour, minute } = parseTimeHHmm(settings.reminderPillDailyTime, REMINDER_DEFAULT_TIMES.reminderPillDailyTime);
      const content = getNotifContent('reminderPill', discrete);
      notifications.push({
        id: notificationId('reminderPill'),
        ...content,
        channelId: channelFor(discrete),
        schedule: {
          on: { hour, minute },
          allowWhileIdle: true
        }
      });
    }

    // --- 2. Date-Specific One-Shot Reminders ---
    // Every forecast reminder needs a forecast: the model has none when paused, stale or empty.
    const { nextPeriod } = cycleModel;
    if (nextPeriod) {
      // A. Expected Period Start
      if (settings.reminderPeriodStart) {
        const { hour, minute } = parseTimeHHmm(settings.reminderPeriodStartTime, REMINDER_DEFAULT_TIMES.reminderPeriodStartTime);
        const target = parseLocalDate(nextPeriod.start);
        target.setHours(hour, minute, 0, 0);

        if (target.getTime() > now.getTime()) {
          const content = getNotifContent('reminderPeriodStart', discrete);
          notifications.push({
            id: notificationId('reminderPeriodStart'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: target,
              repeats: false,
              allowWhileIdle: true
            }
          });
        }
      }

      // B. Period Input Nudge (Same day as start, usually later)
      if (settings.reminderPeriodInput) {
        const { hour, minute } = parseTimeHHmm(settings.reminderPeriodInputTime, REMINDER_DEFAULT_TIMES.reminderPeriodInputTime);
        const target = parseLocalDate(nextPeriod.start);
        target.setHours(hour, minute, 0, 0);

        if (target.getTime() > now.getTime()) {
          const content = getNotifContent('reminderPeriodInput', discrete);
          notifications.push({
            id: notificationId('reminderPeriodInput'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: target,
              repeats: false,
              allowWhileIdle: true
            }
          });
        }
      }

      // C. Expected Period End
      if (settings.reminderPeriodEnd) {
        const { hour, minute } = parseTimeHHmm(settings.reminderPeriodEndTime, REMINDER_DEFAULT_TIMES.reminderPeriodEndTime);
        const target = parseLocalDate(nextPeriod.end);
        target.setHours(hour, minute, 0, 0);

        if (target.getTime() > now.getTime()) {
          const content = getNotifContent('reminderPeriodEnd', discrete);
          notifications.push({
            id: notificationId('reminderPeriodEnd'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: target,
              repeats: false,
              allowWhileIdle: true
            }
          });
        }
      }

      // D. Fertility reminder
      if (vis.fertile && settings.reminderFertility && cycleModel.fertileNext) {
        const { hour, minute } = parseTimeHHmm(settings.reminderFertilityTime, REMINDER_DEFAULT_TIMES.reminderFertilityTime);
        const target = parseLocalDate(cycleModel.fertileNext.start);
        target.setHours(hour, minute, 0, 0);

        if (target.getTime() > now.getTime()) {
          const content = getNotifContent('reminderFertility', discrete);
          notifications.push({
            id: notificationId('reminderFertility'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: target,
              repeats: false,
              allowWhileIdle: true
            }
          });
        }
      }

      // E. Ovulation Specific
      if (vis.ovulation && settings.reminderOvulation && cycleModel.ovulationNext) {
        const { hour, minute } = parseTimeHHmm(settings.reminderOvulationTime, REMINDER_DEFAULT_TIMES.reminderOvulationTime);
        // Alert usually ON the day OR day before? Bodies says 'Estimated ovulation is tomorrow.'
        // So we schedule it for OvulationDate - 1 day
        const target = parseLocalDate(cycleModel.ovulationNext);
        target.setDate(target.getDate() - 1);
        target.setHours(hour, minute, 0, 0);

        if (target.getTime() > now.getTime()) {
          const content = getNotifContent('reminderOvulation', discrete);
          notifications.push({
            id: notificationId('reminderOvulation'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: target,
              repeats: false,
              allowWhileIdle: true
            }
          });
        }
      }

      // --- 3. Smart Reminders (PMS & Late) ---
      // A. PMS Reminder: the start of the model's PMS window, the same one the calendar paints.
      if (vis.pms && settings.reminderPMS && cycleModel.pmsNext && cycleModel.rules.pms > 0) {
        const { hour, minute } = parseTimeHHmm(settings.reminderPMSTime, REMINDER_DEFAULT_TIMES.reminderPMSTime);
        const targetDate = parseLocalDate(cycleModel.pmsNext.start);
        targetDate.setHours(hour, minute, 0, 0);

        if (targetDate.getTime() > now.getTime()) {
          const content = getNotifContent('reminderPMS', discrete);
          notifications.push({
            id: notificationId('reminderPMS'),
            ...content,
            channelId: channelFor(discrete),
            schedule: {
              at: targetDate,
              repeats: false,
              allowWhileIdle: true
            }
          });
        } else {
          // Catch-up: the PMS slot for today already passed, so aim at the next one.
          // Anchoring to a fixed time (rather than now + 10min) means the repeated syncs
          // triggered by every settings change converge on the same instant instead of
          // pushing the notification further out each time.
          const oneDayBefore = parseLocalDate(cycleModel.pmsNext.end);
          if (now.getTime() < oneDayBefore.getTime()) {
            const catchUpTime = new Date(now);
            catchUpTime.setDate(catchUpTime.getDate() + 1);
            catchUpTime.setHours(hour, minute, 0, 0);
            const content = getNotifContent('reminderPMS', discrete);
            notifications.push({
              id: notificationId('reminderPMS'),
              ...content,
              channelId: channelFor(discrete),
              schedule: { at: catchUpTime, repeats: false, allowWhileIdle: true }
            });
          }
        }
      }

      // B. Late Period Reminder (Checks for 7 days)
      if (settings.reminderPeriodLate) {
        const { hour, minute } = parseTimeHHmm(settings.reminderPeriodLateTime, REMINDER_DEFAULT_TIMES.reminderPeriodLateTime);
        const startDate = parseLocalDate(nextPeriod.start);
        startDate.setDate(startDate.getDate() + 1);
        startDate.setHours(hour, minute, 0, 0);

        for (let i = 0; i < LATE_CHECK_DAYS; i++) {
          const checkDate = new Date(startDate);
          checkDate.setDate(checkDate.getDate() + i);
          if (checkDate.getTime() > now.getTime()) {
            const content = getNotifContent('reminderLate', discrete);
            notifications.push({
              id: notificationId('reminderLate', i),
              ...content,
              channelId: channelFor(discrete),
              schedule: {
                at: checkDate,
                repeats: false,
                allowWhileIdle: true
              }
            });
          }
        }
      }
    }

    if (notifications.length > 0) {
      staggerNotificationCollisions(notifications);
      await LocalNotifications.schedule({ notifications });
    }

  } catch (e) {

    Logger.warn('syncReminderNotifications failed', e);
  }
}

export async function clearDeliveredNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.removeAllDeliveredNotifications();
  } catch (e) {
    Logger.warn('Failed to clear notifications', e);
  }
}



export async function openNotificationSettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { AndroidSettings, IOSSettings } = await import('capacitor-native-settings');
    if (Capacitor.getPlatform() === 'android') {
      await (AndroidSettings as any).open({
        option: 'app_notification',
      });
    } else {
      await (IOSSettings as any).open({
        option: 'app_notification',
      });
    }
  } catch (e) {
    Logger.warn('Failed to open settings', e);
  }
}
