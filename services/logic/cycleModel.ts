import type { AppSettings, PeriodRecord } from '../../types';
import { addDays, diffInDays } from '../../utils/dateUtils';
import { computeAdaptiveLengths, findPregnancySpan, getEligibleCycles, getPastCycles, isCycleOutlier, markPregnancyCycles, resolveCycleRules } from './cycle';
import type { PregnancySpan } from './cycle';
import { isAdaptiveActive } from './settingsInterlocks';
import type { CycleDayPhase } from './status';

/** The fertile window is the ovulation day and the five days before it. */
const FERTILE_DAYS_BEFORE_OVULATION = 5;
const PEAK_FERTILE_DAYS_BEFORE_OVULATION = 2;

export type CycleDayKind = 'past' | 'running' | 'predicted' | 'before_first' | 'none';

/** What is true about one date. Facts only: no display setting is applied here. */
export interface CycleDayInfo {
    date: string;
    kind: CycleDayKind;
    cycleStart: string | null;
    cycleDay: number | null;
    /** Actual length for a past cycle, the effective length otherwise. */
    cycleLength: number | null;
    periodLength: number | null;
    phase: CycleDayPhase | null;
    isFertile: boolean;
    isPeakFertile: boolean;
    isOvulation: boolean;
    isPms: boolean;
    isForecastPeriod: boolean;
    ovulationDate: string | null;
    /** Start of the next cycle: the real one for a past cycle, the expected one otherwise, the first logged start before it. */
    nextStart: string | null;
    /** Days the period is late. Only set for `today`, 0 for every other date. */
    lateDays: number;
    isStale: boolean;
    /** The date is inside a pregnancy that no period has followed: nothing is forecast. */
    awaitingPeriod: boolean;
}

export type CycleModelSettings = Pick<
    AppSettings,
    'cycleLength' | 'periodLength' | 'lutealPhaseLength' | 'pmsLength' | 'adaptivePrediction'
    | 'isOnBirthControl' | 'predictionsPaused' | 'historyArchivedDate'
>;

/**
 * One model of "which phase is this date in", built once per data change.
 * Past dates come from the real cycles. The latest cycle runs until the expected next
 * start; later dates follow latest start + k x cycle length. From the expected start on
 * (the due day included; the day after it the period is late) the latest cycle runs on with
 * no end and nothing new is forecast until a period is logged. A stale or paused record forecasts nothing.
 * `awaitingPregnancyStart` is the start of a pregnancy no period has followed. From that
 * date on nothing is forecast, until a period starts (then the caller stops passing it).
 * `pregnancySpans` lets the adaptive average skip the cycle a pregnancy started inside. That
 * past cycle also has no ovulation, fertile or PMS day (they would be counted back from the
 * period after the pregnancy), and its days inside the span have no cycle day or phase.
 * Periods before `historyArchivedDate` are dropped: no past-cycle flags for those days.
 */
