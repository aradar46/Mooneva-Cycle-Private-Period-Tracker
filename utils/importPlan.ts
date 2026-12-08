// What an import from another app would change, worked out before anything is written.
// The screen shows these numbers first and writes exactly these results, so the two cannot disagree.
import type { DailyLog, PeriodRecord } from '../types';
import { addDays } from './dateUtils';
import { hasDailyLogContent } from './dailyLogContent';

export type ImportMode = 'add' | 'replace';

export interface ImportPlan {
    /** Periods that will be written (in Add mode: the new ones only). */
    periods: PeriodRecord[];
    /** Day logs that will be written (in Add mode: the new ones only). */
    logs: Record<string, DailyLog>;
    /** Imported periods left out because they overlap one the user already has. Always 0 in Replace mode. */
    skippedPeriods: number;
}

const endOf = (p: { startDate: string; days: number }) => addDays(p.startDate, Math.max(p.days, 1) - 1);

/** True when Mooneva holds any period or any day with content, so an import must ask Add or Replace. */
export const hasExistingData = (logs: Record<string, DailyLog>, periods: PeriodRecord[]): boolean =>
    periods.length > 0 || Object.values(logs).some(hasDailyLogContent);

/**
 * Add: an imported period that overlaps an existing one is skipped with all its day logs, and an imported
 * log never replaces a day the user already has. Existing data is never changed.
 * Replace: everything in the file is used; the caller writes it in place of the old periods and logs.
 */
export const planImport = (
    imported: { logs: Record<string, DailyLog>; periods: PeriodRecord[] },
    existingLogs: Record<string, DailyLog>,
    existingPeriods: PeriodRecord[],
    mode: ImportMode,
): ImportPlan => {
    if (mode === 'replace') return { periods: imported.periods, logs: imported.logs, skippedPeriods: 0 };

    const overlaps = (p: PeriodRecord) => existingPeriods.some(e => p.startDate <= endOf(e) && e.startDate <= endOf(p));
    const skipped = imported.periods.filter(overlaps);
    const logs: Record<string, DailyLog> = {};
    for (const [date, log] of Object.entries(imported.logs)) {
        if (date in existingLogs) continue;
        if (skipped.some(p => date >= p.startDate && date <= endOf(p))) continue;
        logs[date] = log;
    }
    return { periods: imported.periods.filter(p => !overlaps(p)), logs, skippedPeriods: skipped.length };
};
