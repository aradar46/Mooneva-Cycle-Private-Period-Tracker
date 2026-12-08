import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { DailyLog, AppSettings, DayMeta } from '../types';
import { toLocalISOString, parseLocalDate } from '../utils/dateUtils';
import { formatNumber, useDisplayFormat } from '../services/displayFormat';
import { CycleStatusData } from '../services/logic/status';
import { getCycleVisibility } from '../services/logic/settingsInterlocks';
import { DayCell } from './calendar/DayCell';
import { SexMarkerIcon } from './calendar/SexMarkerIcon';
import { TestStripIcon } from './calendar/TestStripIcon';
import { CycleInsightModal } from './calendar/CycleInsightModal';
import { CycleInsightMoon } from './calendar/CycleInsightMoon';
import { useSwipe } from '../hooks/useSwipe';
import { useCalendarSystem } from '../hooks/useCalendarSystem';
import { pushBackInterceptor } from '../hooks/useAppNavigation';

const INSTALL_DATE_KEY = 'mooneva_install_date';
const HINT_DISMISSED_KEY = 'mooneva_hint_dismissed';
const HINT_DAYS = 40;

function getOrSetInstallDate(): string {
  let d = localStorage.getItem(INSTALL_DATE_KEY);
  if (!d) {
    d = toLocalISOString(new Date());
    localStorage.setItem(INSTALL_DATE_KEY, d);
  }
  return d;
}

