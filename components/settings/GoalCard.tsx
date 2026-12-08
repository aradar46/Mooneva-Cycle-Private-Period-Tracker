import React from 'react';
import { useTranslation } from 'react-i18next';
import type { UserGoal } from '../../types';
import { SettingCard } from './SettingsUI';

// Picker order.
const PICKABLE: { id: UserGoal; label: string; sub: string }[] = [
    { id: 'track', label: 'settings.goal_track_label', sub: 'settings.goal_track_sub' },
    { id: 'fertility', label: 'settings.goal_fertility_label', sub: 'settings.goal_fertility_sub' },
    { id: 'birthControl', label: 'settings.goal_birth_control_label', sub: 'settings.goal_birth_control_sub' },
    { id: 'pregnancy', label: 'settings.goal_pregnancy_label', sub: 'settings.goal_pregnancy_sub' },
    { id: 'irregular', label: 'settings.goal_irregular_label', sub: 'settings.goal_irregular_sub' },
];

/** The name of each goal, for the goal-change dialog. */
export const GOAL_LABEL_KEY: Record<UserGoal, string> = {
    track: 'settings.goal_track_label',
    fertility: 'settings.goal_fertility_label',
    birthControl: 'settings.goal_birth_control_label',
    irregular: 'settings.goal_irregular_label',
    pregnancy: 'settings.goal_pregnancy_label',
};

interface GoalCardProps {
    /** The goal shown, from displayGoal. */
    goal: UserGoal;
    onPick: (goal: UserGoal) => void;
    /** Shown while a pregnancy runs. Left out in onboarding. */
    onEndPregnancy?: () => void;
    predictionsPaused?: boolean;
    /** Offered under Irregular. Left out in onboarding, where there is nothing to pause yet. */
    onPause?: () => void;
    /** Onboarding shows the question as the screen's heading instead. */
    hideTitle?: boolean;
}

/** "What do you use Mooneva for?": at the top of Cycle Management and in onboarding. */
export const GoalCard: React.FC<GoalCardProps> = ({ goal, onPick, predictionsPaused, onPause, hideTitle, onEndPregnancy }) => {
    const { t } = useTranslation();
    const pregnant = goal === 'pregnancy';

    return (
        <SettingCard title={t('settings.goal_title')}>
            {!hideTitle && <p className="px-4 pt-4 pb-1 text-[14px] font-semibold text-slate-700">{t('settings.goal_title')}</p>}
            <div role="radiogroup" aria-label={t('settings.goal_title')} className={hideTitle ? 'py-2' : 'pb-2'}>
                {PICKABLE.map(option => {
                    const selected = goal === option.id;
                    return (
                        <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            disabled={pregnant && !selected}
                            onClick={() => !selected && onPick(option.id)}
                            className={`flex w-full items-start gap-3 px-4 py-2.5 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7598a0] ${pregnant && !selected ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                            {/* A radio dot: the selected goal gets a teal ring and a filled centre, clear in light and dark. */}
                            <span
                                aria-hidden="true"
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E8EAED] ${selected ? 'border-2 border-[#7598a0]' : ''}`}
                                style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.4), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}
                            >
                                {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#7598a0]" />}
                            </span>
                            <span className="flex min-w-0 flex-col">
                                <span className="text-[14px] font-semibold text-slate-700">{t(option.label)}</span>
                                <span className="text-[12px] text-slate-400 leading-snug mt-0.5">{t(option.sub)}</span>
                            </span>
                        </button>
                    );
                })}
            </div>
            {/* While a pregnancy runs the other goals wait: it ends with a period or with this button. */}
            {pregnant && onEndPregnancy && (
                <div className="px-4 pb-4 -mt-1">
                    <p className="text-[12px] text-slate-600 leading-relaxed">{t('settings.goal_pregnant_note')}</p>
                    <button type="button" onClick={onEndPregnancy} className="mt-2 text-[12px] font-semibold text-[#7598a0] hover:underline">
                        {t('settings.pregnancy_end_button')}
                    </button>
                </div>
            )}
            {goal === 'irregular' && (
                <div className="px-4 pb-4 -mt-1">
                    <p className="text-[12px] text-slate-600 leading-relaxed">{t('settings.goal_irregular_note')}</p>
                    {onPause && !predictionsPaused && (
                        <button type="button" onClick={onPause} className="mt-2 text-[12px] font-semibold text-[#7598a0] hover:underline">
                            {t('settings.goal_irregular_pause')}
                        </button>
                    )}
                </div>
            )}
        </SettingCard>
    );
};
