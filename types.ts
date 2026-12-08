export type FlowIntensity = 'light' | 'medium' | 'heavy' | 'spotting' | null;
export type FirstDayOfWeek = 'monday' | 'sunday' | 'saturday';

// Big 5 Menstrual Moods - covers 95% of cycle-related mood shifts

export interface MoodOptionConfig {
  id: string;
  labelKey: string;
  color: string;
  dark: string;
  shadow: string;
  emoji: string;
}

export const MOOD_OPTIONS: MoodOptionConfig[] = [
  { id: 'energetic', labelKey: 'log.mood_energetic', color: '#f59e0b', dark: '#92400e', shadow: 'rgba(245, 158, 11, 0.4)', emoji: '⚡' },
  { id: 'calm', labelKey: 'log.mood_calm', color: '#7598a0', dark: '#2f4b52', shadow: 'rgba(117, 152, 160, 0.4)', emoji: '😌' },
  { id: 'happy', labelKey: 'log.mood_happy', color: '#34d399', dark: '#065f46', shadow: 'rgba(52, 211, 153, 0.4)', emoji: '😊' },
  { id: 'confident', labelKey: 'log.mood_confident', color: '#a78bfa', dark: '#4c1d95', shadow: 'rgba(167, 139, 250, 0.4)', emoji: '💪' },
  { id: 'focused', labelKey: 'log.mood_focused', color: '#60a5fa', dark: '#1e3a5f', shadow: 'rgba(96, 165, 250, 0.4)', emoji: '🎯' },
  { id: 'tired', labelKey: 'log.mood_tired', color: '#94a3b8', dark: '#334155', shadow: 'rgba(148, 163, 184, 0.4)', emoji: '😴' },
  { id: 'foggy', labelKey: 'log.mood_foggy', color: '#a1a1aa', dark: '#3f3f46', shadow: 'rgba(161, 161, 170, 0.4)', emoji: '🌫️' },
  { id: 'sad', labelKey: 'log.mood_sad', color: '#9BA4CC', dark: '#3b4263', shadow: 'rgba(155, 164, 204, 0.4)', emoji: '😔' },
  { id: 'anxious', labelKey: 'log.mood_anxious', color: '#f97316', dark: '#9a3412', shadow: 'rgba(249, 115, 22, 0.4)', emoji: '😰' },
  { id: 'irritable', labelKey: 'log.mood_irritable', color: '#fb7185', dark: '#9f1239', shadow: 'rgba(251, 113, 133, 0.4)', emoji: '😠' },
  { id: 'mood_swings', labelKey: 'log.mood_mood_swings', color: '#c084fc', dark: '#6b21a8', shadow: 'rgba(192, 132, 252, 0.4)', emoji: '🎭' },
  { id: 'sensitive', labelKey: 'log.mood_sensitive', color: '#fda4af', dark: '#9f1239', shadow: 'rgba(253, 164, 175, 0.4)', emoji: '🫶' },
];

// Fertility & Libido Tracking
export type DischargeType = 'dry' | 'sticky_creamy' | 'egg_white' | 'unusual' | null;
export type SexDriveType = 'high' | 'medium' | 'low' | null;
export type SexType = 'protected' | 'unprotected' | null;
/** Home test result (ovulation/LH, pregnancy). Logged only: it never changes the forecast. */
export type TestResult = 'negative' | 'positive';

export interface DailyLog {
  date: string; // ISO YYYY-MM-DD
  flow: FlowIntensity;
  symptoms: string[];
  notes: string;
  mood?: string[]; // MOOD_OPTIONS ids; legacy single-string logs are migrated on load
  discharge?: DischargeType;
  ovulationTest?: TestResult;
  pregnancyTest?: TestResult;
  sexDrive?: SexDriveType;
  sexType?: SexType;
  pillTakenAt?: string; // Local HH:mm time when birth control pill was taken
  meds?: string[]; // Free-form names of other medications/supplements taken this day
  // --- Medical Flags ---
  ignoreForAverages?: boolean;   // Manual override for outliers (miscarriage, stress, etc)
  /** This day starts a pregnancy. The span ends at `pregnancyEnd` or the day before the next period, whichever is first. */
  pregnancyStart?: boolean;
  /** Last day of a pregnancy, inclusive. Read as `=== true`. A period starting earlier ends the span first. */
  pregnancyEnd?: boolean;

}

