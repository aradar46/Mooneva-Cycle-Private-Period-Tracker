// When the user last made a backup, and when to remind them. Used by Data Management and the home banner.

const DAY_MS = 24 * 60 * 60 * 1000;
/** A backup older than this is "old". The banner also stays hidden this long after it is dismissed. */
export const BACKUP_REMINDER_DAYS = 30;

/** UI state, not app data: this device only, never in a backup. Epoch ms of the dismissal. */
const BANNER_DISMISSED_KEY = 'mooneva_backup_banner_dismissed_at';

interface BackupTimes {
    lastManualBackupAt?: number;
    autoBackupLastRunAt?: number;
}

/** The newer of the manual and the automatic backup, or undefined when there has never been one. */
export const lastBackupAt = (s: BackupTimes): number | undefined => {
    const times = [s.lastManualBackupAt, s.autoBackupLastRunAt].filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
    return times.length > 0 ? Math.max(...times) : undefined;
};

export const isBackupOld = (s: BackupTimes, now: number): boolean => {
    const last = lastBackupAt(s);
    return last === undefined || now - last > BACKUP_REMINDER_DAYS * DAY_MS;
};

export const isBackupBannerDismissed = (now: number): boolean => {
    const at = Number(localStorage.getItem(BANNER_DISMISSED_KEY));
    return Number.isFinite(at) && at > 0 && now - at < BACKUP_REMINDER_DAYS * DAY_MS;
};

export const dismissBackupBanner = (now: number): void => {
    localStorage.setItem(BANNER_DISMISSED_KEY, String(now));
};