export const buildCycleModel = (
    periods: PeriodRecord[],
    settings: CycleModelSettings,
    today: string,
    awaitingPregnancyStart?: string,
    pregnancySpans: PregnancySpan[] = []
) => {
    if (settings.historyArchivedDate) {
        const archived = settings.historyArchivedDate;
        periods = periods.filter(p => p.startDate >= archived);
    }
    let cycleLength = settings.cycleLength;
    let periodLength = settings.periodLength;
    const adaptive = isAdaptiveActive(settings)
        ? computeAdaptiveLengths(getEligibleCycles(markPregnancyCycles(getPastCycles(periods), pregnancySpans)))
        : null;
    if (adaptive) ({ cycleLength, periodLength } = adaptive);
    const rules = resolveCycleRules({
        cycleLength,
        periodLength,
        lutealPhaseLength: settings.lutealPhaseLength,
        pmsLength: settings.pmsLength,
    });

    // getPastCycles fits the user's luteal to each cycle's real length (the same fitLuteal as rules), and leaves
    // the ovulation out of cycles that may not have one. A cycle a pregnancy started inside has none:
    // it would be counted back from the period after the pregnancy.
    const closed = markPregnancyCycles(getPastCycles(periods, undefined, Math.max(1, settings.lutealPhaseLength)), pregnancySpans).map(c => ({
        start: c.startDate,
        next: addDays(c.startDate, c.length!),
        length: c.length!,
        span: c.spanDays!,
        ov: c.isPregnancy ? null : c.ovulationDate ?? null,
    }));
    const latest = periods.reduce<PeriodRecord | null>((a, p) => (!a || p.startDate > a.startDate ? p : a), null);
    const starts = latest ? [...closed.map(c => c.start), latest.startDate] : [];
    const isStale = !!latest && isCycleOutlier(diffInDays(today, latest.startDate));
    const forecasts = !!latest && !isStale && !settings.predictionsPaused;

    const lastStart = latest?.startDate ?? '';
    const expected = forecasts ? addDays(lastStart, rules.cycleLength) : null;
    // Due today or late: the running cycle has no end yet. Only a day after the due day is late (lateDays > 0).
    const dueOrLate = !!expected && today >= expected;

    const blank = (date: string, kind: CycleDayKind): CycleDayInfo => ({
        date, kind, cycleStart: null, cycleDay: null, cycleLength: null, periodLength: null, phase: null,
        isFertile: false, isPeakFertile: false, isOvulation: false, isPms: false, isForecastPeriod: false,
        ovulationDate: null, nextStart: null, lateDays: 0, isStale, awaitingPeriod: false,
    });

    const info = (
        date: string, kind: CycleDayKind, start: string, length: number, period: number,
        next: string, ov: string | null, withPms: boolean, forecast: boolean, lateDays = 0,
    ): CycleDayInfo => {
        const cycleDay = diffInDays(date, start) + 1;
        const toOv = ov ? diffInDays(date, ov) : null;
        const isOvulation = toOv === 0;
        const isPms = withPms && rules.pms > 0 && date < next && date >= addDays(next, -rules.pms);
        const phase: CycleDayPhase | null =
            cycleDay <= period ? 'menstrual'
            : isOvulation ? 'ovulation'
            : isPms ? 'pms'
            : toOv === null ? null
            : toOv < 0 ? 'follicular' : 'luteal';
        return {
            date, kind, cycleStart: start, cycleDay, cycleLength: length, periodLength: period, phase,
            isFertile: toOv !== null && toOv >= -FERTILE_DAYS_BEFORE_OVULATION && toOv <= 0,
            isPeakFertile: toOv !== null && toOv >= -PEAK_FERTILE_DAYS_BEFORE_OVULATION && toOv <= 0,
            isOvulation, isPms, isForecastPeriod: forecast,
            ovulationDate: ov, nextStart: next, lateDays, isStale, awaitingPeriod: false,
        };
    };

    const at = (date: string): CycleDayInfo => {
        if (awaitingPregnancyStart && date >= awaitingPregnancyStart) return { ...blank(date, 'none'), awaitingPeriod: true };
        if (starts.length === 0) return blank(date, 'none');
        if (date < starts[0]) return { ...blank(date, 'before_first'), nextStart: starts[0] };
        // Last start on or before date.
        let lo = 0;
        let hi = starts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (starts[mid] <= date) lo = mid; else hi = mid - 1;
        }
        if (lo < closed.length) {
            const c = closed[lo];
            // A pregnancy day is not a cycle day. Its span always ends before the next period, so it sits inside this cycle.
            if (findPregnancySpan(pregnancySpans, date)) return blank(date, 'past');
            return info(date, 'past', c.start, c.length, c.span, c.next, c.ov, false, false);
        }
        if (!expected) {
            // A stale or paused record forecasts nothing, but a day before today inside the newest cycle still has its cycle day.
            return date < today
                ? { ...blank(date, 'none'), cycleStart: lastStart, cycleDay: diffInDays(date, lastStart) + 1 }
                : blank(date, 'none');
        }

        if (date < expected || dueOrLate) {
            // From the expected start on (due today, or late) the cycle keeps running and nothing new
            // is forecast: no ovulation, fertile or PMS day and no next cycle, until a period is
            // logged. Only the expected period itself stays marked.
            return info(date, 'running', lastStart, rules.cycleLength, latest!.days, expected,
                date >= expected ? null : addDays(expected, -rules.luteal), true,
                date >= expected && date <= addDays(expected, rules.periodLength - 1),
                date === today && dueOrLate ? diffInDays(today, expected) : 0);
        }
        const start = addDays(lastStart, Math.floor(diffInDays(date, lastStart) / rules.cycleLength) * rules.cycleLength);
        const next = addDays(start, rules.cycleLength);
        return info(date, 'predicted', start, rules.cycleLength, rules.periodLength, next,
            addDays(next, -rules.luteal), true, date <= addDays(start, rules.periodLength - 1));
    };

    // The next-period exports follow the same rule: nothing is expected while a pregnancy awaits a period.
    const upcoming = awaitingPregnancyStart ? null : expected;

    return {
        rules,
        at,
        nextPeriod: upcoming ? { start: upcoming, end: addDays(upcoming, rules.periodLength - 1) } : null,
        ovulationNext: upcoming ? addDays(upcoming, -rules.luteal) : null,
        fertileNext: upcoming ? { start: addDays(upcoming, -rules.luteal - FERTILE_DAYS_BEFORE_OVULATION), end: addDays(upcoming, -rules.luteal) } : null,
        pmsNext: upcoming ? { start: addDays(upcoming, -rules.pms), end: addDays(upcoming, -1) } : null,
        isStale,
        /** The cycle and period lengths come from history (adaptive on and enough eligible cycles), not from settings. */
        adaptiveApplied: !!adaptive,
    };
};

export type CycleModel = ReturnType<typeof buildCycleModel>;
