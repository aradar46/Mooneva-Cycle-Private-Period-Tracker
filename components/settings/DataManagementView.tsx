import React, { useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AppSettings, BackupData } from '../../types';
import { ConfirmDialog, Dialog, DialogButton, NoticeDialog } from '../Dialog';
import { shareOrDownloadBackup, loadData, wipeAllData, saveData, generateBackup, restoreBackup, loadPeriods, savePeriods, parseExternalImport, identifyDataFile, MAX_IMPORT_FILE_SIZE_BYTES, mergeRestoredSettings, saveSettings, loadSettings, writeAutoBackupPassword, clearAutoBackupPassword } from '../../services/logic';
import { cancelLabReminder, loadLabForBackup, saveLabFromBackup } from '../../services/lab';
import Logger from '../../services/logger';
import { addDays, parseLocalDate, toLocalISOString } from '../../utils/dateUtils';
import { useDisplayFormat } from '../../services/displayFormat';
import { PICKER_SESSION_KEY } from '../../hooks/useAutoLock';
import { pushBackInterceptor } from '../../hooks/useAppNavigation';
import { BackupChoiceScreen, HomeScreen, ImportIntro, NewPhoneScreen, RestoreIntro, parentScreen, screenTitleKey, type DataScreen } from './DataManagementScreens';
import { reloadBackToDataManagement } from '../../utils/returnAfterReload';
import { useMooneva } from '../../contexts/MoonevaContext';
import { DatePicker } from '../DatePicker';
import { lastBackupAt } from '../../utils/backupStatus';
import { AUTO_BACKUP_PREFIX } from '../../services/logic/autoBackup';
import { hasExistingData, planImport, type ImportMode } from '../../utils/importPlan';
import type { ExternalImportResult } from '../../services/logic/importers';

/**
 * Puts `name` inside `text` in its own left-to-right span drawn with Latin digits. The file
 * name has real 0-9 digits, but the Persian font paints them as Persian ones, so the name on
 * screen would not match the file. Works for any language and needs no change to the strings.
 */
const withLatinFileName = (text: string, name: string): React.ReactNode =>
    text.split(name).flatMap((part, i, parts) => (i < parts.length - 1
        ? [part, <bdi key={i} dir="ltr" className="latin-digits">{name}</bdi>]
        : [part]));

/** Each app's own name, for the texts; the source ids are lower-case or shortened. */
const IMPORT_APP_NAMES: Record<ExternalImportResult['source'], string> = {
    flo: 'Flo', clue: 'Clue', drip: 'drip', SimpleInnovation: 'SimpleInnovation Period Tracker',
};

/** The live app state, or undefined when this view renders outside the provider. */
const useLiveState = () => {
    try { return useMooneva(); } catch { return undefined; }
};

interface DataManagementViewProps {
    settings: AppSettings;
    onUpdate: (s: AppSettings) => void;
    onBack: () => void;
    /** Shared with the calendar header's shortcut, so there is one "back up now" in the app. */
    runBackupNow: () => Promise<'written' | 'skipped' | 'failed'>;
    /** Open on this path instead of the first question (onboarding, the calendar's backup shortcut). */
    start?: DataScreen;
}