// Explicit Cycle Management
export interface PeriodRecord {
  id: string; // UUID v4 or ISO date of start
  startDate: string; // YYYY-MM-DD
  days: number; // Stored duration
  activeDays?: number[]; // indices relative to startDate that actually have bleeding
  isWithdrawalBleed?: boolean; // Tagged if created while on birth control
  ignoreForAverages?: boolean; // Manual override for outlier cycles (miscarriage, stress, etc)
}

export interface Cycle {
  startDate: string;
  endDate?: string;
  length?: number;
  periodLength?: number; // Count of actual bleeding days (activeDays.length)
  spanDays?: number;     // Full span from start to end (includes skip days)
  /** True if 18 <= length <= 45 (used for averages and fertile display) */
  isValid?: boolean;
  /** True if length > 60 (tracking gap; exclude from averages, hide fertile in UI) */
  isOutlier?: boolean;
  /** True if period was logged while on birth control (exclude from natural cycle stats) */
  isWithdrawalBleed?: boolean;
  /** Manual override to exclude this cycle from adaptive predictions */
  ignoreForAverages?: boolean;
  /** A pregnancy started inside this cycle, so its length is a pregnancy, not a tracking gap */
  isPregnancy?: boolean;
  isOngoing?: boolean;
  // Computed Fertile Window (for historical display)
  ovulationDate?: string;
  fertileStart?: string;
  fertileEnd?: string;
}

export interface SymptomConfig {
  id: string;
  label: string;
  isHidden: boolean;
}

export type ContraceptionReminder =
  | {
      enabled: boolean;
      method: 'pill';
      time: string;
      /** Remind again every 30 minutes, up to 3 times, until the day's pill is logged as taken. Absent = off. */
      repeatUntilTaken?: boolean;
    }
  | { enabled: boolean; method: 'patch' | 'ring'; time: string; anchorDate: string }
  | {
      enabled: boolean;
      method: 'injection' | 'iud' | 'implant';
      time: string;
      nextDate: string;
      warningDays?: number;
      /** IUD only: also remind to check the strings 3 days after each period ends. Absent = off. */
      stringCheck?: boolean;
    };

/** What the person uses Mooneva for. See services/logic/goal.ts. */
export type UserGoal = 'track' | 'fertility' | 'birthControl' | 'pregnancy' | 'irregular';
/** The goals that are saved; Pregnant and Birth control are always worked out from the data. */
export type SavedGoal = Extract<UserGoal, 'track' | 'fertility' | 'irregular'>;

export interface AppSettings {
  labEnabled?: boolean; // Shows the Lab tab; off by default
  // Security Feature: Disguises app as Task Manager
  discreteMode: boolean;
  // Neutral reminder texts and the private channel, without hiding the app. Absent = off.
  discreetNotifications?: boolean;
  darkNeumorphism?: boolean;

  userName: string;
  pin?: string; // Legacy plaintext PIN (migrated to pinHash/pinSalt on startup)
  pinHash?: string; // Salted PBKDF2-SHA256 hash of PIN
  pinSalt?: string; // Random per-device/per-PIN salt
  lockTimeout?: 0 | 30 | 120; // seconds before re-locking after backgrounding; 0 = immediate
  onboardingCompleted?: boolean;
  goal?: SavedGoal; // Read it through displayGoal: absent on older installs, and Pregnant/Birth control come from the data
  adaptivePrediction?: boolean; // If true, derive cycle/period length from history

  // Edge Case Settings
  predictionsPaused: boolean; // Pause predictions (covers pregnancy, irregular cycles, etc.)
  isOnBirthControl: boolean;  // If true, hide fertile window and tag bleeds as withdrawal
  cycleLengthBeforeBirthControl?: number; // Kept aside when birth control goes on; put back when it goes off if the cycle is still 28
  historyArchivedDate?: string;

  // New Configs
  symptoms: SymptomConfig[];

  // --- Prediction Settings (user-defined, no adaptive) ---
  cycleLength: number;            // User's typical cycle length (default: 28)
  periodLength: number;           // User's typical period length (default: 5)
  lutealPhaseLength: number;      // Days from ovulation to period (default: 14)
  pmsLength: number;              // Days before period for PMS warning (default: 3)
  showFertileWindow: boolean;     // Whether to display fertile window
  hideFertilityLevel?: boolean;   // Whether to hide the fertility level on the status card
  showOvulation?: boolean;        // Show the estimated ovulation day without the fertile window (absent = off; see getCycleVisibility)

