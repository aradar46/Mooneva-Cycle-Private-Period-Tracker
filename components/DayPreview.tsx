import React from 'react';
import { useTranslation } from 'react-i18next';
import { useMooneva } from '../contexts/MoonevaContext';
import { MOOD_OPTIONS } from '../types';
import { diffInDays } from '../utils/dateUtils';
import { hasDailyLogContent } from '../utils/dailyLogContent';
import { findActivePeriod, timeSinceLastPeriod } from '../services/logic/cycle';
import { CUSTOM_MOOD_COLORS, isCustomMood, moodLabel, symptomLabel } from '../services/logic/logNames';

interface DayPreviewProps {
    date: string;
    onClose: () => void;
    onEdit: (date: string) => void;
}

export const DayPreview: React.FC<DayPreviewProps> = ({ date, onClose, onEdit }) => {
    const { t, i18n } = useTranslation();
    const isRtl = i18n.dir?.() === 'rtl';
    const { logs, periods, model, settings } = useMooneva();
    const { getDayMeta } = model;

    const log = logs[date];
    const meta = getDayMeta(date);
    const activePeriod = findActivePeriod(periods, date);
    // On a positive pregnancy test: weeks and days since the last period started.
    const sinceLastPeriod = log?.pregnancyTest === 'positive' ? timeSinceLastPeriod(periods, date) : undefined;

    const hasContent = hasDailyLogContent(log);

    // A day inside a pregnancy usually has no log and no period, so without this the
    // preview stayed blank for the whole span and the tinted cells explained nothing.
    if (!hasContent && !activePeriod && !meta.isPregnancy) {
        return null;
    }

    return (
        <div
            className="day-preview-panel relative z-0 w-[95%] max-w-[95%] mx-auto bg-[#F0F2F5] rounded-b-[24px] px-3 py-3 animate-fade-in"
            style={{ boxShadow: '6px 6px 12px rgba(163, 177, 198, 0.3), -6px -6px 12px rgba(255, 255, 255, 0.7)' }}
        >
            {/* Line 1: Flow, Mood and Close Button */}
            <div className="flex items-start justify-between mt-6 mb-2 px-0.5">
                <div className="flex flex-col gap-2 flex-1 min-w-0 mr-2">
                    <div className="flex items-center gap-2">
                        {activePeriod && (
                            <span
                                className="day-preview-chip day-preview-cycle-chip text-[10px] font-bold text-indigo-400 uppercase tracking-wider px-2 h-[20px] rounded-lg flex items-center flex-shrink-0"
                                style={{
                                    backgroundColor: '#F0F2F5',
                                    boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)'
                                }}
                            >
                                {t('log.day_x_of_y', { day: diffInDays(date, activePeriod.startDate) + 1, total: activePeriod.days })}
                            </span>
                        )}
                        {meta.isPregnancy && (
                            <span
                                className="day-preview-chip day-preview-pregnancy-chip text-[10px] font-bold text-violet-500 uppercase tracking-wider px-2 h-[20px] rounded-lg flex items-center flex-shrink-0"
                                style={{
                                    backgroundColor: '#F0F2F5',
                                    boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)'
                                }}
                            >
                                {t('dashboard.pregnancy')} · {t('dashboard.pregnancy_week', { week: meta.pregnancyWeek ?? 1 })}
                            </span>
                        )}
                        {log?.pregnancyEnd === true && meta.isPregnancy && (
                            <span
                                className="day-preview-chip day-preview-pregnancy-end-chip text-[10px] font-bold text-violet-500 uppercase tracking-wider px-2 h-[20px] rounded-lg flex items-center flex-shrink-0"
                                style={{
                                    backgroundColor: '#F0F2F5',
                                    boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)'
                                }}
                            >
                                {t('log.pregnancy_ended')}
                            </span>
                        )}
                        {log?.flow && (
                            <div
                                className="day-preview-chip day-preview-flow-chip flex items-center gap-1 px-2 h-[20px] rounded-lg flex-shrink-0"
                                style={{
                                    backgroundColor: '#F0F2F5',
                                    boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)'
                                }}
                            >
                                <div className="flex items-center gap-1">
                                    <div className={`rounded-full bg-rose-600 ${log.flow === 'heavy' ? 'w-2 h-2' : log.flow === 'medium' ? 'w-1.5 h-1.5' : 'w-1 h-1'}`} />
                                    <span className="text-[10px] font-black uppercase text-rose-600">
                                        {t(`log.flow_${log.flow}`, log.flow)}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                    {log?.mood && (
                        <div className="flex flex-wrap gap-2">
                            {log.mood.map(m => {
                                const config = MOOD_OPTIONS.find(opt => opt.id === m);
                                if (!config) {
                                    // Not a built-in: a plain grey chip with the name as typed, no emoji.
                                    if (!isCustomMood(m)) return null;
                                    return (
                                        <div
                                            key={m}
                                            className="day-preview-chip day-preview-mood-chip day-preview-mood-chip-custom px-2 h-[20px] rounded-lg flex items-center justify-center flex-shrink-0"
                                            style={{
                                                backgroundColor: '#F0F2F5',
                                                boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)',
                                                border: `1.5px solid ${CUSTOM_MOOD_COLORS.color}`,
                                                color: CUSTOM_MOOD_COLORS.dark,
                                            }}
                                        >
                                            <span className="text-[10px] font-black tracking-wider leading-none">{moodLabel(m, t)}</span>
                                        </div>
                                    );
                                }
                                return (
                                    <div
                                        key={m}
                                        className="day-preview-chip day-preview-mood-chip px-2 h-[20px] rounded-lg flex items-center justify-center flex-shrink-0"
                                        style={{
                                            backgroundColor: '#F0F2F5',
                                            boxShadow: '2px 2px 4px rgba(163, 177, 198, 0.3), -2px -2px 4px rgba(255, 255, 255, 0.8)',
                                            border: `1.5px solid ${config.color}`,
                                            color: config.dark,
                                        }}
                                    >
                                        <span className="text-[10px] font-black uppercase tracking-wider leading-none mr-1">{config.emoji}</span>
                                        <span className="text-[10px] font-black uppercase tracking-wider leading-none">{t(config.labelKey)}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <button
                    onClick={onClose}
                    aria-label={t('common.close', 'Close')}
                    className="p-1 -me-1 text-slate-400 hover:text-slate-600 transition-colors flex-shrink-0"
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>
            </div>

            {/* Content Body */}
            <div className="space-y-2 px-1">
                {/* Symptoms & Vitals */}
                {(log?.symptoms?.length > 0 || log?.discharge || log?.ovulationTest || log?.pregnancyTest || (!settings.kidMode && (log?.sexDrive || log?.sexType)) || log?.pillTakenAt || (log?.meds?.length ?? 0) > 0 || activePeriod?.isWithdrawalBleed || activePeriod?.ignoreForAverages) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {log?.symptoms?.map((s) => (
                            <span key={s} className="day-preview-tag day-preview-tag-neutral text-[10px] font-bold text-slate-500 bg-white/50 px-2 py-0.5 rounded-full">
                                {symptomLabel(s, t)}
                            </span>
                        ))}
                        {log?.discharge && (
                            <span className="day-preview-tag day-preview-tag-fertility text-[10px] font-bold text-teal-600 bg-teal-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {isRtl
                                    ? `${t('log.secretions')} ${t(`log.discharge_${log.discharge}`, log.discharge)}`
                                    : `${t(`log.discharge_${log.discharge}`, log.discharge)} ${t('log.secretions')}`}
                            </span>
                        )}
                        {log?.ovulationTest && (
                            <span className="day-preview-tag day-preview-tag-fertility text-[10px] font-bold text-teal-600 bg-teal-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {t('log.ovulation_test')}: {t(`log.ovulation_test_${log.ovulationTest}`)}
                            </span>
                        )}
                        {log?.pregnancyTest && (
                            <span className="day-preview-tag day-preview-tag-pregnancy text-[10px] font-bold text-violet-600 bg-violet-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {t('log.pregnancy_test')}: {t(`log.pregnancy_test_${log.pregnancyTest}`)}
                            </span>
                        )}
                        {sinceLastPeriod && (
                            <span data-testid="weeks-since-period" className="day-preview-tag day-preview-tag-pregnancy text-[10px] font-bold text-violet-600 bg-violet-50/50 px-2 py-0.5 rounded-full">
                                {t('log.since_last_period', {
                                    weeks: t('log.week_count', { count: sinceLastPeriod.weeks }),
                                    days: t('log.day_count', { count: sinceLastPeriod.days }),
                                })}
                            </span>
                        )}
                        {!settings.kidMode && log?.sexDrive && (
                            <span className="day-preview-tag day-preview-tag-libido text-[10px] font-bold text-amber-600 bg-amber-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {isRtl
                                    ? `${t('log.libido')} ${t(`log.libido_${log.sexDrive}`, log.sexDrive)}`
                                    : `${t(`log.libido_${log.sexDrive}`, log.sexDrive)} ${t('log.libido')}`}
                            </span>
                        )}
                        {!settings.kidMode && log?.sexType && (
                            <span className="day-preview-tag day-preview-tag-sex text-[10px] font-bold text-purple-600 bg-purple-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                {isRtl
                                    ? `${t('log.sex_activity')} ${t(`log.sex_${log.sexType}`, log.sexType)}`
                                    : `${t(`log.sex_${log.sexType}`, log.sexType)} ${t('log.sex_activity')}`}
                            </span>
                        )}
                        {log?.pillTakenAt && (
                            <span
                                aria-label={t('log.pill_taken_at', { time: log.pillTakenAt })}
                                className="day-preview-pill-badge inline-flex h-[20px] overflow-hidden rounded-full border border-cyan-100/80 shadow-[1px_1px_3px_rgba(14,116,144,0.12),-1px_-1px_3px_rgba(255,255,255,0.75)]"
                            >
                                <span className="day-preview-pill-label flex items-center bg-cyan-500 px-2 text-[10px] font-black uppercase tracking-tighter text-white">
                                    {t('log.pill_badge', 'Pill')}
                                </span>
                                <span className="day-preview-pill-time flex items-center bg-cyan-50 px-2 text-[10px] font-black tabular-nums tracking-tight text-cyan-800">
                                    {log.pillTakenAt}
                                </span>
                            </span>
                        )}
                        {log?.meds?.map((name) => (
                            <span key={name.toLowerCase()} className="day-preview-tag day-preview-tag-med text-[10px] font-bold text-cyan-700 bg-cyan-50/60 px-2 py-0.5 rounded-full">
                                {name}
                            </span>
                        ))}
                        {activePeriod?.isWithdrawalBleed && (
                            <span className="day-preview-tag day-preview-tag-pill text-[10px] font-bold text-indigo-600 bg-indigo-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter flex items-center gap-1">
                                💊 {t('log.withdrawal_bleed_label')}
                            </span>
                        )}
                        {activePeriod?.ignoreForAverages && (
                            <span className="day-preview-tag day-preview-tag-alert text-[10px] font-bold text-rose-500 bg-rose-50/50 px-2 py-0.5 rounded-full uppercase tracking-tighter flex items-center gap-1">
                                ⚠️ {t('log.excluded_label')}
                            </span>
                        )}
                    </div>
                )}

                {/* Notes - Subtler */}
                {log?.notes && (
                    <div className="relative group">
                        <div className="day-preview-note-rail absolute left-0 top-0 bottom-0 w-0.5 bg-slate-200 rounded-full" />
                        <p className="day-preview-note-text text-[12px] text-slate-600 font-medium pl-3 py-0.5 leading-relaxed max-h-[140px] overflow-y-auto break-words whitespace-pre-wrap">
                            {log.notes}
                        </p>
                    </div>
                )}

                {/* Action Footer: Tap to Edit */}
                <button
                    onClick={() => onEdit(date)}
                    className="day-preview-edit-button w-full mt-2 py-2 px-4 rounded-xl text-slate-400 font-bold text-[9px] uppercase tracking-[0.2em] flex items-center justify-center gap-2 hover:text-slate-600 transition-colors"
                    style={{
                        backgroundColor: '#F0F2F5',
                        boxShadow: '3px 3px 6px rgba(163, 177, 198, 0.4), -3px -3px 6px rgba(255, 255, 255, 0.8)'
                    }}
                >
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                    </svg>
                    {t('log.tap_to_edit')}
                </button>
            </div>
        </div>
    );
};
