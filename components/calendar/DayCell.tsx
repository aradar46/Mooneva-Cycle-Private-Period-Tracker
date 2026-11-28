import React from 'react';
import { DayMeta, AppSettings, DailyLog } from '../../types';
import { diffInDays, getTodayStr } from '../../utils/dateUtils';
import { useTranslation } from 'react-i18next';
import { formatNumber, useDisplayFormat } from '../../services/displayFormat';
import { SexMarkerIcon } from './SexMarkerIcon';
import { TestStripIcon } from './TestStripIcon';
import { getCycleVisibility } from '../../services/logic/settingsInterlocks';

interface DayCellProps {
    date: Date;
    dateStr: string; // ISO string
    isCurrentMonth: boolean;
    meta: DayMeta;
    log?: DailyLog | null;
    hasLog: boolean;
    isSelected: boolean;
    isEditMode: boolean;
    settings: AppSettings;
    onDateClick: (dateStr: string) => void;
    onToggleBleedingDay?: (dateStr: string) => void;
    idx?: number; // retained for callers/tests; shape styling was removed
    label?: number; // Optional custom label (e.g. for Jalali day number)
}

export const DayCell: React.FC<DayCellProps> = ({
    date,
    dateStr,
    isCurrentMonth,
    meta,
    log,
    hasLog,
    isSelected,
    isEditMode,
    settings,
    onDateClick,
    onToggleBleedingDay,
    label
}) => {
    const { t } = useTranslation();
    const fmt = useDisplayFormat();
    const hasFlow = meta.isPeriodSpan;
    const isInsideSpan = meta.isPeriod;
    const isStart = meta.isCycleStart;

    // Also check for flow logs (independent from period spans)
    const hasFlowLog = meta.intensity && meta.intensity !== 'spotting';

    // Predictions (hidden when in Edit Mode)
    const isPredPeriod = isEditMode ? false : meta.isForecastPeriod;
    const isPredFertile = isEditMode ? false : meta.isFertile;
    const isOvulation = isEditMode ? false : meta.isOvulation;
    // meta.isPMS already accounts for settings.showPMS (see useMoonevaModel.getDayMeta)
    const isPMS = isEditMode ? false : meta.isPMS;
    const isToday = meta.isToday;

    const hasSymptoms = (meta.symptoms?.length || 0) > 0;
    const isSpotting = meta.isSpotting;
    const sexType = settings.kidMode ? undefined : log?.sexType;
    // Only a positive test gets a marker, and only where fertility signs are shown (same rule as the log input).
    const cycleVis = getCycleVisibility(settings);
    const hasPositiveOvulationTest = log?.ovulationTest === 'positive' && (cycleVis.fertile || cycleVis.ovulation);
    // Not a fertility sign, so no visibility rule.
    const hasPositivePregnancyTest = log?.pregnancyTest === 'positive';
    // The day the span was marked. The rest of the span carries the wash only, so without
    // this the start is indistinguishable from any other day inside it.
    const isPregnancyStart = !!log?.pregnancyStart;
    // Last day of the pregnancy; same slot as the start sprout, which wins on a one-day span.
    // A marker only counts inside a pregnancy span (meta.isPregnancy comes from getPregnancySpans): after a period cut the span short it is a leftover.
    const isPregnancyEnd = log?.pregnancyEnd === true && !!meta.isPregnancy;

    const todayStr = getTodayStr();
    const isFutureLocked = diffInDays(dateStr, todayStr) > 7;

    let containerClass = "bg-transparent text-slate-600 hover:bg-white/70 border border-transparent";
    let shapeClass = "rounded-2xl";

    // Priority: Period active days > Period span > Predictions
    if (hasFlow || hasFlowLog) {
        // Active bleeding day (either via activeDays or flow log)
        containerClass = `bg-rose-100 text-rose-700 z-10`;
        if ((isPredFertile || isOvulation) && !isSelected) {
            containerClass += ` ring-2 ring-emerald-400 ring-inset`;
        }
        shapeClass = "rounded-full";
    } else if (isInsideSpan) {
        // Gap day (inside period span but not bleeding)
        containerClass = `bg-rose-50/70 text-rose-600 border border-rose-200/60`;
        if ((isPredFertile || isOvulation) && !isSelected) {
            containerClass += ` ring-2 ring-emerald-400/50 ring-inset`;
        }
        shapeClass = "rounded-full";
    } else if (isEditMode) {
        if (isFutureLocked) {
            containerClass = `bg-transparent text-slate-300 border border-transparent opacity-40 grayscale pointer-events-none`;
        } else {
            containerClass = `bg-slate-50/40 text-slate-500 border border-dashed border-slate-300 hover:border-rose-400/60 hover:bg-rose-50/70 hover:text-rose-700`;
        }
        shapeClass = "rounded-xl";
    } else if (isPredPeriod) {
        containerClass = `bg-transparent border-2 border-dashed border-rose-300 text-rose-600`;
        shapeClass = "rounded-full";
    } else if (isOvulation) {
        containerClass = `bg-transparent border-2 border-teal-300 text-teal-700 z-10`;
        shapeClass = "rounded-full";
    } else if (isPredFertile) {
        containerClass = `border-2 border-teal-300 text-teal-700`;
        shapeClass = "rounded-full";
    } else if (meta.isPregnancy) {
        // Above the symptom branch on purpose: people log symptoms most days while
        // pregnant, and losing the span tint on all of them would defeat the point.
        containerClass = `bg-violet-50 text-violet-700 border border-violet-200/60`;
        shapeClass = "rounded-full";
    } else if (hasLog && (hasSymptoms || isSpotting)) {
        containerClass = `bg-transparent ${isPMS ? 'text-blue-600' : 'text-slate-700'} hover:bg-white/70 border border-transparent`;
        shapeClass = "rounded-full";
    } else if (isPMS) {
        containerClass = `bg-transparent text-blue-600 hover:bg-blue-50/70 border border-transparent`;
        shapeClass = "rounded-full";
    } else {
        containerClass = "bg-transparent text-slate-600 hover:bg-white/70 border border-transparent";
    }

    // What a tap toggles in edit mode.
    const isPeriodDay = !!(meta.isPeriod || meta.isPeriodSpan);
    const showCycleDay = !!meta.dayOfCycle && meta.dayOfCycle > 0 && !isEditMode;
    const hasMeds = (log?.meds?.length ?? 0) > 0;
    const ariaLabel = [
        `${fmt.weekday(date)}, ${fmt.dayMonthYear(date)}`,
        showCycleDay && `${t('calendar.cell_cycle_day', 'cycle day')} ${formatNumber(meta.dayOfCycle!)}`,
        sexType && (sexType === 'protected' ? t('calendar.legend.protected_sex', 'Protected sex') : t('calendar.legend.unprotected_sex', 'Unprotected sex')),
        log?.pillTakenAt ? t('trends.pill_taken', 'Pill taken') : hasMeds && t('calendar.cell_meds_logged', 'Medication logged'),
        hasPositiveOvulationTest && t('calendar.legend.ovulation_test_positive', 'Positive ovulation test'),
        hasPositivePregnancyTest && t('calendar.legend.pregnancy_test_positive', 'Positive pregnancy test'),
        isPeriodDay && t('calendar.legend.logged_period', 'Period'),
        meta.isFertile && t('calendar.legend.fertile_window', 'Fertile Window'),
        meta.isOvulation && t('calendar.legend.ovulation_day', 'Ovulation Day'),
        meta.isPMS && t('calendar.legend.pms_phase', 'PMS Phase'),
    ].filter(Boolean).join(', ');

    return (
        <button
            key={dateStr}
            aria-label={ariaLabel}
            aria-current={isToday ? 'date' : undefined}
            aria-pressed={isEditMode ? isPeriodDay : isSelected}
            aria-hidden={!isCurrentMonth || undefined}
            disabled={!isCurrentMonth}
            className={`
        calendar-day-cell aspect-square relative transition-all active:scale-90 flex items-center justify-center
        ${containerClass}
        ${shapeClass}
        ${isSelected ? 'ring-2 ring-[#8b5cf6] ring-offset-2 ring-offset-surface-card shadow-[0_0_14px_rgba(139,92,246,0.3)] z-50' : ''}
        ${!isSelected && isToday ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface-card z-20' : ''}
        ${!isCurrentMonth ? 'opacity-20 grayscale pointer-events-none' : ''}
        ${isEditMode && !isFutureLocked ? 'hover:scale-105 hover:ring-2 hover:ring-cycle-period/50 hover:z-30 cursor-crosshair' : ''}
      `}
            onClick={() => {
                if (meta.isUnavailableFuture) {
                    onDateClick(dateStr);
                    return;
                }
                if (isEditMode && onToggleBleedingDay && !isFutureLocked) {
                    onToggleBleedingDay(dateStr);
                } else {
                    onDateClick(dateStr);
                }
            }}
        >
            <div className="relative w-full h-full flex items-center justify-center">
                {/* Cycle Day Badge - top of the cell */}
                {showCycleDay && (
                    <span className="calendar-cycle-badge absolute top-[3px] left-1/2 -translate-x-1/2 text-[8px] font-extrabold text-slate-600 tracking-tight">
                        {formatNumber(meta.dayOfCycle ?? 0)}
                    </span>
                )}
                {sexType && (
                    <SexMarkerIcon
                        type={sexType}
                        className={`calendar-sex-marker-edge calendar-sex-marker-${sexType} absolute top-1/2 -translate-y-1/2 text-purple-500 z-10 pointer-events-none`}
                    />
                )}
                <span className="calendar-date-row inline-flex items-center justify-center">
                    <span className={`calendar-day-number text-[15px] sm:text-base leading-none tracking-tight ${hasFlow || hasFlowLog || isOvulation || isPredFertile || isPredPeriod || isPMS || isSelected ? 'font-extrabold' : 'font-bold'}`}>
                        {formatNumber(label || date.getDate())}
                    </span>
                </span>

                {/* Indicators at bottom - micro icons - absolutely positioned to not affect number centering */}
                <div className="absolute bottom-[4px] left-0 right-0 flex items-center justify-center gap-[2px] h-[10px]">
                    {/* Flow indicator - droplet icon */}
                    {log?.flow && log.flow !== 'spotting' && (
                        <svg className="w-[9px] h-[9px] text-rose-500" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2C8 8 4 12 4 16a8 8 0 1016 0c0-4-4-8-8-14z" />
                        </svg>
                    )}
                    {/* Spotting - small dot */}
                    {isSpotting && (
                        <div className="w-[4px] h-[4px] rounded-full bg-rose-400" />
                    )}
                    {/* Symptoms - lightning bolt */}
                    {hasSymptoms && (
                        <svg className="w-[9px] h-[9px] text-amber-500" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                        </svg>
                    )}
                    {/* Contraceptive pill taken - cyan capsule; other meds/supplements - violet capsule */}
                    {(log?.pillTakenAt || hasMeds) && (
                        <svg aria-hidden="true" className={`w-[10px] h-[10px] ${log?.pillTakenAt ? 'text-cyan-500' : 'text-violet-400'}`} viewBox="0 0 24 24" fill="currentColor">
                            <path fillRule="evenodd" d="M19.5 6.5a3.5 3.5 0 0 0-7 0v11a3.5 3.5 0 1 0 7 0v-11ZM16 2a5.5 5.5 0 0 0-5.5 5.5v11a5.5 5.5 0 1 0 11 0v-11A5.5 5.5 0 0 0 16 2Zm-3.5 5.5v4.25h7V7.5a3.5 3.5 0 1 0-7 0Z" clipRule="evenodd" />
                        </svg>
                    )}
                    {/* Positive ovulation test - two-line test strip */}
                    {hasPositiveOvulationTest && (
                        <TestStripIcon kind="ovulation" data-testid="ovulation-test-marker" className="w-[10px] h-[10px] text-teal-500" />
                    )}
                    {/* Positive pregnancy test - test strip with a plus */}
                    {hasPositivePregnancyTest && (
                        <TestStripIcon kind="pregnancy" data-testid="pregnancy-test-marker" className="w-[10px] h-[10px] text-violet-500" />
                    )}
                    {/* Notes - paperclip */}
                    {log?.notes && (
                        <svg className="w-[9px] h-[9px] text-slate-500 opacity-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.51a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                        </svg>
                    )}
                </div>
            </div>

            {/* Period Start / Withdrawal Bleed Icon – center on circle border (top-right) */}
            {
                isStart && (
                    <div className="absolute top-[13%] right-[13%] translate-x-1/2 -translate-y-1/2 bg-white rounded-full p-0.5 z-10 shadow-sm border border-rose-100">
                        {meta.isWithdrawalBleed ? (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 text-indigo-400">
                                <path fillRule="evenodd" d="M19.5 6.5a3.5 3.5 0 0 0-7 0v11a3.5 3.5 0 1 0 7 0v-11ZM16 2a5.5 5.5 0 0 0-5.5 5.5v11a5.5 5.5 0 1 0 11 0v-11A5.5 5.5 0 0 0 16 2Zm-3.5 5.5v4.25h7V7.5a3.5 3.5 0 1 0-7 0Z" clipRule="evenodd" />
                            </svg>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-rose-400">
                                <path fillRule="evenodd" d="M10.868 2.884c-.321-.772-1.415-.772-1.736 0l-1.83 4.401-4.753.381c-.833.067-1.171 1.107-.536 1.651l3.62 3.102-1.106 4.637c-.194.813.691 1.456 1.405 1.02L10 15.591l4.069 2.485c.713.436 1.598-.207 1.404-1.02l-1.106-4.637 3.62-3.102c.635-.544.297-1.584-.536-1.65l-4.752-.382-1.831-4.401z" clipRule="evenodd" />
                            </svg>
                        )}
                    </div>
                )
            }

            {/* Pregnancy Start – same top-right slot, only when no period starts here */}
            {
                isPregnancyStart && !isStart && (
                    <div className="absolute top-[13%] right-[13%] translate-x-1/2 -translate-y-1/2 bg-white rounded-full p-0.5 z-10 shadow-sm border border-violet-100">
                        {/* Sprout, not a heart: the heart is the sex marker (SexMarkerIcon).
                            Drawn a size up from the period star, which is a common marker;
                            this one appears once per pregnancy and has to be readable. */}
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-violet-500">
                            <path d="M12 22a1 1 0 0 1-1-1v-7a1 1 0 1 1 2 0v7a1 1 0 0 1-1 1Z" />
                            <path d="M11 14c0-3.314-2.686-6-6-6 0 3.314 2.686 6 6 6Z" />
                            <path d="M13 12.5C13 9.462 15.462 7 18.5 7c0 3.038-2.462 5.5-5.5 5.5Z" />
                        </svg>
                    </div>
                )
            }

            {/* Pregnancy End – same slot, only when neither a period nor the pregnancy starts here */}
            {
                isPregnancyEnd && !isStart && !isPregnancyStart && (
                    <div data-testid="pregnancy-end-marker" className="absolute top-[13%] right-[13%] translate-x-1/2 -translate-y-1/2 bg-white rounded-full p-0.5 z-10 shadow-sm border border-violet-100">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-violet-500">
                            <path d="M6 22a1 1 0 0 1-1-1V3a1 1 0 0 1 2 0v18a1 1 0 0 1-1 1Z" />
                            <path d="M8 4h11l-3 4.5 3 4.5H8V4Z" />
                        </svg>
                    </div>
                )
            }

            {/* Fertility Dot Indicators – center on circle border (top-right) */}
            {
                (isOvulation || isPredFertile) && !isStart && !isPregnancyStart && !isPregnancyEnd && (
                    <div className={`absolute top-[13%] right-[13%] translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center ${isOvulation ? 'bg-white rounded-full p-0.5 shadow-sm border border-[#b0f4eb]' : ''}`}>
                        {isOvulation ? (
                            // Ovulation: Large pulsing dot
                            <div className="w-3 h-3 bg-teal-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(20,184,166,0.6)]" />
                        ) : (
                            // Fertile: Smaller dot
                            <div className="w-2 h-2 bg-teal-500/80 rounded-full border border-white" />
                        )}
                    </div>
                )
            }


        </button >
    );
};