  // Notification / Reminder toggles
  reminderPeriodStart?: boolean;
  reminderPeriodEnd?: boolean;
  reminderPeriodInput?: boolean;
  reminderFertility?: boolean;
  reminderOvulation?: boolean;
  reminderDailyLog?: boolean;
  // Reminder times (HH:mm, 24h) – shown when corresponding toggle is on
  reminderPeriodStartTime?: string;
  reminderPeriodEndTime?: string;
  reminderPeriodInputTime?: string;
  reminderFertilityTime?: string;
  reminderOvulationTime?: string;
  reminderDailyLogTime?: string;

  // Smart Reminders
  reminderPMS?: boolean; // pmsLength days before
  reminderPMSTime?: string;
  reminderPeriodLate?: boolean; // Late period prompt
  reminderPeriodLateTime?: string;

  showPMS?: boolean; // Show PMS warning zone on calendar

  // Pill / Birth Control Reminders
  /** @deprecated Use contraceptionReminder for new settings; retained for migration compatibility. */
  reminderPillDaily?: boolean;
  /** @deprecated Use contraceptionReminder.time for new settings; retained for migration compatibility. */
  reminderPillDailyTime?: string;
  contraceptionReminder?: ContraceptionReminder;

  /** Kid mode: hides the Sex & Libido tracking everywhere in the app. */
  kidMode?: boolean;

  // Global Behaviour
  firstDayOfWeek?: FirstDayOfWeek;

  // --- Automatic encrypted backup (device-local; never travels inside a backup) ---
  autoBackupEnabled?: boolean;
  /** false: automatic backups are plain .json files, the person's choice. Absent (every install before 2026-12) means encrypted. */
  autoBackupEncrypted?: boolean;
  /** Opaque native folder handle: a SAF tree URI on Android, a security-scoped bookmark on iOS. */
  autoBackupTarget?: string;
  /** Human-readable folder name, shown in Settings so the user knows where backups land. */
  autoBackupTargetLabel?: string;
  /** Epoch ms of the last successful write. */
  autoBackupLastRunAt?: number;
  /** Fingerprint of the data at the last successful write, used to skip unchanged backups. */
  autoBackupLastFingerprint?: string;
  /** Message from the last failed attempt, surfaced in Settings so failures are never silent. */
  autoBackupLastError?: string;
  /**
   * Epoch ms of the last manual export that worked (device-local like the fields above: never in a backup,
   * kept on restore). Absent on installs that never exported. Read it through utils/backupStatus.ts.
   */
  lastManualBackupAt?: number;
}

const BIG_6 = [
  'Cramps', 'Headache', 'Bloating', 'Tenderness', 'Fatigue', 'Acne'
];

const BODY_GUT = [
  'Backache', 'Nausea', 'Digestion', 'Insomnia', 'Cravings', 'Joint Pain', 'Fever', 'Chills'
];

const MORE_SYMPTOMS = [
  'Dizziness', 'Hot Flashes', 'Loss of Appetite'
];

const ALL_DEFAULT_SYMPTOMS = [...BIG_6, ...BODY_GUT, ...MORE_SYMPTOMS];

export const INITIAL_SYMPTOMS: SymptomConfig[] = ALL_DEFAULT_SYMPTOMS.map(s => ({
  id: s.toLowerCase(),
  label: s,
  isHidden: false
}));


export interface BackupData {
  data: Record<string, DailyLog>;
  settings: AppSettings;
  timestamp: string;
  periods?: PeriodRecord[];
  lab?: unknown; // Lab data, present only when the Lab key exists on disk
}

export interface DayMeta {
  date: string;
  isToday: boolean;
  isValidMonth: boolean; // Computed by Calendar, but meta can know it if provided month context
  // Status
  isPeriod: boolean; // Inside the period span
  isBleeding: boolean; // Actually had bleeding (respects activeDays) - excludes trailing spotting
  isPeriodSpan: boolean; // Part of the period's visual span, including trailing spotting
  isCycleStart?: boolean; // New cycle start
  isSpotting: boolean;
  dayOfPeriod?: number;
  /** Day number within the current cycle - what the calendar badge shows. */
  dayOfCycle?: number;
  periodId?: string;
  isForecastPeriod: boolean; // Predicted
  isFertile: boolean;
  isOvulation: boolean;
  isPMS: boolean;
  isWithdrawalBleed?: boolean;
  /** Inside a pregnancy span (marker day through the day before the next period) */
  isPregnancy?: boolean;
  /** 1-based week within that span, for the dashboard headline */
  pregnancyWeek?: number;
  isUnavailableFuture?: boolean;
  // Visuals
  intensity?: FlowIntensity;
  symptoms?: string[];
  mood?: string[];
}
