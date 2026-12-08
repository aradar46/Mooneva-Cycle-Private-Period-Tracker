import { Share } from '@capacitor/share';
import { version } from '../package.json';
import Logger from '../services/logger';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { AppSettings, FirstDayOfWeek, PeriodRecord, UserGoal } from '../types';
import { useTranslation } from 'react-i18next';
import { SettingCard, SettingRow, Toggle } from './settings/SettingsUI';
import DataManagementView from './settings/DataManagementView';
import { LabIcon } from './icons/LabIcon';
import NumberSettingRow from './settings/NumberSettingRow';
import { ClinicalReportView } from './settings/ClinicalReportView';
import { getTodayStr } from '../utils/dateUtils';
import { PIN_MAX_LENGTH, isValidPin, normalizePinInput, hasPin, hashPin } from '../utils/pin';
import { FIRST_DAY_OPTIONS, resolveFirstDayOfWeek } from '../utils/weekStart';
import { applyGoal, applySettingsInterlocks, getCycleVisibility, goalChangeLines, isAdaptiveActive, isPillReminderOn, withPillReminderOff, type GoalChangeLine, type PickableGoal } from '../services/logic/settingsInterlocks';
import { findActivePeriod, settingBounds, type PregnancySpan } from '../services/logic/cycle';
import { displayGoal } from '../services/logic/goal';
import { GoalCard, GOAL_LABEL_KEY } from './settings/GoalCard';
import { DatePicker } from './DatePicker';
import { ConfirmDialog, Dialog, DialogButton } from './Dialog';
import { LabPausedNote } from './lab';
import { PregnancyPredictionsNote } from './settings/PregnancyPredictionsNote';

import { DataManagementStart, SubViewType, ViewType, pushBackInterceptor } from '../hooks/useAppNavigation';
import { FeedbackCard } from './FeedbackCard';
import { RemovePinDialog } from './RemovePinDialog';

interface SettingsProps {
  settings: AppSettings;
  onUpdate: (s: AppSettings) => void;
  subView: SubViewType;
  onSubViewChange: (v: SubViewType) => void;
  periods: PeriodRecord[];
  onUpdatePeriodWithdrawalBleed: (id: string, isWithdrawalBleed: boolean) => Promise<void>;
  onViewChange: (v: ViewType) => void;
  runBackupNow: () => Promise<'written' | 'skipped' | 'failed'>;
  /** The Data Management path to open on (onboarding, the calendar's backup shortcut). */
  dataManagementStart?: DataManagementStart;
  /** A pregnancy has no period after it, so nothing is forecast. Shows a note in the predictions area. */
  pregnancyAwaitingPeriod?: boolean;
  /** `cycleModel.adaptiveApplied`: cycle and period length come from history, so their rows are hidden. */
  adaptiveApplied?: boolean;
  /** `model.pregnancySpans`: a pregnancy running now shows Pregnant as the goal. */
  pregnancySpans?: PregnancySpan[];
  /** `actions.markPregnancy`: start or end a pregnancy from the goal card. */
  onMarkPregnancy?: (date: string, marker: 'pregnancyStart' | 'pregnancyEnd') => void;
}

type CycleSection = 'lengths' | 'fertility' | 'pms' | 'pause' | 'kid';
// Every switch shows for every goal; the goal only decides which come first (owner, 2026-12-07).
const SECTION_ORDER: Record<UserGoal, CycleSection[]> = {
  track: ['lengths', 'fertility', 'pms', 'pause', 'kid'],
  fertility: ['fertility', 'lengths', 'pms', 'pause', 'kid'],
  birthControl: ['lengths', 'pms', 'fertility', 'pause', 'kid'],
  irregular: ['pause', 'lengths', 'fertility', 'pms', 'kid'],
  pregnancy: ['pause', 'lengths', 'fertility', 'pms', 'kid'],
};

const Icons = {
  Pause: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></svg>,
  Zap: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>,
  Brain: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 2A5 5 0 0 1 12 4a5 5 0 0 1 2.5-2 5.5 5.5 0 0 1 5.5 5.5c0 1.38-.5 2.63-1.32 3.58.11.16.21.32.32.42A4.5 4.5 0 1 1 12 18a4.5 4.5 0 1 1-7-3.5c.11-.1.21-.26.32-.42A5.48 5.48 0 0 1 4 7.5 5.5 5.5 0 0 1 9.5 2z" /><path d="M12 11V8" /><path d="M12 18v-3" /></svg>,
  Rotate: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M3 21v-5h5" /></svg>,
  Droplets: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 16.3c2.2 0 4-1.8 4-4 0-3.3-4-6.3-4-6.3s-4 3-4 6.3c0 2.2 1.8 4 4 4z" /><path d="M17 19.3c1.7 0 3-1.3 3-3 0-2.5-3-4.8-3-4.8s-3 2.3-3 4.8c0 1.7 1.3 3 3 3z" /></svg>,
  Egg: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22a8 8 0 0 0 8-8c0-4.42-3.58-12-8-12s-8 7.58-8 12a8 8 0 0 0 8 8z" /></svg>,
  Alert: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>,
  Sparkles: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" /><path d="M5 3v4" /><path d="M19 17v4" /><path d="M3 5h4" /><path d="M17 19h4" /></svg>,
  Globe: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>,
  Lock: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>,
  Eye: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>,
  Moon: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6 6 0 0 0 9 7.5A9 9 0 1 1 12 3Z" /></svg>,
  Leaf: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8a7 7 0 0 1-10 10Z" /><path d="M19 2v10" /></svg>,
  Search: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>,
  Bell: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>,
  Calendar: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" /></svg>,
  Database: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" /><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" /></svg>,
  Share: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" /></svg>,
  Gift: () => <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>
};