const DataManagementView: React.FC<DataManagementViewProps> = ({ settings, onUpdate, onBack, runBackupNow, start }) => {
    const { t } = useTranslation();
    const fmt = useDisplayFormat();
    // Live in-memory data, so an edit made under a second ago is in the export. Without a provider
    // (or while loading, or after a failed load) the data comes from disk instead.
    const live = useLiveState();
    const [screen, setScreen] = useState<DataScreen>(start ?? 'home');
    const parent = parentScreen(screen);
    // Android's back walks the wizard back one screen, like the arrow, before it leaves Data Management.
    useEffect(() => (parent ? pushBackInterceptor(() => setScreen(parent)) : undefined), [parent]);
    const autoBackupOn = !!settings.autoBackupEnabled && !!settings.autoBackupTarget;
    const lastBackup = lastBackupAt(settings);
    const lastBackupText = lastBackup === undefined
        ? t('settings.last_backup_never')
        : t('settings.last_backup_status', { date: fmt.dayMonthYear(new Date(lastBackup)) });
    const [backupPassword, setBackupPassword] = useState('');
    const [backupPasswordConfirm, setBackupPasswordConfirm] = useState('');
    const [backupMismatch, setBackupMismatch] = useState(false);
    const [backupPasswordMissing, setBackupPasswordMissing] = useState(false);

    // Off until the person turns it on: a password is their choice, not the app's recommendation (owner).
    const [isBackupEncrypted, setIsBackupEncrypted] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);

    // Restore: an encrypted file waits here for its password, then a readable backup waits for the
    // user's go-ahead. `notice` is the one message box for results and errors.
    const [passwordFile, setPasswordFile] = useState<File | null>(null);
    const [restorePassword, setRestorePassword] = useState('');
    const [restorePasswordWrong, setRestorePasswordWrong] = useState(false);
    const [pendingRestore, setPendingRestore] = useState<BackupData | null>(null);
    const [notice, setNotice] = useState<{ title: string; message: React.ReactNode; onClose?: () => void } | null>(null);
    // The share sheet can stay open a long time; the export then adds its one field to the settings as they are now, not as they were when it opened.
    const latestSettings = useRef(settings);
    latestSettings.current = settings;
    // A file picked under the wrong path waits here while the user is asked to take the right one.
    const [wrongPath, setWrongPath] = useState<{ file: File; to: 'restore' } | { file: File; to: 'import'; app: string } | null>(null);
    // Import from another app: the parsed file waits here for the user's go-ahead.
    const [showUnarchiveConfirm, setShowUnarchiveConfirm] = useState(false);
    // `step` is where the user is: choosing Add or Replace (only when Mooneva already has data), or confirming one of them.
    const [pendingImport, setPendingImport] = useState<{
        parsed: NonNullable<ReturnType<typeof parseExternalImport>>;
        existingLogs: Awaited<ReturnType<typeof loadData>>;
        existingPeriods: Awaited<ReturnType<typeof loadPeriods>>;
        step: 'choose' | ImportMode;
    } | null>(null);

    // Confirmation states
    const [showWipeConfirm, setShowWipeConfirm] = useState(false);
    const [archiveDate, setArchiveDate] = useState(settings.historyArchivedDate ?? toLocalISOString(new Date()));

    // Automatic backup setup
    const [autoBackupPassword, setAutoBackupPassword] = useState('');
    const [autoBackupPasswordConfirm, setAutoBackupPasswordConfirm] = useState('');
    const [autoBackupMismatch, setAutoBackupMismatch] = useState(false);
    const [showAutoBackupSetup, setShowAutoBackupSetup] = useState(false);
    // Off until the person turns it on, like the one-file backup: their choice (owner).
    const [autoBackupWithPassword, setAutoBackupWithPassword] = useState(false);
    const [autoBackupSetupError, setAutoBackupSetupError] = useState('');

    // Backups otherwise only run when the app is backgrounded, so there is no way to
    // confirm the feature works or to recover a skipped day. force=true bypasses the
    // once-a-day and nothing-changed gates; failures land in the existing error banner.
    // One implementation, shared with the calendar header's shortcut. See
    // MoonevaContext.runBackupNow for where it reads the datasets from.
    const handleBackupNow = async () => {
        setIsProcessing(true);
        setAutoBackupSetupError('');
        try {
            if (await runBackupNow() === 'failed') setAutoBackupSetupError(t('errors.backup_error'));
        } catch (e) {
            Logger.error('Manual auto-backup run failed', e);
            setAutoBackupSetupError(t('errors.backup_error'));
        } finally { setIsProcessing(false); }
    };

    const handleAutoBackupToggle = async () => {
        if (settings.autoBackupEnabled) {
            // Turning off must leave nothing behind: no stored password, no
            // lingering folder grant.
            await clearAutoBackupPassword().catch(err => Logger.warn('Failed to clear the backup password', err));
            if (settings.autoBackupTarget) {
                const { BackupFolder } = await import('../../services/autoBackup');
                await BackupFolder.releaseFolder({ target: settings.autoBackupTarget })
                    .catch(err => Logger.warn('Failed to release the backup folder', err));
            }
            onUpdate({
                ...settings,
                autoBackupEnabled: false,
                autoBackupEncrypted: undefined,
                autoBackupTarget: undefined,
                autoBackupTargetLabel: undefined,
                autoBackupLastRunAt: undefined,
                autoBackupLastFingerprint: undefined,
                autoBackupLastError: undefined,
            });
            return;
        }

        setAutoBackupSetupError('');
        setAutoBackupPassword('');
        setAutoBackupPasswordConfirm('');
        setAutoBackupMismatch(false);
        setAutoBackupWithPassword(false);
        setShowAutoBackupSetup(true);
    };

    const handleAutoBackupConfirm = async () => {
        if (autoBackupWithPassword && autoBackupPassword.trim().length === 0) {
            setAutoBackupSetupError(t('errors.backup_password'));
            return;
        }

        // The password goes straight into the Keystore and is never displayed again,
        // so a typo here would encrypt every later backup with a string the user does
        // not know, and they would only find out on the day they need to restore.
        if (autoBackupWithPassword && autoBackupPassword !== autoBackupPasswordConfirm) {
            setAutoBackupMismatch(true);
            return;
        }

        setIsProcessing(true);
        setAutoBackupSetupError('');
        let passwordStored = false;
        try {
            // Store the password first: if the Keystore will not hold it, the
            // feature must not switch on at all. Without one, no password is kept.
            if (autoBackupWithPassword) {
                await writeAutoBackupPassword(autoBackupPassword);
                passwordStored = true;
            }

            const { BackupFolder } = await import('../../services/autoBackup');
            sessionStorage.setItem(PICKER_SESSION_KEY, String(Date.now()));
            const picked = await BackupFolder.pickFolder();

            if (picked.cancelled || !picked.target) {
                await clearAutoBackupPassword().catch(() => {});
                passwordStored = false;
                return;
            }

            onUpdate({
                ...settings,
                autoBackupEnabled: true,
                autoBackupEncrypted: autoBackupWithPassword,
                autoBackupTarget: picked.target,
                autoBackupTargetLabel: picked.label || '',
                autoBackupLastRunAt: undefined,
                autoBackupLastFingerprint: undefined,
                autoBackupLastError: undefined,
            });
            setShowAutoBackupSetup(false);
            setAutoBackupPassword('');
            setAutoBackupPasswordConfirm('');
            passwordStored = false;
        } catch (e) {
            Logger.error('Failed to enable automatic backup', e);
            setAutoBackupSetupError(e instanceof Error ? e.message : String(e));
            // Choosing the folder failed after the password was written. Leaving it
            // behind would strand a secret with the feature off and no way to remove it.
            if (passwordStored) await clearAutoBackupPassword().catch(() => {});
        } finally {
            setIsProcessing(false);
        }
    };

    const fileInputRef = useRef<HTMLInputElement>(null);
    const appImportInputRef = useRef<HTMLInputElement>(null);

    const triggerFileInput = (ref: React.RefObject<HTMLInputElement | null>) => {
        sessionStorage.setItem(PICKER_SESSION_KEY, String(Date.now()));
        ref.current?.click();
    };

    const handleBackup = async () => {
        if (isBackupEncrypted && backupPassword.trim().length === 0) {
            setBackupPasswordMissing(true);
            return;
        }

        // Same reason as the auto-backup form: nothing can open the file afterwards
        // without this exact string, and a typo only surfaces on the day it is needed.
        if (isBackupEncrypted && backupPassword !== backupPasswordConfirm) {
            setBackupMismatch(true);
            return;
        }

        setIsProcessing(true);
        try {
            const useLive = !!live && !live.isLoading && !live.loadError;
            const allData = useLive ? live.logs : await loadData();
            const allPeriods = useLive ? live.periods : await loadPeriods();
            const lab = await loadLabForBackup();

            const { blob, filename } = await generateBackup(
                { data: allData, settings, timestamp: new Date().toISOString(), periods: allPeriods, ...(lab !== undefined && { lab }) },
                isBackupEncrypted ? backupPassword : undefined
            );
            const savedAs = `${filename.split('.')[0]}-${toLocalISOString(new Date())}.${filename.split('.')[1]}`;
            const how = await shareOrDownloadBackup(blob, savedAs);
            if (how === 'cancelled') {
                // Nothing was kept by us. Keep the password boxes so a second try is one tap.
                setNotice({ title: t('settings.export_cancelled_title'), message: t('settings.export_cancelled') });
                return;
            }
            // Device-local bookkeeping for the "Last backup" line and the home banner; it never goes into a backup file.
            onUpdate({ ...latestSettings.current, lastManualBackupAt: Date.now() });
            setBackupPassword('');
            setBackupPasswordConfirm('');
            // We only know how the file left, not where it ended up: the share sheet does not tell us.
            setNotice({
                title: t('settings.export_done_title'),
                message: (
                    <>
                        <p>{withLatinFileName(t(how === 'downloaded' ? 'settings.export_done_downloaded' : 'settings.export_done_shared', { name: savedAs }), savedAs)}</p>
                        {isBackupEncrypted && <p>{t('settings.export_done_password')}</p>}
                    </>
                ),
            });
        } catch (e) {
            setNotice({ title: t('settings.export_failed_title'), message: t('errors.backup_error') });
            Logger.error("Backup failed:", e);
        } finally { setIsProcessing(false); }
    };

    /** Opens the backup form, for "save a copy of my current data first". */
    const goToBackupForm = () => setScreen('backup_file');

    const showRestoreError = (err: unknown) => {
        const code = (err as { code?: string }).code;
        // Translated here from the error code; the error's own text is English and only for logs.
        const message = code === 'unsupported_version' ? t('settings.restore_error_version')
            : code === 'too_large' ? t('errors.import_too_large')
                : code === 'wrong_password' ? t('errors.decryption_failed')
                    : t('settings.invalid_backup');
        setNotice({ title: t('settings.restore_failed_title'), message });
    };

    /** Reads the picked file. Plain and encrypted are told apart by the file itself; only an encrypted one asks for a password. */
    const readBackupFile = async (file: File, password?: string) => {
        setIsProcessing(true);
        try {
            const restored = await restoreBackup(file, password);
            // Check every part before writing any of it, so a bad file leaves nothing half-written.
            if (restored.periods !== undefined && !Array.isArray(restored.periods)) {
                setPasswordFile(null);
                setNotice({ title: t('settings.restore_failed_title'), message: t('settings.invalid_backup') });
                return;
            }
            setPasswordFile(null);
            setRestorePassword('');
            setPendingRestore(restored);
        } catch (err) {
            const code = (err as { code?: string }).code;
            const found = code === 'not_backup' && password === undefined ? await identifyDataFile(file) : undefined;
            if (found?.kind === 'other_app') {
                setPasswordFile(null);
                setWrongPath({ file, to: 'import', app: IMPORT_APP_NAMES[found.source] });
            } else if (code === 'password_needed') {
                setRestorePassword('');
                setRestorePasswordWrong(false);
                setPasswordFile(file);
            } else if (code === 'wrong_password' && password !== undefined) {
                // Stay in the password box so the user can correct a typo without picking the file again.
                setRestorePasswordWrong(true);
            } else {
                setPasswordFile(null);
                setRestorePassword('');
                showRestoreError(err);
                if (code === undefined) Logger.error('Restore failed:', err);
            }
        } finally { setIsProcessing(false); }
    };

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        sessionStorage.removeItem(PICKER_SESSION_KEY);
        const file = e.target.files?.[0];
        // Cleared now so picking the same file again still fires a change.
        e.target.value = '';
        if (!file) return;
        await readBackupFile(file);
    };

    const backupDateText = (restored: BackupData): string | undefined => {
        const when = Date.parse(restored.timestamp);
        return Number.isNaN(when) ? undefined : fmt.dayMonthYear(new Date(when));
    };

    /** What is in the backup, for the confirm box. Periods are absent in old-format backups. */
    const describeBackup = (restored: BackupData) => {
        const periods = Array.isArray(restored.periods) ? restored.periods : undefined;
        let range: { from: string; to: string } | undefined;
        if (periods && periods.length > 0) {
            const starts = periods.map(p => p.startDate).sort();
            const ends = periods.map(p => addDays(p.startDate, Math.max(p.days, 1) - 1)).sort();
            const from = fmt.dayMonthYear(parseLocalDate(starts[0]));
            const to = fmt.dayMonthYear(parseLocalDate(ends[ends.length - 1]));
            if (from && to) range = { from, to };
        }
        return { periods: periods?.length, range, days: Object.keys(restored.data).length };
    };

    const applyRestore = async (restored: BackupData) => {
        setPendingRestore(null);
        setIsProcessing(true);
        try {
            const mergedSettings = mergeRestoredSettings(restored.settings, settings);
            await saveData(restored.data);
            // A backup always fully replaces periods (including a legitimate empty list);
            // only a genuinely absent field (old-format backup) leaves existing periods alone.
            if (Array.isArray(restored.periods)) {
                await savePeriods(restored.periods);
            }
            // A backup without Lab data leaves the current Lab data alone. Lab comes after the
            // core data, so a failed core write never leaves new Lab data beside old core data;
            // an invalid Lab part writes nothing and the user is told.
            let labKept = false;
            if (restored.lab !== undefined) {
                try {
                    labKept = !(await saveLabFromBackup(restored.lab));
                } catch (e) {
                    Logger.error('Lab restore failed:', e);
                    labKept = true;
                }
            }
            // A restored file may switch Lab off or change Lab data. Drop the pending Lab reminder;
            // after the reload the app-level effect schedules it again if Lab is on.
            await cancelLabReminder();
            await saveSettings(mergedSettings);
            // The backup may hold only some settings or old-format ones. Read them back so the app
            // runs with the defaults and migrations it would get after the reload (BUG-G).
            onUpdate(await loadSettings());

            const date = backupDateText(restored);
            const periodCount = Array.isArray(restored.periods) ? restored.periods.length : undefined;
            const summary = periodCount === undefined ? t('settings.restore_done_plain')
                : date ? t('settings.restore_done', { count: periodCount, date })
                    : t('settings.restore_done_nodate', { count: periodCount });
            setNotice({
                title: t('settings.restore_done_title'),
                message: (
                    <>
                        <p>{summary}</p>
                        {labKept && <p>{t('settings.import_lab_kept')}</p>}
                    </>
                ),
                // The app reloads on close, so every screen reads the restored data, and comes back to this screen.
                onClose: reloadBackToDataManagement,
            });
        } catch (err) {
            Logger.error('Restore failed:', err);
            setNotice({ title: t('settings.restore_failed_title'), message: t('settings.invalid_backup') });
        } finally { setIsProcessing(false); }
    };

    const showImportError = (message: string) => setNotice({ title: t('settings.import_failed_title'), message });

    const handleAppImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        sessionStorage.removeItem(PICKER_SESSION_KEY);
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        await prepareAppImport(file);
    };

    const prepareAppImport = async (file: File) => {
        if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
            showImportError(t('errors.import_too_large', {
                defaultValue: 'That file is too large to import (max 50MB).'
            }));
            return;
        }

        setIsProcessing(true);
        try {
            let parsed: ReturnType<typeof parseExternalImport> = null;
            try { parsed = parseExternalImport(await file.text()); } catch (err) { Logger.warn('Could not read the import file', err); }
            if (!parsed) {
                if ((await identifyDataFile(file)).kind === 'mooneva') setWrongPath({ file, to: 'restore' });
                else showImportError(t('settings.import_unrecognized'));
                return;
            }
            const existingLogs = await loadData();
            const existingPeriods = await loadPeriods();
            // An empty Mooneva has nothing to add to or replace, so it goes straight to the confirm.
            setPendingImport({ parsed, existingLogs, existingPeriods, step: hasExistingData(existingLogs, existingPeriods) ? 'choose' : 'add' });
        } catch (err) {
            showImportError(t('settings.import_failed_message'));
            Logger.error('Could not prepare the import:', err);
        } finally {
            setIsProcessing(false);
        }
    };

    const applyAppImport = async (parsed: NonNullable<ReturnType<typeof parseExternalImport>>, mode: ImportMode) => {
        setPendingImport(null);
        setIsProcessing(true);
        try {
            const existingLogs = await loadData();
            const existingPeriods = await loadPeriods();
            const plan = planImport(parsed, existingLogs, existingPeriods, mode);
            if (mode === 'replace') {
                // Only periods and day logs are replaced. Settings, PIN and Lab data are not touched.
                await saveData(plan.logs);
                await savePeriods(plan.periods);
            } else {
                await saveData({ ...existingLogs, ...plan.logs });
                await savePeriods([...existingPeriods, ...plan.periods]);
            }
            setNotice({
                title: t('settings.import_done_title'),
                message: (
                    <>
                        <p>{t('settings.import_done_periods', { n: plan.periods.length })}</p>
                        <p>{t('settings.import_done_days', { n: Object.keys(plan.logs).length })}</p>
                        {plan.skippedPeriods > 0 && <p data-testid="import-skipped">{t('settings.import_done_skipped', { count: plan.skippedPeriods })}</p>}
                        {mode === 'replace' && <p>{t('settings.import_done_replaced')}</p>}
                    </>
                ),
                // The app reloads on close, so every screen reads the imported data, and comes back to this screen.
                onClose: reloadBackToDataManagement,
            });
        } catch (err) {
            showImportError(t('settings.import_failed_message'));
            Logger.error('App import failed:', err);
        } finally {
            setIsProcessing(false);
        }
    };

    const handleDeleteAll = async () => {
        setShowWipeConfirm(false);
        setIsProcessing(true);
        try {
            // No reload here: the user is told first, and the reload happens when they close the message.
            await wipeAllData({ reload: false });
            setNotice({
                title: t('settings.delete_all_done_title'),
                message: t('settings.delete_all_done'),
                onClose: () => window.location.reload(),
            });
        } catch (err) {
            Logger.error('Delete all failed:', err);
            setNotice({ title: t('settings.delete_all_title'), message: t('settings.delete_all_failed') });
        } finally { setIsProcessing(false); }
    };

    return (
        <div className="h-full flex flex-col bg-[#F0F2F5] animate-slide-left">
            <div className="flex items-center gap-4 p-6 bg-[#F0F2F5] sticky top-0 z-10">
                <button
                    data-testid="dm-back"
                    aria-label={t('common.back')}
                    onClick={() => (parent ? setScreen(parent) : onBack())}
                    className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center transition-colors text-slate-500"
                    style={{ boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.4), -4px -4px 8px rgba(255, 255, 255, 0.8)' }}
                >
                    <span className="text-xl rtl:rotate-180">←</span>
                </button>
                <h2 data-testid="dm-title" className="text-lg font-extrabold text-slate-700 tracking-tight">{t(screenTitleKey(screen))}</h2>
            </div>

            <div className="flex-1 overflow-y-auto p-6 pb-24">
                <div className="max-w-lg mx-auto space-y-6">
                    {screen === 'home' && (
                        <HomeScreen
                            lastBackupText={lastBackupText}
                            autoBackupOn={autoBackupOn}
                            go={setScreen}
                        />
                    )}

                    {screen === 'backup' && <BackupChoiceScreen autoBackupOn={autoBackupOn} go={setScreen} />}

                    {screen === 'backup_auto' && (
                        <>
                        {/* Box 0: Automatic backup. Its own card, not a section inside the
                            manual-backup box: it is the one that keeps working without the
                            user, and it should not read as a footnote to Export. */}
                        <div className="bg-[#F0F2F5] rounded-[24px] overflow-hidden" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                            <div className="p-6">
                                {/* AUTOMATIC BACKUP SECTION */}
                                <div className="space-y-4">
                                    <div className="flex items-center gap-3">
                                        {/* Indigo, matching this section's buttons, so the automatic path
                                            reads as one block instead of blending into the manual one below. */}
                                        <div className="w-10 h-10 rounded-xl bg-[#F0F2F5] flex items-center justify-center text-indigo-500" style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.3), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}>
                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7" /><polyline points="21 3 21 9 15 9" /></svg>
                                        </div>
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-700">{t('settings.auto_backup', { defaultValue: 'Automatic backup' })}</h3>
                                            <p className="text-xs text-slate-400">{t('settings.auto_backup_subtitle', { defaultValue: 'To a folder you choose. Runs at most once a day.' })}</p>
                                        </div>
                                    </div>

                                    <div className="bg-white/50 rounded-xl p-3 border border-slate-100/50">
                                        <label className="flex items-center justify-between cursor-pointer">
                                            <span className="text-xs font-semibold text-slate-600">{t('settings.auto_backup_enable', { defaultValue: 'Back up automatically' })}</span>
                                            <div className="relative">
                                                <input
                                                    type="checkbox"
                                                    data-testid="auto-backup-toggle"
                                                    className="sr-only"
                                                    checked={settings.autoBackupEnabled ?? false}
                                                    onChange={handleAutoBackupToggle}
                                                />
                                                <div className={`w-10 h-6 rounded-full shadow-inner transition-colors duration-200 ${settings.autoBackupEnabled ? 'bg-[#7598a0]' : 'bg-slate-200'}`}></div>
                                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 ${settings.autoBackupEnabled
                                                    ? 'ltr:translate-x-5 rtl:-translate-x-5'
                                                    : 'ltr:translate-x-1 rtl:-translate-x-1'
                                                    } ltr:left-0 rtl:right-0`}></div>
                                            </div>
                                        </label>

                                        {/* The single most useful thing to know about this feature, and the
                                            least obvious: the folder can be one another app syncs off-device.
                                            Always shown, because it changes which folder you pick. */}
                                        <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400">
                                            {t('settings.auto_backup_sync_tip', {
                                                defaultValue: 'Tip: pick a folder another app keeps in sync (Drive, Dropbox, Nextcloud, iCloud, Syncthing) and your backups survive a lost or broken phone. Mooneva Cycle has no internet access of its own. With a password, each file is encrypted before it is written, so nobody can open it without that password, not even whoever stores it.',
                                            })}
                                        </p>

                                        {showAutoBackupSetup && !settings.autoBackupEnabled && (
                                            <div className="mt-3 animate-fade-in space-y-2">
                                                <label className="flex items-center justify-between cursor-pointer py-1">
                                                    <span className="text-xs font-semibold text-slate-600">{t('settings.protect_with_password')}</span>
                                                    <div className="relative">
                                                        <input
                                                            type="checkbox"
                                                            data-testid="auto-backup-encrypt-toggle"
                                                            className="sr-only"
                                                            checked={autoBackupWithPassword}
                                                            onChange={(e) => { setAutoBackupWithPassword(e.target.checked); setAutoBackupSetupError(''); setAutoBackupMismatch(false); }}
                                                        />
                                                        <div className={`w-10 h-6 rounded-full shadow-inner transition-colors duration-200 ${autoBackupWithPassword ? 'bg-[#7598a0]' : 'bg-slate-200'}`}></div>
                                                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 ${autoBackupWithPassword
                                                            ? 'ltr:translate-x-5 rtl:-translate-x-5'
                                                            : 'ltr:translate-x-1 rtl:-translate-x-1'
                                                            } ltr:left-0 rtl:right-0`}></div>
                                                    </div>
                                                </label>
                                                {autoBackupWithPassword ? (
                                                    <>
                                                    <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200/80 flex items-start gap-2">
                                                        <span className="text-amber-600 text-xs">⚠️</span>
                                                        <p className="text-[10px] text-amber-700 leading-tight">
                                                            {t('settings.auto_backup_password_warning', {
                                                                defaultValue: 'Choose a password and keep it somewhere safe. This is not your PIN. Automatic backups are encrypted with it, and without it your data cannot be recovered. There is no way to reset it.',
                                                            })}
                                                        </p>
                                                    </div>
                                                    <input
                                                        data-testid="auto-backup-password"
                                                        placeholder={t('settings.enter_password') + '...'}
                                                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2.5 text-xs outline-none focus:border-[#7598a0] focus:ring-1 focus:ring-[#7598a0]"
                                                        type="password"
                                                        value={autoBackupPassword}
                                                        onChange={(e) => { setAutoBackupPassword(e.target.value); setAutoBackupMismatch(false); }}
                                                        autoComplete="new-password"
                                                    />
                                                    <input
                                                        data-testid="auto-backup-password-confirm"
                                                        placeholder={t('settings.repeat_password')}
                                                        className={`w-full bg-white border rounded-lg px-3 py-2.5 text-xs outline-none focus:ring-1 focus:ring-[#7598a0] ${autoBackupMismatch ? 'border-rose-400 focus:border-rose-400' : 'border-slate-200 focus:border-[#7598a0]'}`}
                                                        type="password"
                                                        value={autoBackupPasswordConfirm}
                                                        onChange={(e) => { setAutoBackupPasswordConfirm(e.target.value); setAutoBackupMismatch(false); }}
                                                        autoComplete="new-password"
                                                    />
                                                    {autoBackupMismatch && (
                                                        <p data-testid="auto-backup-password-mismatch" className="text-[10px] text-rose-600 text-center">
                                                            {t('settings.passwords_dont_match')}
                                                        </p>
                                                    )}
                                                    </>
                                                ) : (
                                                    // A fact, not a warning: the password is the person's choice (owner).
                                                    <p data-testid="auto-backup-no-password-note" className="text-[10px] leading-relaxed text-slate-500 px-1">
                                                        {t('settings.backup_no_password_note')}
                                                    </p>
                                                )}
                                                <button
                                                    data-testid="auto-backup-confirm"
                                                    onClick={handleAutoBackupConfirm}
                                                    disabled={isProcessing}
                                                    className="w-full py-2.5 bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform"
                                                >
                                                    {t('settings.auto_backup_choose_folder', { defaultValue: 'Choose folder' })}
                                                </button>
                                            </div>
                                        )}

                                        {settings.autoBackupEnabled && settings.autoBackupTarget && (
                                            <div className="mt-3 space-y-1.5 animate-fade-in">
                                                <p data-testid="auto-backup-target" className="text-[10px] text-slate-500 px-1 break-all">
                                                    {t('settings.auto_backup_destination', { defaultValue: 'Folder' })}: {settings.autoBackupTargetLabel || settings.autoBackupTarget}
                                                </p>
                                                <p data-testid="auto-backup-kind" className="text-[10px] text-slate-500 px-1">
                                                    {t(settings.autoBackupEncrypted === false ? 'settings.auto_backup_kind_plain' : 'settings.auto_backup_kind_encrypted')}
                                                </p>
                                                {settings.autoBackupLastRunAt && (
                                                    <p data-testid="auto-backup-last-run" className="text-[10px] text-slate-400 px-1">
                                                        {t('settings.auto_backup_last_run', { defaultValue: 'Last backup' })}: {fmt.dateTime(new Date(settings.autoBackupLastRunAt))}
                                                    </p>
                                                )}
                                                <button
                                                    data-testid="auto-backup-run-now"
                                                    onClick={handleBackupNow}
                                                    disabled={isProcessing}
                                                    className="w-full py-2.5 bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform disabled:opacity-50"
                                                >
                                                    {t('settings.auto_backup_run_now', { defaultValue: 'Back up now' })}
                                                </button>
                                            </div>
                                        )}

                                        {/* A destination that has gone away must never keep looking healthy. */}
                                        {(autoBackupSetupError || settings.autoBackupLastError) && (
                                            <div data-testid="auto-backup-error" className="mt-3 p-2.5 bg-red-50 rounded-lg border border-red-200/80 animate-fade-in flex items-start gap-2">
                                                <span className="text-red-600 text-xs">⚠️</span>
                                                <p className="text-[10px] text-red-700 leading-tight">
                                                    {autoBackupSetupError || settings.autoBackupLastError}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                        </>
                    )}

                    {screen === 'backup_file' && (
                        <div className="bg-[#F0F2F5] rounded-[24px] overflow-hidden" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                            <div className="p-6">
                            {/* EXPORT SECTION */}
                            <div className="space-y-4">

                                {/* Encryption Toggle */}
                                <div className="bg-white/50 rounded-xl p-3 border border-slate-100/50">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-slate-600">{t('settings.protect_with_password')}</span>
                                        <div className="relative">
                                            <input
                                                type="checkbox"
                                                data-testid="backup-encrypt-toggle"
                                                className="sr-only"
                                                checked={isBackupEncrypted}
                                                onChange={(e) => setIsBackupEncrypted(e.target.checked)}
                                            />
                                            <div className={`w-10 h-6 rounded-full shadow-inner transition-colors duration-200 ${isBackupEncrypted ? 'bg-[#7598a0]' : 'bg-slate-200'}`}></div>
                                            <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 ${isBackupEncrypted
                                                ? 'ltr:translate-x-5 rtl:-translate-x-5'
                                                : 'ltr:translate-x-1 rtl:-translate-x-1'
                                                } ltr:left-0 rtl:right-0`}></div>
                                        </div>
                                    </label>

                                    {isBackupEncrypted ? (
                                        <div className="mt-3 animate-fade-in">
                                            <input
                                                data-testid="backup-password"
                                                placeholder={t('settings.enter_password') + '...'}
                                                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2.5 text-xs outline-none focus:border-[#7598a0] focus:ring-1 focus:ring-[#7598a0]"
                                                type="password"
                                                value={backupPassword}
                                                onChange={(e) => { setBackupPassword(e.target.value); setBackupMismatch(false); setBackupPasswordMissing(false); }}
                                                autoComplete="new-password"
                                            />
                                            <input
                                                data-testid="backup-password-confirm"
                                                placeholder={t('settings.repeat_password')}
                                                className={`w-full mt-2 bg-white border rounded-lg px-3 py-2.5 text-xs outline-none focus:ring-1 focus:ring-[#7598a0] ${backupMismatch ? 'border-rose-400 focus:border-rose-400' : 'border-slate-200 focus:border-[#7598a0]'}`}
                                                type="password"
                                                value={backupPasswordConfirm}
                                                onChange={(e) => { setBackupPasswordConfirm(e.target.value); setBackupMismatch(false); }}
                                                autoComplete="new-password"
                                            />
                                            {backupMismatch && (
                                                <p data-testid="backup-password-mismatch" className="text-[10px] text-rose-600 text-center mt-1.5">
                                                    {t('settings.passwords_dont_match')}
                                                </p>
                                            )}
                                            {backupPasswordMissing && (
                                                <p role="alert" data-testid="backup-password-missing" className="text-[10px] text-rose-600 text-center mt-1.5">
                                                    {t('errors.backup_password')}
                                                </p>
                                            )}
                                            <p className="text-[10px] text-slate-400 mt-1.5 px-1">
                                                {t('settings.password_warning')}
                                            </p>
                                            <p className="text-[10px] text-slate-400 mt-1.5 px-1">
                                                {t('settings.pin_vs_backup_password')}
                                            </p>
                                            <p className="text-[10px] text-slate-400 mt-1.5 px-1">
                                                {t('settings.backup_password_tip')}
                                            </p>
                                        </div>
                                    ) : (
                                        // A fact, not a warning: the password is the person's choice (owner).
                                        <p data-testid="backup-no-password-note" className="mt-2.5 text-[10px] leading-relaxed text-slate-500 px-1">
                                            {t('settings.backup_no_password_note')}
                                        </p>
                                    )}
                                </div>

                                <button
                                    onClick={handleBackup}
                                    disabled={isProcessing}
                                    className="w-full py-3 bg-[#7598a0] text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform"
                                >
                                    {t('common.export')}
                                </button>
                            </div>
                            </div>
                        </div>
                    )}

                    {screen === 'restore' && (
                        <RestoreIntro go={setScreen}>
                            <button
                                data-testid="restore-pick"
                                onClick={() => triggerFileInput(fileInputRef)}
                                disabled={isProcessing}
                                className="data-management-import-button w-full py-3 bg-[#fccfb7] text-slate-700 rounded-xl text-xs font-bold transition-all active:scale-95 border border-[#fbd8c1] shadow-sm"
                            >
                                {t('settings.dm_restore_pick')}
                            </button>
                        </RestoreIntro>
                    )}

                    {screen === 'import' && (
                        <ImportIntro go={setScreen}>
                            <button
                                data-testid="import-pick"
                                onClick={() => triggerFileInput(appImportInputRef)}
                                disabled={isProcessing}
                                className="w-full py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-sm"
                            >
                                {t('settings.import_app_choose')}
                            </button>
                            <p className="text-xs text-slate-400 text-center">{t('settings.import_app_feedback')}</p>
                        </ImportIntro>
                    )}

                    {screen === 'new_phone' && <NewPhoneScreen go={setScreen} />}

                    {screen === 'archive' && (
                        // Archive confused people most (owner): say plainly what it does, what it keeps, and when it helps.
                        <div className="bg-[#F0F2F5] rounded-[24px] p-6 space-y-4 text-xs text-slate-600 leading-relaxed" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                            <p>{t('settings.archive_what')}</p>
                            <p>{t('settings.archive_keeps')}</p>
                            <p>{t('settings.archive_when')}</p>
                            {settings.historyArchivedDate && (
                                <div data-testid="archive-active" className="p-3 bg-white/60 border border-indigo-100 rounded-xl flex items-center justify-between gap-3">
                                    <p className="font-semibold text-slate-700">{t('settings.restricting_logs', { date: fmt.dayMonthYear(parseLocalDate(settings.historyArchivedDate)) })}</p>
                                    <button
                                        onClick={() => setShowUnarchiveConfirm(true)}
                                        className="shrink-0 px-4 py-2 bg-indigo-500 text-white rounded-lg text-[11px] font-bold shadow-md active:scale-95 transition-all"
                                    >
                                        {t('settings.unarchive')}
                                    </button>
                                </div>
                            )}
                            <DatePicker
                                value={archiveDate}
                                onChange={setArchiveDate}
                                max={toLocalISOString(new Date())}
                                firstDayOfWeek={settings.firstDayOfWeek}
                                label={t('settings.archive_date_label')}
                            />
                            <p className="font-semibold text-slate-700">{t('settings.archive_date_label')}: {fmt.dayMonthYear(parseLocalDate(archiveDate))}</p>
                            <button
                                data-testid="archive-apply"
                                onClick={() => {
                                    onUpdate({ ...settings, historyArchivedDate: archiveDate });
                                    setNotice({ title: t('settings.dm_archive'), message: t('settings.archive_done', { date: fmt.dayMonthYear(parseLocalDate(archiveDate)) }) });
                                }}
                                className="w-full py-3 bg-[#7598a0] text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform"
                            >
                                {t('settings.archive_apply')}
                            </button>
                        </div>
                    )}

                    {screen === 'delete' && (
                        // Delete is confirmed in a dialog (centred, above the tab bar), not inline.
                        <div className="bg-[#F0F2F5] rounded-[24px] p-6 space-y-4 text-xs text-slate-600 leading-relaxed" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                            <p>{t('settings.dm_delete_intro')}</p>
                            <button type="button" data-testid="dm-delete-to-archive" onClick={() => setScreen('archive')} className="w-full text-center font-semibold text-[#5a7d87] underline underline-offset-2 py-1">
                                {t('settings.dm_delete_archive_instead')}
                            </button>
                            <button
                                data-testid="delete-all-open"
                                onClick={() => setShowWipeConfirm(true)}
                                className="w-full py-3 bg-rose-600 text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform"
                            >
                                {t('settings.delete_all_btn')}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Always mounted, whatever the screen: a file picked under the wrong path is sent to the
                other path's flow, and the picker must not vanish while the system file chooser is open. */}
            <input
                data-testid="restore-input"
                // generateBackup writes .enc with a password and .json without,
                // so restore has to offer both or the plaintext one is unpickable.
                // CSV too: a drip export picked here is recognised and sent to Import.
                accept=".enc,.json,.csv,application/json,application/octet-stream,text/csv"
                className="hidden"
                type="file"
                ref={fileInputRef}
                onChange={handleImport}
            />
            <input
                data-testid="import-input"
                // octet-stream: an encrypted Mooneva backup picked here must be pickable, to be sent to Restore.
                accept=".csv,.json,text/csv,application/json,application/octet-stream"
                className="hidden"
                type="file"
                ref={appImportInputRef}
                onChange={handleAppImport}
            />
            {showWipeConfirm && (
                <Dialog
                    title={t('settings.delete_all_title')}
                    onClose={() => setShowWipeConfirm(false)}
                    footer={(
                        <div className="flex flex-col gap-2">
                            <DialogButton variant="primary" onClick={() => { setShowWipeConfirm(false); goToBackupForm(); }}>{t('settings.delete_all_backup_first')}</DialogButton>
                            <DialogButton variant="danger" data-testid="delete-all-confirm" onClick={handleDeleteAll}>{t('settings.delete_all_confirm')}</DialogButton>
                            <DialogButton onClick={() => setShowWipeConfirm(false)}>{t('common.cancel')}</DialogButton>
                        </div>
                    )}
                >
                    <div className="space-y-2 text-xs text-slate-600">
                        <p>{t('settings.delete_all_body')}</p>
                        {/* The encrypted auto-backups live in a folder we do not own and
                            may not still have access to. They become unopenable when the
                            password is cleared, but they do not disappear - say so. */}
                        {settings.autoBackupEnabled && settings.autoBackupTarget && (
                            <p data-testid="wipe-auto-backup-warning">
                                {settings.autoBackupEncrypted === false
                                    // Without a password nothing makes the files unreadable: say so.
                                    ? t('settings.wipe_auto_backup_note_plain', { folder: settings.autoBackupTargetLabel || settings.autoBackupTarget })
                                    : t('settings.wipe_auto_backup_note', {
                                        defaultValue: 'Automatic backup files already saved to "{{folder}}" are not deleted. They can no longer be opened, because the password is erased too. Delete them yourself if you want them gone.',
                                        folder: settings.autoBackupTargetLabel || settings.autoBackupTarget,
                                    })}
                            </p>
                        )}
                    </div>
                </Dialog>
            )}

            {passwordFile && (
                <Dialog
                    title={t('settings.restore_pw_title')}
                    onClose={() => { setPasswordFile(null); setRestorePassword(''); }}
                    footer={(
                        <div className="flex gap-3">
                            <DialogButton className="flex-1" onClick={() => { setPasswordFile(null); setRestorePassword(''); }}>{t('common.cancel')}</DialogButton>
                            <DialogButton variant="primary" className="flex-1" disabled={isProcessing || restorePassword.length === 0} onClick={() => readBackupFile(passwordFile, restorePassword)}>{t('common.unlock')}</DialogButton>
                        </div>
                    )}
                >
                    <div className="space-y-2">
                        {/* Automatic backups have their own password; their file name says which kind this is. */}
                        <p data-testid="restore-password-hint" className="text-xs text-slate-600">{t(passwordFile.name.startsWith(AUTO_BACKUP_PREFIX) ? 'settings.restore_pw_hint_auto' : 'settings.restore_pw_hint')}</p>
                        <input
                            data-testid="restore-password"
                            placeholder={t('settings.enter_backup_password')}
                            className={`w-full bg-white border rounded-lg px-3 py-2.5 text-xs outline-none focus:ring-1 focus:ring-amber-400 ${restorePasswordWrong ? 'border-rose-400' : 'border-slate-200 focus:border-amber-400'}`}
                            type="password"
                            value={restorePassword}
                            onChange={(e) => { setRestorePassword(e.target.value); setRestorePasswordWrong(false); }}
                            onKeyDown={(e) => { if (e.key === 'Enter' && restorePassword.length > 0 && !isProcessing) readBackupFile(passwordFile, restorePassword); }}
                            autoComplete="off"
                        />
                        {restorePasswordWrong && (
                            <p role="alert" data-testid="restore-password-wrong" className="text-[11px] text-rose-600">{t('errors.decryption_failed')}</p>
                        )}
                        <p className="text-[10px] leading-relaxed text-slate-500">{t('settings.pin_vs_backup_password')}</p>
                    </div>
                </Dialog>
            )}

            {pendingRestore && (() => {
                const info = describeBackup(pendingRestore);
                const date = backupDateText(pendingRestore);
                return (
                    <Dialog
                        title={t('settings.restore_confirm_title')}
                        onClose={() => setPendingRestore(null)}
                        footer={(
                            <div className="flex flex-col gap-2">
                                <DialogButton variant="danger" onClick={() => applyRestore(pendingRestore)}>{t('settings.restore_replace')}</DialogButton>
                                <DialogButton onClick={() => { setPendingRestore(null); goToBackupForm(); }}>{t('settings.restore_save_first')}</DialogButton>
                                <DialogButton onClick={() => setPendingRestore(null)}>{t('common.cancel')}</DialogButton>
                            </div>
                        )}
                    >
                        <div className="space-y-2 text-xs text-slate-600" data-testid="restore-preview">
                            {date && <p className="font-semibold">{t('settings.restore_preview_from', { date })}</p>}
                            <ul className="space-y-0.5">
                                {info.periods !== undefined && <li>{t('settings.restore_preview_periods', { n: info.periods })}</li>}
                                {info.range && <li>{t('settings.restore_preview_range', { from: info.range.from, to: info.range.to })}</li>}
                                <li>{t('settings.restore_preview_days', { n: info.days })}</li>
                            </ul>
                            <p>{t('settings.restore_confirm_warning')}</p>
                        </div>
                    </Dialog>
                );
            })()}

            {showUnarchiveConfirm && (
                <ConfirmDialog
                    title={t('settings.unarchive')}
                    message={<p>{t('settings.restore_archived_confirm')}</p>}
                    confirmLabel={t('settings.unarchive')}
                    cancelLabel={t('common.cancel')}
                    onConfirm={() => { setShowUnarchiveConfirm(false); onUpdate({ ...settings, historyArchivedDate: undefined }); }}
                    onCancel={() => setShowUnarchiveConfirm(false)}
                />
            )}

            {wrongPath && (
                <ConfirmDialog
                    title={wrongPath.to === 'restore' ? t('settings.wrong_file_backup_title') : t('settings.wrong_file_export_title', { app: wrongPath.app })}
                    message={<p>{wrongPath.to === 'restore' ? t('settings.wrong_file_backup_message') : t('settings.wrong_file_export_message', { app: wrongPath.app })}</p>}
                    confirmLabel={wrongPath.to === 'restore' ? t('settings.wrong_file_backup_go') : t('settings.wrong_file_export_go')}
                    cancelLabel={t('common.cancel')}
                    onConfirm={() => {
                        const { file, to } = wrongPath;
                        setWrongPath(null);
                        setScreen(to);
                        void (to === 'restore' ? readBackupFile(file) : prepareAppImport(file));
                    }}
                    onCancel={() => setWrongPath(null)}
                />
            )}

            {pendingImport && (() => {
                const { parsed, existingLogs, existingPeriods, step } = pendingImport;
                const close = () => setPendingImport(null);
                if (step === 'choose') {
                    return (
                        <Dialog
                            title={t('settings.import_mode_title')}
                            onClose={close}
                            footer={(
                                <div className="flex flex-col gap-2">
                                    <DialogButton variant="primary" onClick={() => setPendingImport({ ...pendingImport, step: 'add' })}>{t('settings.import_mode_add')}</DialogButton>
                                    <DialogButton onClick={() => setPendingImport({ ...pendingImport, step: 'replace' })}>{t('settings.restore_replace')}</DialogButton>
                                    <DialogButton onClick={close}>{t('common.cancel')}</DialogButton>
                                </div>
                            )}
                        >
                            <p className="text-xs text-slate-600">{t('settings.import_mode_message', { app: IMPORT_APP_NAMES[parsed.source] })}</p>
                        </Dialog>
                    );
                }
                // The numbers shown are the numbers that will be written, for the mode chosen.
                const plan = planImport(parsed, existingLogs, existingPeriods, step);
                const counts = (
                    <div className="space-y-0.5" data-testid="import-plan">
                        <p className="font-semibold">{t('settings.import_will_intro', { app: IMPORT_APP_NAMES[parsed.source] })}</p>
                        <p>{t('settings.import_will_add_periods', { count: plan.periods.length })}</p>
                        <p>{t('settings.import_will_add_days', { count: Object.keys(plan.logs).length })}</p>
                        {plan.skippedPeriods > 0 && <p>{t('settings.import_will_skip', { count: plan.skippedPeriods })}</p>}
                    </div>
                );
                if (step === 'replace') {
                    return (
                        <Dialog
                            title={t('settings.import_replace_title')}
                            onClose={close}
                            footer={(
                                <div className="flex flex-col gap-2">
                                    <DialogButton variant="danger" onClick={() => applyAppImport(parsed, 'replace')}>{t('settings.restore_replace')}</DialogButton>
                                    <DialogButton onClick={() => { close(); goToBackupForm(); }}>{t('settings.delete_all_backup_first')}</DialogButton>
                                    <DialogButton onClick={close}>{t('common.cancel')}</DialogButton>
                                </div>
                            )}
                        >
                            <div className="space-y-2 text-xs text-slate-600">
                                <p>{t('settings.import_replace_warning')}</p>
                                {counts}
                            </div>
                        </Dialog>
                    );
                }
                return (
                    <ConfirmDialog
                        title={t('settings.import_confirm_title')}
                        message={(
                            <>
                                {counts}
                                {hasExistingData(existingLogs, existingPeriods) && <p>{t('settings.import_add_note')}</p>}
                            </>
                        )}
                        confirmLabel={t('common.import')}
                        cancelLabel={t('common.cancel')}
                        onConfirm={() => applyAppImport(parsed, 'add')}
                        onCancel={close}
                    />
                );
            })()}

            {notice && (
                <NoticeDialog
                    title={notice.title}
                    message={typeof notice.message === 'string' ? <p>{notice.message}</p> : notice.message}
                    okLabel={t('common.ok')}
                    onClose={() => { const close = notice.onClose; setNotice(null); close?.(); }}
                />
            )}
        </div>
    );
};
export default DataManagementView;