function isWithinHintPeriod(): boolean {
  const installDate = getOrSetInstallDate();
  const install = new Date(installDate);
  const now = new Date();
  const diffDays = (now.getTime() - install.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays <= HINT_DAYS;
}

function isHintDismissed(): boolean {
  return localStorage.getItem(HINT_DISMISSED_KEY) === '1';
}

function dismissHint(): void {
  localStorage.setItem(HINT_DISMISSED_KEY, '1');
}

interface CalendarProps {
  currentDate: Date;
  onDateClick: (dateStr: string) => void;
  selectedDate: string | null;
  cycleStatus: CycleStatusData;
  /** Date the status card shows when it is not today. Null means today. */
  statusDate?: string | null;
  /** Clears the selection so the card goes back to today. */
  onShowToday?: () => void;
  logs: Record<string, DailyLog>;
  getDayMeta: (dateStr: string) => DayMeta;
  settings: AppSettings;
  isCloaked: boolean;
  onMonthChange: (newDate: Date) => void;
  onToggleBleedingDay?: (date: string) => void;
  onNextMonth?: () => void;
  onPrevMonth?: () => void;
  isEditMode?: boolean;
  onEditModeChange?: (isEdit: boolean) => void;
  onEditDone?: () => void;
  onEditCancel?: () => void;
  todayIsPeriod?: boolean;
}

const Calendar: React.FC<CalendarProps> = ({
  currentDate,
  onDateClick,
  selectedDate,
  cycleStatus,
  statusDate,
  onShowToday,
  logs,
  getDayMeta,
  settings,
  isCloaked,
  onMonthChange,
  onToggleBleedingDay,
  isEditMode: controlledEditMode,
  onEditModeChange,
  onEditDone,
  onEditCancel,
  todayIsPeriod
}) => {
  const { t, i18n } = useTranslation();
  const cycleVis = getCycleVisibility(settings);
  const [showLegend, setShowLegend] = useState(false);
  const [showInsight, setShowInsight] = useState(false);
  const [localEditMode, setLocalEditMode] = useState(false);
  const [showSavedToast, setShowSavedToast] = useState(false);
  const calendarSystem = useCalendarSystem(settings.firstDayOfWeek);
  const fmt = useDisplayFormat();

  const [showHint, setShowHint] = useState<boolean>(() => !isHintDismissed() && isWithinHintPeriod());

  const handleDismissHint = () => {
    dismissHint();
    setShowHint(false);
  };

  // Re-evaluate when the component mounts (e.g. after a hot reload or app resume)
  useEffect(() => {
    if (!isHintDismissed() && isWithinHintPeriod()) {
      setShowHint(true);
    } else {
      setShowHint(false);
    }
  }, []);

  const isEditMode = controlledEditMode !== undefined ? controlledEditMode : localEditMode;
  const setIsEditMode = (val: boolean) => {
    if (onEditModeChange) onEditModeChange(val);
    else setLocalEditMode(val);
  };

  const handleDone = () => {
    if (onEditDone) onEditDone();
    else setIsEditMode(false);
    setShowSavedToast(true);
    setTimeout(() => setShowSavedToast(false), 2000);
  };

  // Convert "View Date" (Gregorian) to target system (e.g. 1403/11/01)
  const { year, month, isTodayMonth } = useMemo(() => {
    const displayDate = calendarSystem.toCalendarDate(currentDate);
    const { year, month } = displayDate;

    const todayParts = calendarSystem.today();
    const isTodayMonth = month === todayParts.month && year === todayParts.year;

    return { year, month, isTodayMonth };
  }, [currentDate, calendarSystem]);

  const days = useMemo(() => calendarSystem.getMonthGrid(year, month), [calendarSystem, month, year]);

  // --- Month / year jump ---
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);

  // Reopen on the month actually being viewed, not wherever the user browsed to last time.
  useEffect(() => {
    if (showMonthPicker) setPickerYear(year);
  }, [showMonthPicker, year]);

  useEffect(() => {
    if (!showLegend) return;
    return pushBackInterceptor(() => setShowLegend(false));
  }, [showLegend]);

  useEffect(() => {
    if (!showMonthPicker) return;
    const release = pushBackInterceptor(() => setShowMonthPicker(false));
    return release;
  }, [showMonthPicker]);

  /**
   * Years offered, in the active calendar system. Bounded by the oldest thing the user
   * has actually logged so someone with three years of history is not scrolling past
   * twenty empty ones, with a floor of five years back so a fresh install can still
   * reach a past pregnancy.
   */
  const pickerYears = useMemo(() => {
    const todayYear = calendarSystem.today().year;
    const keys = Object.keys(logs);
    // ISO date keys sort lexicographically, so the minimum string is the earliest day.
    const earliestIso = keys.length ? keys.reduce((a, b) => (a < b ? a : b)) : null;
    const earliestYear = earliestIso
      ? calendarSystem.toCalendarDate(parseLocalDate(earliestIso)).year
      : todayYear;

    const from = Math.min(earliestYear, todayYear - 5);
    const years: number[] = [];
    for (let y = from; y <= todayYear + 1; y++) years.push(y);
    return years;
  }, [logs, calendarSystem]);

  const jumpToMonth = (targetMonth: number) => {
    onMonthChange(calendarSystem.fromCalendarDate(pickerYear, targetMonth, 1));
    setShowMonthPicker(false);
  };

  const changeMonth = useCallback((amount: number) => {
    const newParts = calendarSystem.addMonths({ year, month, day: 1 }, amount);
    onMonthChange(calendarSystem.fromCalendarDate(newParts.year, newParts.month, 1));
  }, [calendarSystem, month, onMonthChange, year]);

  // Right-to-left mirrors the month order, as the arrows already do: there the next month
  // lies to the left, so a swipe to the right (pulling it in) shows the next month.
  const isRtl = i18n.dir?.() === 'rtl';
  const nextDir: 'left' | 'right' = isRtl ? 'right' : 'left';
  const prevDir: 'left' | 'right' = isRtl ? 'left' : 'right';
  const swipeOptions = useMemo(() => ({
    onSwipeLeft: () => changeMonth(isRtl ? -1 : 1),
    onSwipeRight: () => changeMonth(isRtl ? 1 : -1),
  }), [changeMonth, isRtl]);

  const { slideStyle, triggerSwipe, ...swipeHandlers } = useSwipe(swipeOptions);
  const goToPrevMonth = useCallback(() => triggerSwipe(prevDir), [triggerSwipe, prevDir]);
  const goToNextMonth = useCallback(() => triggerSwipe(nextDir), [triggerSwipe, nextDir]);

  return (
    <div className="space-y-4">
      {!isCloaked && (
        <header className="w-full px-0">
          <div
            onClick={() => setShowInsight(true)}
            className="relative z-10 cursor-pointer bg-[#F0F2F5] rounded-[32px] py-5 px-4 sm:py-8 sm:px-4 flex flex-col items-center text-center overflow-hidden transition-transform active:scale-[0.98]"
            style={{ boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.4), -8px -8px 16px rgba(255, 255, 255, 0.8)' }}
          >
            <div className="flex flex-col items-center z-10 w-full px-2">
              {statusDate && (() => {
                return (
                  <div className="flex items-center justify-center gap-2 mb-2">
                    <span data-testid="status-date" className="text-[11px] font-bold text-slate-500">
                      {fmt.dayMonthYear(parseLocalDate(statusDate))}
                    </span>
                    <button
                      type="button"
                      data-testid="status-today-chip"
                      onClick={(event) => {
                        event.stopPropagation();
                        onShowToday?.();
                      }}
                      className="relative px-2 py-0.5 rounded-full bg-[#7598a0]/15 text-[#5a7d87] text-[10px] font-bold uppercase tracking-wider after:content-[''] after:absolute after:-inset-x-2 after:-inset-y-2"
                    >
                      {t('calendar.back_to_today')}
                    </button>
                  </div>
                );
              })()}
              <h1 className={`text-[clamp(18px,6vw,42px)] ${i18n.dir?.() === 'rtl' ? 'font-bold' : 'font-extrabold'} text-slate-800 leading-none tracking-tight text-center px-1 whitespace-nowrap w-full overflow-visible`}>
                {/* The day/total pair is composed inside the translation so each language
                    can place it: number-first languages (tr, hu) keep "8/28" glued together
                    instead of stranding "/28" after the noun. Every locale writes day first:
                    a digits-and-slash run always displays left to right, also in RTL. */}
                {cycleStatus.titleIsCycleDay && cycleStatus.dayOfCycle != null && cycleStatus.cycleLength != null ? (
                  <Trans
                    i18nKey="dashboard.cycle_day_progress"
                    values={{ day: cycleStatus.dayOfCycle, total: cycleStatus.cycleLength }}
                    components={{ hl: <span className="text-[#7598a0] font-normal" /> }}
                  />
                ) : cycleStatus.title}
              </h1>
              <div className="flex flex-col items-center mt-3 sm:mt-4 space-y-1.5 sm:space-y-2">
                {((cycleStatus.dayOfPeriod != null && cycleStatus.periodLength != null) || cycleStatus.subtitle) && (
                  <div className="flex w-full min-w-0 items-center justify-center gap-2">
                    {cycleStatus.dayOfPeriod != null && cycleStatus.periodLength != null ? (
                      <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]" />
                        <p className="text-rose-500 font-bold text-[clamp(11px,3.2vw,15px)] tracking-wide">
                          {`${t('calendar.period_progress')} ${formatNumber(cycleStatus.dayOfPeriod)}${i18n.dir?.() === 'rtl' ? '\u200f/\u200f' : '/'}${formatNumber(cycleStatus.periodLength)}`}
                        </p>
                      </div>
                    ) : (
                      <p className={`min-w-0 max-w-full font-bold text-[clamp(11px,3.2vw,15px)] tracking-wide leading-snug ${cycleStatus.statusVariant === 'primary' ? 'text-cycle-period' :
                        cycleStatus.statusVariant === 'warning' ? 'text-warning' :
                          cycleStatus.statusVariant === 'success' ? 'text-success' :
                            cycleStatus.statusVariant === 'info' ? 'text-slate-600' :
                              cycleStatus.statusVariant === 'secondary' ? 'text-slate-600' :
                                'text-slate-500'
                        }`}>
                        {cycleStatus.subtitle}
                      </p>
                    )}
                    <span className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                      <button
                        type="button"
                        className="cycle-insight-bulb period-action-icon animate-period-button relative h-5 w-5 p-0 after:content-[''] after:absolute after:-inset-2 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-110 active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7598a0] focus-visible:ring-offset-2"
                        onClick={(event) => {
                          event.stopPropagation();
                          setShowInsight(true);
                        }}
                        aria-label={t('cycle_insight.title')}
                        title={t('cycle_insight.title')}
                      >
                        <CycleInsightMoon className="cycle-insight-moon-spin h-4 w-4" />
                      </button>
                    </span>
                  </div>
                )}
                {cycleStatus.chance && !settings.hideFertilityLevel && (
                  <p className={`text-[clamp(10px,2.7vw,12px)] font-bold tracking-[0.04em] whitespace-nowrap ${cycleStatus.chanceVariant === 'peak' ? 'text-success animate-pulse' :
                    cycleStatus.chanceVariant === 'high' ? 'text-success' :
                      'text-slate-500'
                    }`}>
                    {cycleStatus.chanceVariant === 'birth_control'
                      ? cycleStatus.chance
                      : `${t('calendar.fertility_label')}: ${cycleStatus.chance}`}
                  </p>
                )}
              </div>
            </div>
            {/* Cue that the whole card opens Cycle Insight. Keyboard and screen reader users
                reach the same modal through the moon button above, so this stays decorative. */}
            <svg
              data-testid="insight-chevron"
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="absolute bottom-3 end-4 h-4 w-4 text-slate-400"
              style={i18n.dir?.() === 'rtl' ? { transform: 'scaleX(-1)' } : undefined}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </div>
        </header>
      )}

      {showInsight && (
        <CycleInsightModal phaseKey={cycleStatus.phaseKey} onClose={() => setShowInsight(false)} />
      )}

      {!isCloaked && cycleStatus.statusVariant === 'neutral' && showHint && (
        <div className="flex items-center justify-center gap-1.5 px-4 -mt-1 mb-1">
          <svg className="w-3 h-3 text-black flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
          <p className="text-[10px] text-black font-medium text-center">
            {t('calendar.empty_state_hint', "Tap 'Period?' below to mark your periods")}
          </p>
          <svg className="w-3 h-3 text-black flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
          <button
            onClick={handleDismissHint}
            className="ml-1 flex-shrink-0 w-4 h-4 flex items-center justify-center rounded-full text-black/50 hover:text-black transition-colors"
            aria-label="Dismiss hint"
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div
        className="calendar-swipe-surface relative z-10 bg-[#F0F2F5] rounded-[32px] px-4 pt-4 pb-2 sm:pt-6 sm:pb-3 sm:px-4 transition-all overflow-hidden mt-3"
        style={{ boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.4), -8px -8px 16px rgba(255, 255, 255, 0.8)' }}
        {...swipeHandlers}
      >

        {/* Top row: Show Guide (left), month (center), Today (right) */}
        <div className="grid grid-cols-3 items-center mb-2 gap-2">
          <div className="flex gap-4 justify-self-start items-center">
            <button
              onClick={() => setShowLegend(!showLegend)}
              aria-label={showLegend ? t('calendar.guide.hide') : t('calendar.guide.show')}
              style={{ boxShadow: showLegend ? 'var(--shadow-inset-xs)' : 'var(--shadow-raised-xs)' }}
              className="calendar-guide-trigger animate-guide-button relative rounded-full bg-[#F0F2F5] px-2 py-1 text-[9px] after:content-[''] after:absolute after:-inset-x-1 after:-inset-y-2 font-bold uppercase tracking-[0.1em] transition-shadow"
            >
              {t('calendar.guide.label')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowMonthPicker(open => !open)}
            aria-expanded={showMonthPicker}
            aria-label={t('calendar.jump_to_month', 'Jump to month')}
            data-testid="calendar-month-title"
            className="calendar-month-title after:content-['▾'] after:ms-1 after:text-[10px] text-xs font-black uppercase tracking-[0.18em] text-slate-800 text-center transition-opacity active:opacity-60"
          >
            {/* Use the hook to format month/year */}
            {fmt.monthYear(year, month)}
          </button>
          {/* Back to today: this month and no picked day. Shown (highlighted) only when away from
              today, on another month or with another day picked; hidden but keeping its place otherwise. */}
          <button
            type="button"
            data-testid="calendar-today-button"
            onClick={() => { onMonthChange(new Date()); onShowToday?.(); }}
            className={`relative text-[10px] uppercase tracking-[0.12em] transition-all justify-self-end font-bold mr-1 after:content-[''] after:absolute after:-inset-x-2 after:-inset-y-2.5 bg-[#e11d48] text-white px-1.5 py-[2px] rounded-[4px] shadow-sm active:scale-95 ${isTodayMonth && !statusDate ? 'invisible' : ''}`}
          >
            {t('common.today') || 'Today'}
          </button>
        </div>

        {showMonthPicker && (
          <>
            {/* Catches the tap that dismisses, and keeps it off the day grid underneath. */}
            <button
              type="button"
              aria-label={t('calendar.jump_close', 'Close')}
              onClick={() => setShowMonthPicker(false)}
              className="absolute inset-0 z-30 cursor-default"
            />
            <div
              data-testid="calendar-month-picker"
              className="absolute inset-x-3 top-12 z-40 rounded-3xl bg-[#F0F2F5] p-3 animate-fade-in"
              style={{ boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.45), -8px -8px 16px rgba(255, 255, 255, 0.9)' }}
              // The card owns the month-swipe gesture; without this, dragging across the
              // picker flips the month behind it.
              onTouchStart={e => e.stopPropagation()}
              onTouchMove={e => e.stopPropagation()}
              onTouchEnd={e => e.stopPropagation()}
            >
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2">
                {pickerYears.map(y => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setPickerYear(y)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold tabular-nums transition-all ${
                      y === pickerYear
                        ? 'bg-[#7598a0] text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {formatNumber(y)}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {Array.from({ length: 12 }, (_, m) => {
                  const isCurrent = m === month && pickerYear === year;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => jumpToMonth(m)}
                      className={`rounded-xl py-2 text-[10px] font-bold uppercase tracking-wide transition-all active:scale-95 ${
                        isCurrent
                          ? 'bg-[#7598a0] text-white shadow-sm'
                          : 'bg-[#F0F2F5] text-slate-600'
                      }`}
                      style={isCurrent ? undefined : { boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.35), -2px -2px 4px rgba(255, 255, 255, 0.85)' }}
                    >
                      {fmt.monthName(pickerYear, m)}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {calendarSystem.weekDayKeys.map((d) => (
            <div key={d} className="calendar-weekday text-center text-[10px] sm:text-xs text-slate-600 font-black uppercase tracking-[0.18em] pt-2 pb-2">
              {t(`calendar.days.${d}`)}
            </div>
          ))}
        </div>

        <div className="calendar-month-viewport">
          <div
            key={`${year}-${month}`}
            className="calendar-month-grid grid grid-cols-7 gap-1 sm:gap-2"
            style={slideStyle}
          >
            {days.map((cell, idx) => {
              const dateStr = toLocalISOString(cell.date);
              const meta = getDayMeta(dateStr);
              const log = logs[dateStr];
              const hasLog = !!log;
              const isSelected = dateStr === selectedDate;

              return (
                <DayCell
                  key={`${dateStr}-${cell.isCurrentMonth}-${idx}`}
                  date={cell.date}
                  dateStr={dateStr}
                  isCurrentMonth={cell.isCurrentMonth}
                  meta={meta}
                  log={log}
                  hasLog={hasLog}
                  isSelected={isSelected}
                  settings={settings}
                  isEditMode={isEditMode}
                  onDateClick={onDateClick}
                  onToggleBleedingDay={onToggleBleedingDay}
                  idx={idx}
                  label={cell.label}
                />
              );
            })}
          </div>
        </div>

        {isEditMode && (
          <p className="text-center text-[13px] text-blue-800 font-semibold tracking-wide mt-1 mb-0.5 animate-pulse-slow whitespace-normal px-4 leading-snug">
            {t('calendar.edit_mode_hint', 'Tap days to add, remove or adjust your period days')}
          </p>
        )}

        {showSavedToast && (
          <div className="flex justify-center mt-1 mb-0.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#8aacac]/20 text-[#5a7d87] text-[9px] font-bold uppercase tracking-wider">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              {t('calendar.period_saved', 'Period saved')}
            </span>
          </div>
        )}

        <div className="grid grid-cols-[2rem_minmax(0,1fr)_2rem] items-center mt-2 pb-0">
          <button
            type="button"
            onClick={goToPrevMonth}
            className="flex items-center justify-center w-8 h-8 text-slate-600 transition-all hover:text-slate-800 active:scale-90 justify-self-start"
            aria-label={t('calendar.prev_month', 'Previous month')}
          >
            <svg className="w-5 h-5 rtl:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          {isEditMode ? (
            <div className="flex items-center gap-2 justify-self-center max-w-full">
              <button
                onClick={onEditCancel || (() => setIsEditMode(false))}
                className="px-4 py-1.5 rounded-full font-extrabold text-[10px] uppercase tracking-[0.12em] whitespace-nowrap transition-all duration-300 active:scale-[0.98] text-slate-600"
                style={{
                  backgroundColor: '#F0F2F5',
                  boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.4), -4px -4px 8px rgba(255, 255, 255, 0.8)'
                }}
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                onClick={handleDone}
                className="px-5 py-1.5 rounded-full font-extrabold text-[10px] uppercase tracking-[0.12em] whitespace-nowrap transition-all duration-300 active:scale-[0.98] bg-[#8aacac] text-white shadow-[4px_4px_10px_rgba(138,172,172,0.4)]"
              >
                {t('calendar.done', 'Done')}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setIsEditMode(true)}
              className={`period-action-button min-w-[140px] max-w-full px-[15px] py-1.5 rounded-full font-extrabold text-[10px] uppercase tracking-[0.12em] max-[340px]:tracking-[0.04em] whitespace-nowrap active:scale-[0.98] justify-self-center flex items-center justify-center gap-2 animate-period-button text-[#5b7a82]`}
              style={{
                backgroundColor: '#F0F2F5',
                boxShadow: '6px 6px 12px rgba(163, 177, 198, 0.4), -6px -6px 12px rgba(255, 255, 255, 0.8)'
              }}
            >
              {todayIsPeriod ? (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  className="period-action-icon w-3.5 h-3.5"
                  fill="currentColor"
                  style={{ filter: 'drop-shadow(0px 1px 1px rgba(138, 172, 172, 0.3))' }}
                >
                  <path d="M12 21.5c-3.59 0-6.5-2.91-6.5-6.5 0-3.59 4-9.5 6.5-12.5 2.5 3 6.5 8.91 6.5 12.5 0 3.59-2.91 6.5-6.5 6.5z" />
                </svg>
              )}
              <span className="min-w-0 truncate">{todayIsPeriod ? t('calendar.edit_period', 'Edit Period') : t('calendar.period_question', 'Period?')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={goToNextMonth}
            className="flex items-center justify-center w-8 h-8 text-slate-600 transition-all hover:text-slate-800 active:scale-90 justify-self-end"
            aria-label={t('calendar.next_month', 'Next month')}
          >
            <svg className="w-5 h-5 rtl:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>

      {/* Guide popup (legend content in modal) */}
      {showLegend && (
        <>
          <div
            className="calendar-guide-backdrop fixed inset-0 z-[60] bg-slate-200/20 backdrop-blur-sm transition-all duration-300"
            onClick={() => setShowLegend(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 pointer-events-none">
            <div
              className="calendar-guide-modal bg-white rounded-[32px] p-6 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.1)] border border-slate-100 relative overflow-hidden w-full max-w-[400px] max-h-[68vh] flex flex-col pointer-events-auto animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowLegend(false)}
                className="calendar-guide-close absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-slate-50 text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors z-20"
                aria-label={t('calendar.guide.hide')}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>

              <div className="calendar-guide-glow absolute top-0 left-0 w-full h-16 bg-gradient-to-b from-[#FFF0F3] to-transparent opacity-40 z-0 pointer-events-none" />

              <div className="relative z-10 mb-4 pr-10">
                <h3 className="text-lg font-black text-slate-800 tracking-tight">{t('calendar.legend_title')}</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">{t('calendar.guide_subtitle')}</p>
              </div>

              <div className="calendar-guide-scroll relative z-10 flex-1 overflow-y-auto px-5 custom-scrollbar space-y-4 pb-2">

                {/* HOW TO USE */}
                <div className="space-y-3 pb-3 border-b border-slate-100">
                  <div className="space-y-2">
                    <p className="text-[11px] font-black text-slate-700">
                      {t('calendar.how_to_log_period_title')}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {t('calendar.how_to_log_period_body')}
                    </p>
                    <p className="text-[10px] text-slate-400 italic leading-snug">
                      <Trans i18nKey="calendar.how_to_log_period_tip" />
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-black text-slate-700">
                      {t('calendar.how_to_log_daily_title')}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      <Trans i18nKey="calendar.how_to_log_daily_body" />
                    </p>
                  </div>
                </div>

                <div className="calendar-guide-list grid grid-cols-1 gap-y-3">
                  {/* CATEGORY 1: FLOW */}
                  <div className="calendar-guide-section-flow text-[9px] font-black uppercase tracking-[0.2em] text-rose-400/90 border-b border-rose-100 pb-1.5 mb-1">{t('calendar.category_flow')}</div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-period-marker relative w-9 h-9 shrink-0 rounded-full bg-rose-100 flex items-center justify-center">
                      <span className="text-xs font-bold text-rose-500">1</span>
                      <div className="absolute top-0 right-0 translate-x-[10%] -translate-y-[10%] bg-white rounded-full p-0.5 shadow-sm border border-rose-100">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 text-rose-400">
                          <path fillRule="evenodd" d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z" clipRule="evenodd" />
                        </svg>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.cycle_start')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-period-marker w-9 h-9 shrink-0 rounded-full bg-rose-100 ring-1 ring-rose-200 shadow-sm flex items-center justify-center">
                      <span className="text-xs font-bold text-rose-500">24</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.logged_period', 'Period')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-expected-marker w-9 h-9 shrink-0 rounded-full border-2 border-dashed border-rose-300 bg-transparent flex items-center justify-center">
                      <span className="text-[10px] font-semibold text-rose-400/80">28</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.predicted_period', 'Expected Period')}</span>
                  </div>

                  {cycleVis.fertile && (
                    <div className="flex items-center gap-3">
                      <div className="calendar-guide-fertile-marker relative w-9 h-9 shrink-0 rounded-full border-2 border-[#b0f4eb] bg-transparent flex items-center justify-center">
                        <span className="text-[10px] font-semibold text-teal-500">12</span>
                        <div className="absolute top-0 right-0 translate-x-[15%] -translate-y-[15%] flex items-center justify-center">
                          <div className="w-2 h-2 bg-teal-500 rounded-full border border-white shadow-sm" />
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.fertile_window')}</span>
                    </div>
                  )}

                  {cycleVis.ovulation && (
                    <div className="flex items-center gap-3">
                      <div className="calendar-guide-ovulation-marker relative w-9 h-9 shrink-0 rounded-full border-2 border-teal-300 bg-transparent flex items-center justify-center">
                        <span className="text-[10px] font-semibold text-teal-700">14</span>
                        <div className="absolute top-0 right-0 translate-x-[15%] -translate-y-[15%] bg-white rounded-full p-0.5 shadow-sm border border-[#b0f4eb]">
                          <div className="w-3 h-3 bg-teal-500 rounded-full" />
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.ovulation_day')}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-transparent border border-slate-200 shadow-sm flex items-center justify-center">
                      <span className="text-[10px] font-bold text-blue-400">26</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.pms')}</span>
                  </div>

                  {/* CATEGORY 2: LOGS */}
                  <div className="calendar-guide-section-logs text-[9px] font-black uppercase tracking-[0.2em] text-indigo-400/80 border-b border-indigo-100 pb-1.5 mt-2 mb-1">{t('calendar.category_logs')}</div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                      <svg className="w-[14px] h-[14px] text-amber-500" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                      </svg>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.symptoms')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                        <svg className="w-[16px] h-[16px] text-cyan-500" viewBox="0 0 24 24" fill="currentColor">
                          <path fillRule="evenodd" d="M19.5 6.5a3.5 3.5 0 0 0-7 0v11a3.5 3.5 0 1 0 7 0v-11ZM16 2a5.5 5.5 0 0 0-5.5 5.5v11a5.5 5.5 0 1 0 11 0v-11A5.5 5.5 0 0 0 16 2Zm-3.5 5.5v4.25h7V7.5a3.5 3.5 0 1 0-7 0Z" clipRule="evenodd" />
                        </svg>
                      </div>
                      <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                        <svg className="w-[16px] h-[16px] text-violet-400" viewBox="0 0 24 24" fill="currentColor">
                          <path fillRule="evenodd" d="M19.5 6.5a3.5 3.5 0 0 0-7 0v11a3.5 3.5 0 1 0 7 0v-11ZM16 2a5.5 5.5 0 0 0-5.5 5.5v11a5.5 5.5 0 1 0 11 0v-11A5.5 5.5 0 0 0 16 2Zm-3.5 5.5v4.25h7V7.5a3.5 3.5 0 1 0-7 0Z" clipRule="evenodd" />
                        </svg>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold leading-tight">{t('calendar.legend.pill_logged')}</span>
                  </div>

                  {!settings.kidMode && (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="calendar-guide-neutral-marker calendar-guide-sex-protected-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                          <SexMarkerIcon type="protected" className="w-[16px] h-[16px] text-purple-500" />
                        </div>
                        <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.protected_sex')}</span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="calendar-guide-neutral-marker calendar-guide-sex-unprotected-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                          <SexMarkerIcon type="unprotected" className="w-[16px] h-[16px] text-purple-500" />
                        </div>
                        <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.unprotected_sex')}</span>
                      </div>
                    </>
                  )}

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                      <svg className="w-[15px] h-[15px] text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.51a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                      </svg>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.notes')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                      <svg className="w-[14px] h-[14px] text-rose-500" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 2C8 8 4 12 4 16a8 8 0 1016 0c0-4-4-8-8-14z" />
                      </svg>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.flow_logged', 'Flow Logged')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                      <div className="w-[6px] h-[6px] rounded-full bg-rose-400" />
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.spotting')}</span>
                  </div>

                  {(cycleVis.fertile || cycleVis.ovulation) && (
                    <div className="flex items-center gap-3">
                      <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                        <TestStripIcon kind="ovulation" className="w-[16px] h-[16px] text-teal-500" />
                      </div>
                      <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.ovulation_test_positive')}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-neutral-marker w-9 h-9 shrink-0 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center overflow-hidden">
                      <TestStripIcon kind="pregnancy" className="w-[16px] h-[16px] text-violet-500" />
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.pregnancy_test_positive')}</span>
                  </div>

                  {/* CATEGORY 3: OTHER */}
                  <div className="calendar-guide-section-other text-[9px] font-black uppercase tracking-[0.2em] text-slate-400 border-b border-slate-200 pb-1.5 mt-2 mb-1">{t('calendar.category_other')}</div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-pregnancy-marker relative w-9 h-9 shrink-0 rounded-full bg-violet-50 border border-violet-200/60 flex items-center justify-center">
                      <span className="text-[10px] font-bold text-violet-700">14</span>
                      <div className="absolute top-0 right-0 translate-x-[15%] -translate-y-[15%] bg-white rounded-full p-0.5 shadow-sm border border-violet-100">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-violet-500">
                          <path d="M12 22a1 1 0 0 1-1-1v-7a1 1 0 1 1 2 0v7a1 1 0 0 1-1 1Z" />
                          <path d="M11 14c0-3.314-2.686-6-6-6 0 3.314 2.686 6 6 6Z" />
                          <path d="M13 12.5C13 9.462 15.462 7 18.5 7c0 3.038-2.462 5.5-5.5 5.5Z" />
                        </svg>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('dashboard.pregnancy')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-pregnancy-end-marker relative w-9 h-9 shrink-0 rounded-full bg-violet-50 border border-violet-200/60 flex items-center justify-center">
                      <span className="text-[10px] font-bold text-violet-700">14</span>
                      <div className="absolute top-0 right-0 translate-x-[15%] -translate-y-[15%] bg-white rounded-full p-0.5 shadow-sm border border-violet-100">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-violet-500">
                          <path d="M6 22a1 1 0 0 1-1-1V3a1 1 0 0 1 2 0v18a1 1 0 0 1-1 1Z" />
                          <path d="M8 4h11l-3 4.5 3 4.5H8V4Z" />
                        </svg>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.pregnancy_end')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-period-soft-marker w-9 h-9 shrink-0 rounded-full bg-rose-50/50 border border-rose-100/30 flex items-center justify-center">
                      <span className="text-[10px] font-semibold text-rose-400/80">25</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold leading-tight">{t('calendar.legend.mid_flow_pause')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-period-marker relative w-9 h-9 shrink-0 rounded-full bg-rose-100 flex items-center justify-center">
                      <span className="text-xs font-bold text-rose-500">1</span>
                      <div className="absolute top-0 right-0 translate-x-[10%] -translate-y-[10%] bg-white rounded-full p-0.5 shadow-sm border border-rose-100">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 text-indigo-400">
                          <path fillRule="evenodd" d="M19.5 6.5a3.5 3.5 0 0 0-7 0v11a3.5 3.5 0 1 0 7 0v-11ZM16 2a5.5 5.5 0 0 0-5.5 5.5v11a5.5 5.5 0 1 0 11 0v-11A5.5 5.5 0 0 0 16 2Zm-3.5 5.5v4.25h7V7.5a3.5 3.5 0 1 0-7 0Z" clipRule="evenodd" />
                        </svg>
                      </div>
                    </div>
                    <div className="leading-tight">
                      <span className="text-[11px] text-slate-600 font-bold block">{t('calendar.legend.withdrawal_bleed')}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-today-marker w-9 h-9 shrink-0 rounded-full bg-white ring-2 ring-accent ring-offset-2 flex items-center justify-center">
                      <span className="text-[10px] font-bold text-slate-400">30</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.today')}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="calendar-guide-selected-marker w-9 h-9 shrink-0 rounded-full bg-white ring-2 ring-[#8b5cf6] ring-offset-2 flex items-center justify-center">
                      <span className="text-[10px] font-bold text-slate-400">4</span>
                    </div>
                    <span className="text-[11px] text-slate-600 font-bold">{t('calendar.legend.selected')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Calendar;