const Settings: React.FC<SettingsProps> = ({ settings, onUpdate, subView, onSubViewChange, periods, onUpdatePeriodWithdrawalBleed, onViewChange, runBackupNow, pregnancyAwaitingPeriod, adaptiveApplied, pregnancySpans, onMarkPregnancy, dataManagementStart }) => {
  const bounds = settingBounds(settings);
  const { t, i18n } = useTranslation();
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinMismatch, setPinMismatch] = useState(false);
  const [pinInvalid, setPinInvalid] = useState(false);
  const [pinExpanded, setPinExpanded] = useState(false);
  const [confirmRemovePin, setConfirmRemovePin] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [copiedCoupon, setCopiedCoupon] = useState(false);
  const [showPrivacyWarning, setShowPrivacyWarning] = useState(false);
  const [viewReport, setViewReport] = useState(false);
  const [showBirthControlDialog, setShowBirthControlDialog] = useState(false);
  const [periodForDialog, setPeriodForDialog] = useState<PeriodRecord | null>(null);
  // Settings to write once the period-tag dialog is answered (leaving birth control during a period).
  const [pendingBcOff, setPendingBcOff] = useState<AppSettings | null>(null);
  // A goal change waiting for the person: what it changes, then (leaving birth control) the pill reminder.
  const [goalFlow, setGoalFlow] = useState<{ goal: PickableGoal; next: AppSettings; lines: GoalChangeLine[]; step: 'confirm' | 'pill' } | null>(null);
  // Starting or ending a pregnancy from Cycle Management: which, and the day picked so far.
  const [pregnancyFlow, setPregnancyFlow] = useState<{ marker: 'pregnancyStart' | 'pregnancyEnd'; date: string | null } | null>(null);
  const goalRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLDivElement>(null);

  // Android back closes the open dialog instead of leaving Settings.
  const birthControlDialogOpen = showBirthControlDialog && !!periodForDialog;
  useEffect(() => {
    if (!birthControlDialogOpen) return;
    return pushBackInterceptor(() => { setShowBirthControlDialog(false); setPeriodForDialog(null); setPendingBcOff(null); });
  }, [birthControlDialogOpen]);
  useEffect(() => {
    if (!showPrivacyWarning) return;
    return pushBackInterceptor(() => setShowPrivacyWarning(false));
  }, [showPrivacyWarning]);
  useEffect(() => {
    if (!showGiftModal) return;
    return pushBackInterceptor(() => setShowGiftModal(false));
  }, [showGiftModal]);
  const effectiveFirstDayOfWeek = resolveFirstDayOfWeek(i18n.language, settings.firstDayOfWeek);
  const pinEntryReady = isValidPin(pinInput) && isValidPin(pinConfirm);
  const updateInterlockedSettings = (change: Partial<AppSettings>) => {
    onUpdate(applySettingsInterlocks(settings, change));
  };

  const handleCopyCoupon = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText('MOONEVAAPP25').catch(() => {});
    }
    setCopiedCoupon(true);
    setTimeout(() => setCopiedCoupon(false), 2000);
  };

  const activePeriod = useMemo(() => findActivePeriod(periods, getTodayStr()), [periods]);

  // One settings write at the end: updateSettings takes a value, so two writes in a row would clobber.
  const finishGoal = (next: AppSettings) => {
    setGoalFlow(null);
    if (settings.isOnBirthControl && !next.isOnBirthControl && activePeriod) {
      setPendingBcOff(next);
      setPeriodForDialog(activePeriod);
      setShowBirthControlDialog(true);
      return;
    }
    onUpdate(next);
  };
  const askPillOrFinish = (next: AppSettings) => {
    if (settings.isOnBirthControl && !next.isOnBirthControl && isPillReminderOn(settings)) {
      setGoalFlow(f => f && { ...f, next, step: 'pill' });
    } else {
      finishGoal(next);
    }
  };
  // Weeks count from the first day of the last period; a pregnancy can't start before the last logged
  // period, because that period would end it at once (getPregnancySpans).
  const lastPeriodStart = periods.reduce<string | undefined>((latest, p) => (!latest || p.startDate > latest ? p.startDate : latest), undefined);
  const runningPregnancy = (pregnancySpans ?? []).find(span => span.isOngoing);
  const startPregnancy = () => setPregnancyFlow({ marker: 'pregnancyStart', date: lastPeriodStart ?? null });
  const savePregnancy = () => {
    if (!pregnancyFlow?.date || !onMarkPregnancy) return;
    // Pregnancy already stops forecasts; a pause left on would keep them off after it ends. The dialog says so.
    if (pregnancyFlow.marker === 'pregnancyStart' && settings.predictionsPaused) onUpdate({ ...settings, predictionsPaused: false });
    onMarkPregnancy(pregnancyFlow.date, pregnancyFlow.marker);
    setPregnancyFlow(null);
  };
  const pickGoal = (goal: UserGoal) => {
    if (goal === 'pregnancy') { startPregnancy(); return; }
    const next = applyGoal(settings, goal);
    const lines = goalChangeLines(settings, next);
    // Nothing to warn about (e.g. Track to Irregular): change at once.
    if (lines.length === 0) { onUpdate(next); return; }
    setGoalFlow({ goal, next, lines, step: 'confirm' });
  };
  const goalLineText = (line: GoalChangeLine) => {
    switch (line.kind) {
      case 'birthControlOn': return t('settings.goal_change_bc_on');
      case 'birthControlOff': return t('settings.goal_change_bc_off');
      case 'fertileWindowOn': return t('settings.goal_change_fertile_on');
      case 'cycleLength28': return t('settings.goal_change_length_28', { count: line.days });
      case 'cycleLengthBack': return t('settings.goal_change_length_back', { count: line.days });
    }
  };
  // A greyed switch says why, with a tap to the cause.
  const reason = (key: string, cause: 'goal' | 'pause') => (
    <>
      <span>{t(key)}</span>{' '}
      <button type="button" className="font-semibold text-[#7598a0] hover:underline"
        onClick={() => (cause === 'goal' ? goalRef : pauseRef).current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}>
        {t('settings.reason_change')}
      </button>
    </>
  );

  if (subView === 'predictions') {
    // Birth control and the pause hide these without rewriting them; the toggles show what is in effect.
    const cycleVis = getCycleVisibility(settings);
    const shownGoal = displayGoal(settings, pregnancySpans ?? []);
    const sections: Record<CycleSection, React.ReactNode> = {
      lengths: (
          <>
            <SettingCard title={t('settings.cycle_config_section')}>
              <SettingRow label={t('settings.adaptive_prediction_label')} desc={settings.isOnBirthControl ? reason('settings.on_bc_disabled', 'goal') : settings.predictionsPaused ? reason('settings.on_paused_disabled', 'pause') : t('settings.adaptive_prediction_desc_long')} icon={<Icons.Brain />}>
                <Toggle label={t('settings.adaptive_prediction_label')}
                  active={isAdaptiveActive(settings)}
                  onClick={() => {
                    if (!settings.isOnBirthControl) {
                      const nextVal = !settings.adaptivePrediction;
                      updateInterlockedSettings({ adaptivePrediction: nextVal });
                    }
                  }}
                  disabled={settings.isOnBirthControl || settings.predictionsPaused}
                />
              </SettingRow>
              {!adaptiveApplied && (
                <>
                  <NumberSettingRow
                    label={t('settings.cycle_length_label')}
                    description={t('settings.cycle_length_desc')}
                    icon={<Icons.Rotate />}
                    value={settings.cycleLength}
                    onChange={(val) => onUpdate({ ...settings, cycleLength: val })}
                    min={bounds.cycle.min}
                    max={bounds.cycle.max}
                    defaultValue={28}
                  />

                  <NumberSettingRow
                    label={t('settings.period_length_label')}
                    description={t('settings.period_length_desc')}
                    icon={<Icons.Droplets />}
                    value={settings.periodLength}
                    onChange={(val) => onUpdate({ ...settings, periodLength: val })}
                    min={bounds.period.min}
                    max={bounds.period.max}
                    defaultValue={5}
                  />
                </>
              )}

              {/* Adaptive learns only cycle and period length; the luteal phase always comes from here. */}
              <NumberSettingRow
                label={t('settings.luteal_phase_label')}
                description={t('settings.luteal_phase_desc')}
                icon={<Icons.Egg />}
                value={settings.lutealPhaseLength}
                onChange={(val) => onUpdate({ ...settings, lutealPhaseLength: val })}
                min={bounds.luteal.min}
                max={bounds.luteal.max}
                defaultValue={14}
              />
            </SettingCard>
          </>
        ),
      fertility: (
          <>
            <SettingCard title={t('settings.fertility_pms_section')}>
              <SettingRow
                label={t('settings.show_fertile_window')}
                desc={settings.isOnBirthControl ? reason('settings.on_bc_disabled', 'goal') : settings.predictionsPaused ? reason('settings.on_paused_disabled', 'pause') : t('settings.show_fertile_window_desc')}
                icon={<Icons.Egg />}
                mergeWithNext
              >
                <Toggle label={t('settings.show_fertile_window')}
                  active={cycleVis.fertile}
                  onClick={() => !settings.isOnBirthControl && onUpdate({
                    ...settings,
                    showFertileWindow: !settings.showFertileWindow,
                    hideFertilityLevel: false
                  })}
                  disabled={settings.isOnBirthControl || settings.predictionsPaused}
                />
              </SettingRow>
              {cycleVis.fertile && (
                <div className="px-4 pb-4 -mt-1">
                  <div className="flex items-start gap-2 rounded-xl bg-amber-50/60 p-3">
                    <span className="mt-0.5 text-amber-600 shrink-0 [&_svg]:w-3.5 [&_svg]:h-3.5">
                      <Icons.Alert />
                    </span>
                    <div>
                      <p className="text-[12px] text-slate-600 leading-relaxed">
                        {t('settings.fertility_disclaimer_body')}
                      </p>
                      <a
                        href="https://www.who.int/news-room/fact-sheets/detail/family-planning-contraception"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block mt-2 text-[11px] font-semibold text-[#7598a0] hover:underline"
                      >
                        {t('common.learn_more')}
                        <span className="font-normal text-slate-500"> · {t('common.opens_in_browser')}</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-200/40">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">{t('settings.show_ovulation')}</p>
                  <p className="text-[10px] text-slate-400 leading-snug">
                    {settings.isOnBirthControl ? reason('settings.on_bc_disabled', 'goal')
                      : settings.predictionsPaused ? reason('settings.on_paused_disabled', 'pause')
                      : settings.showFertileWindow ? t('settings.ovulation_in_fertile')
                      : t('settings.show_ovulation_desc')}
                  </p>
                </div>
                <Toggle label={t('settings.show_ovulation')}
                  small
                  active={cycleVis.ovulation}
                  onClick={() => onUpdate({ ...settings, showOvulation: !settings.showOvulation })}
                  disabled={settings.isOnBirthControl || settings.predictionsPaused || settings.showFertileWindow}
                />
              </div>
              {cycleVis.fertile && (
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-200/40">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-500">{t('settings.show_fertility_level')}</p>
                    <p className="text-[10px] text-slate-400 leading-snug">{t('settings.show_fertility_level_desc')}</p>
                  </div>
                  <Toggle label={t('settings.show_fertility_level')}
                    small
                    active={!settings.hideFertilityLevel}
                    onClick={() => onUpdate({ ...settings, hideFertilityLevel: !settings.hideFertilityLevel })}
                  />
                </div>
              )}
            </SettingCard>
          </>
        ),
      pms: (
          <>
            <SettingCard title={t('settings.pms_window_section')}>
              <SettingRow label={t('settings.show_pms_window')} desc={settings.predictionsPaused ? reason('settings.on_paused_disabled', 'pause') : t('settings.show_pms_window_desc')} icon={<Icons.Alert />} mergeWithNext>
                <Toggle label={t('settings.show_pms_window')} active={cycleVis.pms} onClick={() => onUpdate({ ...settings, showPMS: !settings.showPMS })} disabled={settings.predictionsPaused} />
              </SettingRow>

              {cycleVis.pms && (
                <NumberSettingRow
                  label={t('settings.pms_window_label')}
                  description={t('settings.pms_window_desc')}
                  icon={<Icons.Alert />}
                  value={settings.pmsLength}
                  onChange={(val) => onUpdate({ ...settings, pmsLength: val })}
                  min={bounds.pms.min}
                  max={bounds.pms.max}
                  defaultValue={3}
                  mergeWithPrevious
                />
              )}
            </SettingCard>
          </>
        ),
      pause: (
          <div ref={pauseRef}>
            <SettingCard title={t('settings.pause_predictions')}>
              <SettingRow
                label={t('settings.pause_predictions')}
                desc={t('settings.pause_predictions_full_desc')}
                icon={<Icons.Pause />}
                last
              >
                <Toggle label={t('settings.pause_predictions')}
                  active={settings.predictionsPaused}
                  onClick={() => {
                    const nextVal = !settings.predictionsPaused;
                    if (nextVal) {
                      updateInterlockedSettings({ predictionsPaused: true });
                    } else {
                      onUpdate({ ...settings, predictionsPaused: false });
                    }
                  }}
                />
              </SettingRow>
              {pregnancyAwaitingPeriod && <PregnancyPredictionsNote />}
              {/* People who paused for the old "Pregnancy Mode": offer the real feature, nothing changes silently. */}
              {settings.predictionsPaused && !runningPregnancy && onMarkPregnancy && (
                <div className="px-4 pb-4">
                  <p className="text-[12px] text-slate-600 leading-relaxed">{t('settings.paused_pregnant_offer')}</p>
                  <button type="button" onClick={startPregnancy} className="mt-2 text-[12px] font-semibold text-[#7598a0] hover:underline">
                    {t('settings.pregnancy_start_confirm')}
                  </button>
                </div>
              )}
            </SettingCard>
          </div>
        ),
      kid: (
          <>
            <SettingCard title={t('settings.kid_mode_section')}>
              <SettingRow label={t('settings.kid_mode_label')} desc={t('settings.kid_mode_desc')} icon={<Icons.Eye />} last>
                <Toggle label={t('settings.kid_mode_label')} active={!!settings.kidMode} onClick={() => onUpdate({ ...settings, kidMode: !settings.kidMode })} />
              </SettingRow>
            </SettingCard>
          </>
        ),
    };
    return (
      <div className="h-full flex flex-col bg-[#F0F2F5] animate-slide-left">
        <div
          className="flex items-center gap-4 p-6 bg-[#F0F2F5] sticky top-0 z-10"
        >
          <button
            onClick={() => onSubViewChange('main')}
            className="w-10 h-10 rounded-xl flex items-center justify-center transition-colors text-slate-500"
            style={{ boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.4), -4px -4px 8px rgba(255, 255, 255, 0.8)' }}
          >
            <span className="text-xl rtl:rotate-180">←</span>
          </button>
          <h2 className="text-lg font-extrabold text-slate-700 tracking-tight">{t('settings.cycle_mgmt_title')}</h2>
        </div>

        <div className="flex-1 overflow-y-auto p-6 pb-24">
          <div className="max-w-lg mx-auto space-y-8">
            <div ref={goalRef}>
              <GoalCard goal={shownGoal} onPick={pickGoal} predictionsPaused={settings.predictionsPaused}
                onPause={() => updateInterlockedSettings({ predictionsPaused: true })}
                onEndPregnancy={runningPregnancy && onMarkPregnancy ? () => setPregnancyFlow({ marker: 'pregnancyEnd', date: getTodayStr() }) : undefined} />
            </div>
            {SECTION_ORDER[shownGoal].map(key => <React.Fragment key={key}>{sections[key]}</React.Fragment>)}
          </div>
        </div>

        {/* Birth Control Toggle Dialog - inside predictions subview */}
        {showBirthControlDialog && periodForDialog && createPortal(
          <>
            <div className="fixed inset-0 bg-black/40 z-[301]" onClick={() => { setShowBirthControlDialog(false); setPeriodForDialog(null); setPendingBcOff(null); }} />
            <div role="dialog" aria-modal="true" aria-labelledby="bc-dialog-title" className="fixed left-4 right-4 top-1/2 -translate-y-1/2 z-[302] bg-[#F0F2F5] rounded-2xl p-5 max-w-sm mx-auto" style={{ boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.5), -8px -8px 16px rgba(255, 255, 255, 0.8)' }}>
              <h3 id="bc-dialog-title" className="text-base font-bold text-slate-700 mb-1">{t('settings.birth_control_dialog_title', 'Current Period')}</h3>
              <p className="text-xs text-slate-500 mb-4">
                {t('settings.birth_control_dialog_message', 'You have an active period. How should it be tagged?')}
              </p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => {
                    onUpdatePeriodWithdrawalBleed(periodForDialog.id, true);
                    if (pendingBcOff) onUpdate(pendingBcOff);
                    setShowBirthControlDialog(false);
                    setPeriodForDialog(null);
                    setPendingBcOff(null);
                  }}
                  className="py-3 rounded-xl font-semibold text-[11px] uppercase tracking-wide text-white bg-indigo-500"
                >
                  💊 {t('settings.birth_control_keep_withdrawal', 'Keep as Withdrawal Bleed')}
                </button>
                <button
                  onClick={() => {
                    onUpdatePeriodWithdrawalBleed(periodForDialog.id, false);
                    if (pendingBcOff) onUpdate(pendingBcOff);
                    setShowBirthControlDialog(false);
                    setPeriodForDialog(null);
                    setPendingBcOff(null);
                  }}
                  className="py-3 rounded-xl font-semibold text-[11px] uppercase tracking-wide text-white bg-rose-400"
                >
                  ⭐ {t('settings.birth_control_tag_natural', 'Tag as Natural Period')}
                </button>
                <button
                  onClick={() => {
                    setShowBirthControlDialog(false);
                    setPeriodForDialog(null);
                    setPendingBcOff(null);
                  }}
                  className="py-2 rounded-xl font-medium text-[11px] text-slate-500"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
              </div>
            </div>
          </>,
          document.body
        )}

        {goalFlow?.step === 'confirm' && (
          <ConfirmDialog
            title={t('settings.goal_change_title', { goal: t(GOAL_LABEL_KEY[goalFlow.goal]) })}
            message={<ul className="space-y-1.5">{goalFlow.lines.map(line => <li key={line.kind}>{goalLineText(line)}</li>)}</ul>}
            confirmLabel={t('settings.goal_change_confirm')}
            cancelLabel={t('common.cancel')}
            onConfirm={() => askPillOrFinish(goalFlow.next)}
            onCancel={() => setGoalFlow(null)}
          />
        )}
        {goalFlow?.step === 'pill' && (
          // Closing (back, Escape) cancels the whole goal change; only the two buttons answer.
          <Dialog
            title={t('settings.pill_keep_title')}
            onClose={() => setGoalFlow(null)}
            footer={<div className="flex gap-3">
              <DialogButton className="flex-1" onClick={() => finishGoal(withPillReminderOff(goalFlow.next))}>{t('settings.pill_keep_no')}</DialogButton>
              <DialogButton variant="primary" className="flex-1" onClick={() => finishGoal(goalFlow.next)}>{t('settings.pill_keep_yes')}</DialogButton>
            </div>}
          >
            <p className="text-xs text-slate-600">{t('settings.pill_keep_body')}</p>
          </Dialog>
        )}
        {pregnancyFlow && (
          <Dialog
            title={t(pregnancyFlow.marker === 'pregnancyStart' ? 'settings.pregnancy_start_title' : 'settings.pregnancy_end_title')}
            onClose={() => setPregnancyFlow(null)}
            footer={<div className="flex gap-3">
              <DialogButton className="flex-1" onClick={() => setPregnancyFlow(null)}>{t('common.cancel')}</DialogButton>
              <DialogButton variant="primary" className="flex-1" disabled={!pregnancyFlow.date} onClick={savePregnancy}>
                {t(pregnancyFlow.marker === 'pregnancyStart' ? 'settings.pregnancy_start_confirm' : 'common.save')}
              </DialogButton>
            </div>}
          >
            <p className="mb-3 text-xs text-slate-600">{t(pregnancyFlow.marker === 'pregnancyStart' ? 'settings.pregnancy_start_body' : 'settings.pregnancy_end_body')}</p>
            {pregnancyFlow.marker === 'pregnancyStart' && settings.predictionsPaused && (
              <p className="mb-3 text-xs text-amber-600">{t('settings.pregnancy_start_unpause')}</p>
            )}
            <DatePicker
              value={pregnancyFlow.date}
              onChange={date => setPregnancyFlow(f => f && { ...f, date })}
              min={pregnancyFlow.marker === 'pregnancyStart' ? lastPeriodStart : runningPregnancy?.start}
              firstDayOfWeek={settings.firstDayOfWeek}
              label={t(pregnancyFlow.marker === 'pregnancyStart' ? 'settings.pregnancy_start_title' : 'settings.pregnancy_end_title')}
            />
          </Dialog>
        )}
      </div>
    );
  }

  if (subView === 'data_management') {
    return <DataManagementView settings={settings} onUpdate={onUpdate} onBack={() => onSubViewChange('main')} runBackupNow={runBackupNow} start={dataManagementStart} />;
  }

  return (
    <div className="flex flex-col h-full bg-[#F0F2F5] animate-slide-up relative">
      <div className="flex-1 overflow-y-auto no-scrollbar pb-32">
        {/* PREMIUM SPA BRANDING */}
        {/* PREMIUM BRANDING HEADER - COMPACT & NEUMORPHIC */}
        <div className="flex flex-col items-center pt-8 pb-4 px-8 text-center relative overflow-hidden">
          <div className="w-48 mb-2 relative filter drop-shadow-sm">
            <img
              src="/bitmap.png"
              alt={t('branding.logo_alt')}
              className="w-full h-auto opacity-90"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                e.currentTarget.parentElement!.innerHTML = '<h1 class="text-3xl font-black text-slate-700 tracking-tighter mb-1">Mooneva</h1>';
              }}
            />
          </div>
          <div className="space-y-0.5 relative z-10">
            <h2 className="text-xs font-bold text-slate-400 tracking-[0.2em] uppercase opacity-80">
              {t('branding.subtitle', 'Private Period Tracker')}
            </h2>
          </div>
        </div>

        <div className="px-4 space-y-6 max-w-lg mx-auto">
          {/* 0. About & Support (Consolidated & Neumorphic) */}
          <section>
            <div
              className="rounded-2xl p-4 bg-[#F0F2F5] space-y-4"
              style={{ boxShadow: 'inset 4px 4px 8px rgba(163, 177, 198, 0.3), inset -4px -4px 8px rgba(255, 255, 255, 0.7)' }}
            >
              <div className="text-center space-y-1.5 pt-1">
                <h3 className="text-base font-black tracking-tight">
                  <span className="brand-blue" style={{ color: '#005293' }}>{t('common.free', 'Free')}.</span>{' '}
                  <span style={{ color: '#ddca00' }}>{t('common.private', 'Private')}.</span>{' '}
                  <span className="brand-blue" style={{ color: '#005293' }}>{t('common.forever', 'Forever')}.</span>{' '}🇸🇪
                </h3>
                <p className="text-[11px] font-medium text-slate-500 leading-relaxed max-w-xs mx-auto">
                  {t('branding.passion_not_ads')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setShowGiftModal(true)}
                  className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-[#F0F2F5] text-slate-600 transition-all active:scale-[0.98] group cursor-pointer"
                  style={{ boxShadow: '5px 5px 10px rgba(163, 177, 198, 0.3), -5px -5px 10px rgba(255, 255, 255, 0.8)' }}
                >
                  <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600 shadow-inner group-hover:scale-110 transition-transform duration-300">
                    <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wide group-hover:text-emerald-600 transition-colors">
                    {t('branding.voucher_button', '25% Voucher')}
                  </span>
                </button>

                <button
                  onClick={async () => {
                    try {
                      await Share.share({
                        title: 'Mooneva',
                        text: t('share_message.text'),
                        url: 'https://mooneva.se/pages/mooneva_cycle',
                        dialogTitle: t('common.share')
                      });
                    } catch (error) {
                      Logger.error('Error sharing:', error);
                    }
                  }}
                  className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-[#F0F2F5] text-slate-600 transition-all active:scale-[0.98] group cursor-pointer"
                  style={{ boxShadow: '5px 5px 10px rgba(163, 177, 198, 0.3), -5px -5px 10px rgba(255, 255, 255, 0.8)' }}
                >
                  <div className="w-8 h-8 rounded-full bg-[#e0f2fe] flex items-center justify-center text-sky-500 shadow-inner group-hover:scale-110 transition-transform duration-300">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><polyline points="16 6 12 2 8 6"></polyline><line x1="12" y1="2" x2="12" y2="15"></line></svg>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wide group-hover:text-sky-500 transition-colors">{t('common.share')}</span>
                </button>
              </div>

              <div className="flex justify-center gap-6 pt-1">
                <a href="https://mooneva.se" target="_blank" rel="noopener noreferrer" className="text-[10px] font-bold uppercase tracking-widest text-slate-500 hover:text-[#7598a0] transition-colors">
                  {t('common.website')}
                </a>
                <button onClick={() => setShowAbout(!showAbout)} className="text-[10px] font-bold uppercase tracking-widest text-slate-500 hover:text-[#7598a0] transition-colors">
                  {t('branding.story_title')}
                </button>
              </div>

              {showAbout && (
                <div className="animate-fade-in pt-3 border-t border-slate-200/50">
                  <p className="text-[10px] text-slate-500 leading-relaxed text-justify relative">
                    <span className="text-2xl absolute -top-2 -left-1 opacity-20">❝</span>
                    {t('branding.story_body')}
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* 1. Prediction Settings (grouped) */}
          <section>
            <SettingCard title={t('settings.predictions')}>
              <SettingRow
                label={t('settings.cycle_mgmt_title')}
                desc={t('settings.cycle_mgmt_desc')}
                icon={<Icons.Search />}
                onClick={() => onSubViewChange('predictions')}
                last
              />
            </SettingCard>
          </section>

          {/* 1.5 Reminders */}
          <section>
            <SettingCard title={t('common.notifications')}>
              <SettingRow
                label={t('settings.reminders')}
                desc={t('settings.reminders_desc')}
                icon={<Icons.Bell />}
                onClick={() => onViewChange('notifications')}
                last
              />
            </SettingCard>
          </section>

          {/* 1.6 Lab (optional tab). Nothing Lab-related shows while discrete mode is on. */}
          {!settings.discreteMode && (
            <section>
              <SettingCard title={t('lab.settings_section')}>
                <SettingRow label={t('lab.toggle_label')} desc={t('lab.toggle_desc')} icon={<LabIcon size={18} />} last>
                  <Toggle label={t('lab.toggle_label')} active={!!settings.labEnabled} onClick={() => {
                    // Turning Lab off removes its pending reminder.
                    if (settings.labEnabled) void import('../services/lab').then(m => m.cancelLabReminder());
                    onUpdate({ ...settings, labEnabled: !settings.labEnabled });
                  }} />
                </SettingRow>
                {settings.labEnabled && <LabPausedNote />}
              </SettingCard>
            </section>
          )}

          {/* 2. Language */}
          <section>
            <SettingCard title={t('settings.language')}>
              <SettingRow label={t('settings.language')} icon={<Icons.Globe />} mergeWithNext>
                <select
                  aria-label={t('settings.language')}
                  value={i18n.language}
                  onChange={(e) => {
                    const lang = e.target.value;
                    i18n.changeLanguage(lang);
                    document.dir = i18n.dir(lang);
                  }}
                  className="bg-slate-100 border-none text-text-secondary text-sm font-medium rounded-lg px-3 py-2 pr-8 focus:ring-2 focus:ring-accent/20 outline-none"
                >
                  {[
                    { code: 'en', label: 'English' },
                    { code: 'zh', label: '中文' },
                    { code: 'es', label: 'Español' },
                    { code: 'sv', label: 'Svenska' },
                    { code: 'fa', label: 'فارسی' },
                    { code: 'ar', label: 'العربية' },
                    { code: 'tr', label: 'Türkçe' },
                    { code: 'de', label: 'Deutsch' },
                    { code: 'fr', label: 'Français' },
                    { code: 'uk', label: 'Українська' },
                    { code: 'it', label: 'Italiano' },
                    { code: 'hu', label: 'Magyar' },
                    { code: 'ru', label: 'Русский' },
                    { code: 'pt', label: 'Português' }
                  ].map(lang => (
                    <option key={lang.code} value={lang.code}>{lang.label}</option>
                  ))}
                </select>
              </SettingRow>
              <SettingRow
                label={t('settings.first_day_of_week')}
                desc={t('settings.first_day_of_week_desc')}
                icon={<Icons.Calendar />}
                last
              >
                <div className="flex flex-col items-end gap-1">
                  <select
                    aria-label={t('settings.first_day_of_week')}
                    value={effectiveFirstDayOfWeek}
                    onChange={(e) => onUpdate({
                      ...settings,
                      firstDayOfWeek: e.target.value as FirstDayOfWeek
                    })}
                    className="bg-slate-100 border-none text-text-secondary text-sm font-medium rounded-lg px-3 py-2 pr-8 focus:ring-2 focus:ring-accent/20 outline-none"
                  >
                    {FIRST_DAY_OPTIONS.map(day => (
                      <option key={day} value={day}>{t(`settings.week_start_${day}`)}</option>
                    ))}
                  </select>
                  {settings.firstDayOfWeek && (
                    <button
                      type="button"
                      onClick={() => onUpdate({ ...settings, firstDayOfWeek: undefined })}
                      className="text-[9px] font-bold uppercase tracking-wider text-[#7598a0] hover:text-[#5d7f87] transition-colors"
                    >
                      {t('settings.use_language_default')}
                    </button>
                  )}
                </div>
              </SettingRow>
            </SettingCard>
          </section>

          {/* Clinical Export Button (standalone) */}
          <button
            onClick={() => setShowPrivacyWarning(true)}
            className="w-full flex items-center justify-between p-5 bg-[#F0F2F5] rounded-2xl group active:scale-[0.98] transition-all"
            style={{
              boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.4), -8px -8px 16px rgba(255, 255, 255, 0.8)'
            }}
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shadow-sm">
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /><path d="M16 13H8" /><path d="M16 17H8" /><path d="M10 9H8" /></svg>
              </div>
              <div className="text-start">
                <span className="block text-[14px] font-semibold text-slate-700 truncate">{t('settings.export_doctor_title')}</span>
                <span className="block text-xs font-medium text-slate-400 mt-0.5">{t('settings.export_doctor_desc')}</span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-full bg-slate-200/50 flex items-center justify-center text-slate-400 group-hover:text-[#7598a0] group-hover:bg-white transition-all rtl:rotate-180">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="M12 5l7 7-7 7" /></svg>
            </div>
          </button>

          {/* 3. Appearance */}
          <section>
            <SettingCard title={t('settings.dark_neumorphism')}>
              <SettingRow
                label={t('settings.dark_neumorphism')}
                icon={<Icons.Moon />}
                last
              >
                <Toggle label={t('settings.dark_neumorphism')} active={!!settings.darkNeumorphism} onClick={() => onUpdate({ ...settings, darkNeumorphism: !settings.darkNeumorphism })} />
              </SettingRow>
            </SettingCard>
          </section>

          {/* 3.5 Privacy — Discrete Mode */}
          <section>
            <SettingCard title={t('settings.discrete_mode')}>
              <SettingRow
                label={t('settings.discrete_mode')}
                desc={t('settings.discrete_mode_full_desc')}
                icon={<Icons.Eye />}
                last
              >
                <Toggle label={t('settings.discrete_mode')} active={settings.discreteMode} onClick={() => onUpdate({ ...settings, discreteMode: !settings.discreteMode })} />
              </SettingRow>
            </SettingCard>
          </section>

          {/* 4. PIN Lock */}
          <section>
            <SettingCard title={t('settings.pin_lock')}>
              <SettingRow
                label={t('settings.pin_lock')}
                desc={hasPin(settings) ? t('settings.pin_active') : t('settings.pin_disabled_desc')}
                icon={<Icons.Lock />}
                onClick={hasPin(settings) ? undefined : () => setPinExpanded(!pinExpanded)}
                last={!pinExpanded || hasPin(settings)}
                mergeWithNext={!hasPin(settings) && pinExpanded}
                rightElement={
                  hasPin(settings) ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmRemovePin(true);
                      }}
                      className="text-xs font-semibold text-rose-500 hover:text-rose-600 px-3 py-1.5 bg-rose-50 rounded-lg"
                    >
                      {t('settings.remove_pin')}
                    </button>
                  ) : (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={`text-slate-400 transition-transform duration-200 ${pinExpanded ? 'rotate-180' : ''}`}
                    >
                      <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                  )
                }
              />

              {/* Lock timeout selector — only when PIN is active */}
              {hasPin(settings) && (
                <SettingRow
                  label={t('settings.lock_after')}
                  desc={t('settings.lock_after_desc')}
                  icon={<Icons.Pause />}
                  last
                  rightElement={
                    <div className="flex gap-1.5">
                      {([30, 120, 0] as const).map((val) => {
                        const labels: Record<number, string> = { 30: t('settings.lock_30s'), 120: t('settings.lock_2min'), 0: t('settings.lock_immediate') };
                        const active = (settings.lockTimeout ?? 120) === val;
                        return (
                          <button
                            key={val}
                            onClick={(e) => { e.stopPropagation(); onUpdate({ ...settings, lockTimeout: val }); }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${active ? 'bg-[#7598a0] text-white' : 'bg-slate-100 text-slate-500'}`}
                          >
                            {labels[val]}
                          </button>
                        );
                      })}
                    </div>
                  }
                />
              )}

              {/* Expandable PIN setup form */}
              {!hasPin(settings) && pinExpanded && (
                <div className="pin-setup-panel px-5 pb-5 space-y-3">
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={PIN_MAX_LENGTH}
                    placeholder={t('settings.enter_pin')}
                    value={pinInput}
                    onChange={(e) => { setPinInput(normalizePinInput(e.target.value)); setPinMismatch(false); setPinInvalid(false); }}
                    className="pin-setup-input w-full bg-white border border-slate-300 rounded-xl px-4 py-3 text-sm focus:border-[#7598a0] focus:ring-1 focus:ring-[#7598a0] outline-none transition-all placeholder:text-slate-400"
                    autoComplete="off"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={PIN_MAX_LENGTH}
                    placeholder={t('settings.repeat_pin')}
                    value={pinConfirm}
                    onChange={(e) => { setPinConfirm(normalizePinInput(e.target.value)); setPinMismatch(false); setPinInvalid(false); }}
                    className={`pin-setup-input w-full bg-white border rounded-xl px-4 py-3 text-sm focus:ring-1 focus:ring-[#7598a0] outline-none transition-all placeholder:text-slate-400 ${pinMismatch ? 'border-rose-400 focus:border-rose-400' : 'border-slate-300 focus:border-[#7598a0]'}`}
                    autoComplete="off"
                  />
                  {pinMismatch && (
                    <p className="pin-setup-error text-xs text-rose-600 text-center">{t('settings.pins_dont_match')}</p>
                  )}
                  {pinInvalid && (
                    <p role="alert" className="pin-setup-error text-xs text-rose-600 text-center">{t('settings.pin_error')}</p>
                  )}
                  <button
                    onClick={async () => {
                      if (!pinEntryReady) {
                        setPinInvalid(true);
                        return;
                      }
                      if (pinInput !== pinConfirm) {
                        setPinMismatch(true);
                        return;
                      }
                      try {
                        const { hash, salt } = await hashPin(pinInput);
                        onUpdate({ ...settings, pinHash: hash, pinSalt: salt, pin: undefined });
                        setPinInput('');
                        setPinConfirm('');
                        setPinMismatch(false);
                        setPinInvalid(false);
                        setPinExpanded(false);
                      } catch (e) {
                        Logger.error('Failed to hash PIN', e);
                        setPinInvalid(true);
                      }
                    }}
                    className={`pin-setup-button w-full py-3 rounded-xl font-bold text-sm transition-all transform active:scale-[0.98] ${pinEntryReady && pinInput === pinConfirm
                      ? 'bg-[#7598a0] text-white shadow-md shadow-[#7598a0]/20'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                  >
                    {t('settings.enable_pin')}
                  </button>
                  <p className="pin-setup-helper text-[10px] text-center text-slate-400 px-4">
                    {t('settings.pin_security_desc')}
                  </p>
                  <p className="pin-setup-helper text-[11px] leading-relaxed text-center text-slate-500 px-4">
                    {t('settings.pin_not_backup_note')}
                  </p>
                </div>
              )}
            </SettingCard>
          </section>

          {/* 5. Data Management */}
          <section>
            <SettingCard title={t('settings.data_management')}>
              <SettingRow
                label={t('settings.data_management')}
                desc={t('settings.data_mgmt_desc')}
                icon={<Icons.Database />}
                onClick={() => onSubViewChange('data_management')}
                last
              />
            </SettingCard>
          </section>

          {/* 6. Feedback */}
          <section>
            <FeedbackCard desc={t('settings.feedback_desc')} />
          </section>

          {/* 7. Star the repo */}
          <section>
            <div
              className="bg-[#F0F2F5] rounded-2xl p-5 text-center"
              style={{ boxShadow: '6px 6px 12px rgba(163, 177, 198, 0.4), -6px -6px 12px rgba(255, 255, 255, 0.8)' }}
            >
              <div
                className="w-10 h-10 rounded-full bg-[#F0F2F5] flex items-center justify-center text-amber-400 mx-auto mb-3"
                style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.3), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                  <path fillRule="evenodd" d="M10.868 2.884c-.321-.772-1.415-.772-1.736 0l-1.83 4.401-4.753.381c-.833.067-1.171 1.107-.536 1.651l3.62 3.102-1.106 4.637c-.194.813.691 1.456 1.405 1.02L10 15.591l4.069 2.485c.713.436 1.598-.207 1.404-1.02l-1.106-4.637 3.62-3.102c.635-.544.297-1.584-.536-1.65l-4.752-.382-1.831-4.401z" clipRule="evenodd" />
                </svg>
              </div>

              <h3 className="text-sm font-bold text-slate-700 mb-1">{t('settings.star_repo_title', 'Star Mooneva on GitHub')}</h3>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                {t('settings.star_repo_desc', 'Mooneva is open source. A star costs you nothing and helps other people find a tracker that keeps their data on their own phone.')}
              </p>

              <button
                type="button"
                onClick={() => {
                  // '_system' hands the URL to the OS browser, the same route the store link
                  // uses. The app itself holds no INTERNET permission and makes no request.
                  window.open('https://github.com/aradar46/Mooneva-Cycle-Private-Period-Tracker', '_system');
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#24292f] text-white font-bold text-xs active:scale-[0.98] transition-transform"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="w-4 h-4" aria-hidden="true">
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                </svg>
                {t('settings.star_repo_button', 'Open GitHub')}
              </button>
            </div>
          </section>

          {/* 8. Footer */}
          <div className="text-center pt-8 pb-12 space-y-4">
            <p className="text-[10px] text-slate-400 font-medium">v{version}</p>
          </div>
        </div>
      </div>

      {/* PRIVACY WARNING MODAL */}
      {showPrivacyWarning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div role="dialog" aria-modal="true" aria-labelledby="privacy-warning-title" className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl scale-100 animate-scale-in">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center text-rose-500 mx-auto mb-4">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
            </div>
            <h3 id="privacy-warning-title" className="text-xl font-bold text-center text-slate-800 mb-2">{t('settings.medical_privacy_warning')}</h3>
            <p className="text-sm text-slate-500 text-center leading-relaxed mb-6">
              {t('settings.medical_privacy_desc')}
            </p>
            <div className="space-y-3">
              <button
                onClick={() => { setShowPrivacyWarning(false); setViewReport(true); }}
                className="w-full py-3 bg-[#7598a0] text-white rounded-xl font-bold text-sm shadow-lg shadow-[#7598a0]/20 hover:bg-[#66868d] transition-all"
              >
                {t('settings.generate_private_report')}
              </button>
              <button
                onClick={() => setShowPrivacyWarning(false)}
                className="w-full py-3 text-slate-500 font-bold text-sm hover:bg-slate-50 rounded-xl transition-all"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MEMBER GIFT MODAL */}
      {showGiftModal && createPortal(
        <>
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 animate-fade-in"
            onClick={() => setShowGiftModal(false)}
          />
          <div role="dialog" aria-modal="true" aria-labelledby="gift-modal-title" className="fixed inset-x-4 top-1/2 -translate-y-1/2 max-w-sm mx-auto bg-white rounded-3xl p-6 z-50 shadow-2xl animate-scale-up border border-slate-100">
            <div className="text-center space-y-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>
              </div>

              <div className="space-y-1">
                <h3 id="gift-modal-title" className="text-lg font-bold text-slate-800 tracking-tight">
                  {t('branding.gift_modal_title', 'Sustainable Period Care')}
                </h3>
                <span className="inline-block text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/60 shadow-xs">
                  {t('branding.gift_modal_badge', '25% App Community Voucher')}
                </span>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed text-center px-1">
                {t('branding.gift_modal_desc', "From tracking your rhythm to caring for your body. Experience Mooneva's sustainable, body-kind period care products with an exclusive 25% gift for our app community.")}
              </p>

              {/* Copy Coupon Box */}
              <div className="p-3.5 bg-[#F0F2F5] rounded-2xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-black tracking-wider text-slate-800 select-all pl-1">
                    MOONEVAAPP25
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCoupon}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200/80 shadow-xs text-xs font-bold text-slate-700 hover:text-emerald-600 transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCoupon ? (
                      <>
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-600"><polyline points="20 6 9 17 4 12"></polyline></svg>
                        <span className="text-emerald-600 font-bold">{t('common.copied', 'Copied!')}</span>
                      </>
                    ) : (
                      <>
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        <span>{t('common.copy', 'Copy')}</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 pt-0.5">
                  <span className="text-sm">🇪🇺</span>
                  <span>{t('branding.eu_shipping_only', 'Physical products • EU shipping only')}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 space-y-2">
                <a
                  href="https://mooneva.se"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    window.open('https://mooneva.se', '_system');
                  }}
                  className="w-full py-3.5 rounded-2xl font-bold text-sm shadow-md shadow-[#7598a0]/25 transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer !text-white"
                  style={{ backgroundColor: '#7598a0', color: '#ffffff' }}
                >
                  <span className="font-bold text-sm text-white" style={{ color: '#ffffff' }}>
                    {t('branding.visit_store', 'Explore Mooneva Store')}
                  </span>
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#ffffff' }}>
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                    <polyline points="15 3 21 3 21 9"></polyline>
                    <line x1="10" y1="14" x2="21" y2="3"></line>
                  </svg>
                </a>

                <button
                  type="button"
                  onClick={() => setShowGiftModal(false)}
                  className="w-full py-2 text-slate-400 font-bold text-xs tracking-wide hover:text-slate-600 transition-colors cursor-pointer"
                >
                  {t('common.close', 'Close')}
                </button>
              </div>
            </div>
          </div>
        </>,
        document.body
      )}

      {confirmRemovePin && (
        <RemovePinDialog
          settings={settings}
          onCancel={() => setConfirmRemovePin(false)}
          onRemoved={() => {
            setConfirmRemovePin(false);
            onUpdate({ ...settings, pin: undefined, pinHash: undefined, pinSalt: undefined });
          }}
        />
      )}

      {/* RENDER REPORT VIEW */}
      {viewReport && <ClinicalReportView onClose={() => setViewReport(false)} />}

    </div>
  );
};

export default Settings;
