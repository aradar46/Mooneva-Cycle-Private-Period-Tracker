import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCalendarSystem } from '../hooks/useCalendarSystem';
import { formatNumber, useDisplayFormat } from '../services/displayFormat';
import { getTodayStr, parseLocalDate, toLocalISOString } from '../utils/dateUtils';
import type { FirstDayOfWeek } from '../types';

interface DatePickerProps {
    /** The chosen day (YYYY-MM-DD), or null for none yet. */
    value: string | null;
    onChange: (date: string) => void;
    /** Latest day that can be picked (YYYY-MM-DD). Default: today. */
    max?: string;
    /** Earliest day that can be picked (YYYY-MM-DD). Default: none. */
    min?: string;
    firstDayOfWeek?: FirstDayOfWeek;
    label: string;
}

/**
 * A month grid to pick any past day, with the year in the title. Follows the app's calendar
 * (Jalaali in Persian, Gregorian otherwise) and week start, through useCalendarSystem.
 */
export const DatePicker: React.FC<DatePickerProps> = ({ value, onChange, max, min, firstDayOfWeek, label }) => {
    const { t } = useTranslation();
    const fmt = useDisplayFormat();
    const cal = useCalendarSystem(firstDayOfWeek);
    const maxDate = max ?? getTodayStr();
    const maxParts = cal.toCalendarDate(parseLocalDate(maxDate));
    const [view, setView] = useState(() => cal.toCalendarDate(parseLocalDate(value ?? maxDate)));

    const atMax = view.year === maxParts.year && view.month === maxParts.month;
    const minParts = min ? cal.toCalendarDate(parseLocalDate(min)) : null;
    const atMin = !!minParts && view.year === minParts.year && view.month === minParts.month;
    const move = (amount: number) => setView(v => cal.addMonths({ ...v, day: 1 }, amount));

    return (
        <div
            role="group"
            aria-label={label}
            className="bg-[#F0F2F5] rounded-2xl p-3"
            style={{ boxShadow: 'inset 3px 3px 6px rgba(163, 177, 198, 0.3), inset -3px -3px 6px rgba(255, 255, 255, 0.7)' }}
        >
            <div className="flex items-center justify-between mb-2">
                <button type="button" onClick={() => move(-1)} disabled={atMin} aria-label={t('calendar.prev_month')}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 text-lg ${atMin ? 'opacity-30' : ''}`}>
                    <span className="rtl:rotate-180">‹</span>
                </button>
                <span className="text-sm font-bold text-slate-700">{fmt.monthYear(view.year, view.month)}</span>
                <button type="button" onClick={() => move(1)} disabled={atMax} aria-label={t('calendar.next_month')}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 text-lg ${atMax ? 'opacity-30' : ''}`}>
                    <span className="rtl:rotate-180">›</span>
                </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
                {cal.weekDayKeys.map(d => (
                    <div key={d} className="text-[10px] font-bold text-slate-400 pb-1">{t(`calendar.days.${d}`)}</div>
                ))}
                {cal.getMonthGrid(view.year, view.month).map(cell => {
                    if (!cell.isCurrentMonth) return <div key={toLocalISOString(cell.date)} aria-hidden="true" />;
                    const iso = toLocalISOString(cell.date);
                    const selected = iso === value;
                    const outside = iso > maxDate || (!!min && iso < min);
                    return (
                        <button
                            key={iso}
                            type="button"
                            disabled={outside}
                            aria-pressed={selected}
                            aria-label={fmt.dayMonthYear(cell.date)}
                            onClick={() => onChange(iso)}
                            className={`h-9 rounded-xl text-sm font-bold transition-colors ${selected ? 'bg-[#7598a0] text-white' : outside ? 'text-slate-300' : 'text-slate-600 hover:bg-white/50'}`}
                        >
                            {formatNumber(cell.label)}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};
