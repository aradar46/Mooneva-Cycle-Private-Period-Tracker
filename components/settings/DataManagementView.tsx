import React, { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AppSettings } from '../../types';
import { shareOrDownloadBackup, loadData, wipeAllData, saveData, generateBackup, restoreBackup, loadPeriods, savePeriods, parseExternalImport, MAX_IMPORT_FILE_SIZE_BYTES, mergeRestoredSettings, saveSettings, writeAutoBackupPassword, clearAutoBackupPassword } from '../../services/logic';
import { cancelLabReminder, loadLabForBackup, saveLabFromBackup } from '../../services/lab';
import Logger from '../../services/logger';
import { addDays, parseLocalDate, toLocalISOString } from '../../utils/dateUtils';
import { useDisplayFormat } from '../../services/displayFormat';
import { PICKER_SESSION_KEY } from '../../hooks/useAutoLock';
import { useMooneva } from '../../contexts/MoonevaContext';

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
}

const DataManagementView: React.FC<DataManagementViewProps> = ({ settings, onUpdate, onBack, runBackupNow }) => {
    const { t } = useTranslation();
    const fmt = useDisplayFormat();
    // Live in-memory data, so an edit made under a second ago is in the export. Without a provider
    // (or while loading, or after a failed load) the data comes from disk instead.
    const live = useLiveState();
    const [backupPassword, setBackupPassword] = useState('');
    const [backupPasswordConfirm, setBackupPasswordConfirm] = useState('');
    const [backupMismatch, setBackupMismatch] = useState(false);

    const [isBackupEncrypted, setIsBackupEncrypted] = useState(true);
    const [importPassword, setImportPassword] = useState('');
    const [isImportEncrypted, setIsImportEncrypted] = useState(true);
    const [isProcessing, setIsProcessing] = useState(false);

    // Confirmation states
    const [showWipeConfirm, setShowWipeConfirm] = useState(false);
    const [showFinalWipeConfirm, setShowFinalWipeConfirm] = useState(false);
    const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
    const [archiveDate, setArchiveDate] = useState(toLocalISOString(new Date()));

    // Automatic backup setup
    const [autoBackupPassword, setAutoBackupPassword] = useState('');
    const [autoBackupPasswordConfirm, setAutoBackupPasswordConfirm] = useState('');
    const [autoBackupMismatch, setAutoBackupMismatch] = useState(false);
    const [showAutoBackupSetup, setShowAutoBackupSetup] = useState(false);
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
        setShowAutoBackupSetup(true);
    };

    const handleAutoBackupConfirm = async () => {
        if (autoBackupPassword.trim().length === 0) {
            setAutoBackupSetupError(t('errors.backup_password'));
            return;
        }

        // The password goes straight into the Keystore and is never displayed again,
        // so a typo here would encrypt every later backup with a string the user does
        // not know, and they would only find out on the day they need to restore.
        if (autoBackupPassword !== autoBackupPasswordConfirm) {
            setAutoBackupMismatch(true);
            return;
        }

        setIsProcessing(true);
        setAutoBackupSetupError('');
        let passwordStored = false;
        try {
            // Store the password first: if the Keystore will not hold it, the
            // feature must not switch on at all.
            await writeAutoBackupPassword(autoBackupPassword);
            passwordStored = true;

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
            alert(t('errors.backup_password'));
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
            shareOrDownloadBackup(blob, `${filename.split('.')[0]}-${toLocalISOString(new Date())}.${filename.split('.')[1]}`);
            setBackupPassword('');
            setBackupPasswordConfirm('');
        } catch (e) {
            alert(t('errors.backup_error'));
            Logger.error("Backup failed:", e);
        } finally { setIsProcessing(false); }
    };

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        sessionStorage.removeItem(PICKER_SESSION_KEY);
        const file = e.target.files?.[0];
        if (!file) return;

        // Reset password if no encryption selected
        const passwordToUse = isImportEncrypted ? importPassword : undefined;

        setIsProcessing(true);
        try {
            const restored = await restoreBackup(file, passwordToUse);
            // Check every part before writing any of it, so a bad file leaves nothing half-written.
            // Only the Lab part is allowed to be bad: it is skipped and the user is told.
            if (restored.periods !== undefined && !Array.isArray(restored.periods)) {
                alert(t('settings.invalid_backup'));
                return;
            }
            if (restored.data && restored.settings && confirm(t('settings.import_confirm'))) {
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
                onUpdate(mergedSettings);
                if (labKept) {
                    alert(t('settings.import_lab_kept', {
                        defaultValue: 'Backup restored. The Lab data in the file could not be used, so your current Lab data was kept.',
                    }));
                }
                window.location.reload();
            } else {
                // If decryptBackup returns null or incomplete structure
                if (!restored.data) alert(t('settings.invalid_backup'));
            }
        } catch (err) { alert((err as Error).message); }
        finally { setIsProcessing(false); setImportPassword(''); if (fileInputRef.current) fileInputRef.current.value = ''; }
    };

    const handleAppImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        sessionStorage.removeItem(PICKER_SESSION_KEY);
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
            alert(t('errors.import_too_large', {
                defaultValue: 'That file is too large to import (max 50MB).'
            }));
            if (appImportInputRef.current) appImportInputRef.current.value = '';
            return;
        }

        setIsProcessing(true);
        try {
            let parsed: ReturnType<typeof parseExternalImport> = null;
            try { parsed = parseExternalImport(await file.text()); } catch (e) { Logger.warn('Could not read the import file', e); }
            if (!parsed) {
                alert(t('settings.import_unrecognized'));
                return;
            }
            const ok = confirm(t('settings.import_app_confirm', {
                app: parsed.source,
                days: Object.keys(parsed.logs).length,
                periods: parsed.periods.length,
            }));
            if (!ok) return;

            const existingData = await loadData();
            const existingPeriods = await loadPeriods();
            // Existing entries win on conflict; imported data only fills gaps
            const mergedLogs = { ...parsed.logs, ...existingData };
            const endOf = (p: { startDate: string; days: number }) => addDays(p.startDate, Math.max(p.days, 1) - 1);
            const mergedPeriods = [
                ...existingPeriods,
                ...parsed.periods.filter(p => !existingPeriods.some(e =>
                    p.startDate <= endOf(e) && e.startDate <= endOf(p))),
            ];
            await saveData(mergedLogs);
            await savePeriods(mergedPeriods);
            window.location.reload();
        } catch (err) {
            alert((err as Error).message);
            Logger.error('App import failed:', err);
        } finally {
            setIsProcessing(false);
            if (appImportInputRef.current) appImportInputRef.current.value = '';
        }
    };

    return (
        <div className="h-full flex flex-col bg-[#F0F2F5] animate-slide-left">
            <div className="flex items-center gap-4 p-6 bg-[#F0F2F5] sticky top-0 z-10">
                <button
                    onClick={onBack}
                    className="w-10 h-10 rounded-xl flex items-center justify-center transition-colors text-slate-500"
                    style={{ boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.4), -4px -4px 8px rgba(255, 255, 255, 0.8)' }}
                >
                    <span className="text-xl rtl:rotate-180">←</span>
                </button>
                <h2 className="text-lg font-extrabold text-slate-700 tracking-tight">{t('settings.data_management_title')}</h2>
            </div>

            <div className="flex-1 overflow-y-auto p-6 pb-24">
                <div className="max-w-lg mx-auto space-y-8">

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
                                        <p className="text-xs text-slate-400">{t('settings.auto_backup_subtitle', { defaultValue: 'Encrypted, to a folder you choose. Runs at most once a day.' })}</p>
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
                                            defaultValue: 'Tip: pick a folder another app keeps in sync (Drive, Dropbox, Nextcloud, iCloud, Syncthing) and your backups survive a lost or broken phone. Mooneva Cycle has no internet access of its own, and the file is encrypted before it is written, so nobody can open it without your password, not even whoever stores it.',
                                        })}
                                    </p>

                                    {showAutoBackupSetup && !settings.autoBackupEnabled && (
                                        <div className="mt-3 animate-fade-in space-y-2">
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

                    {/* Box 1: Export/Import Combined */}
                    <div className="bg-[#F0F2F5] rounded-[24px] overflow-hidden" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                        <div className="p-6 space-y-6">

                            {/* EXPORT SECTION */}
                            <div className="space-y-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-[#F0F2F5] flex items-center justify-center text-[#7598a0]" style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.3), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-700">{t('settings.create_backup')}</h3>
                                        <p className="text-xs text-slate-400">{t('settings.save_to_file')}</p>
                                    </div>
                                </div>

                                {/* Encryption Toggle */}
                                <div className="bg-white/50 rounded-xl p-3 border border-slate-100/50">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-slate-600">{t('settings.protect_with_password')}</span>
                                        <div className="relative">
                                            <input
                                                type="checkbox"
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
                                                onChange={(e) => { setBackupPassword(e.target.value); setBackupMismatch(false); }}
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
                                            <p className="text-[10px] text-slate-400 mt-1.5 px-1">
                                                {t('settings.password_warning')}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="mt-3 p-2.5 bg-amber-50 rounded-lg border border-amber-200/80 animate-fade-in flex items-start gap-2">
                                            <span className="text-amber-600 text-xs">⚠️</span>
                                            <p className="text-[10px] text-amber-700 leading-tight">
                                                {t('settings.plaintext_backup_warning', {
                                                    defaultValue: 'Warning: This backup file will NOT be password-protected. Anyone who receives this file can read your entire health history in plaintext.'
                                                })}
                                            </p>
                                        </div>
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

                            <div className="h-px bg-slate-200/50 w-full" />

                            {/* RESTORE SECTION */}
                            <div className="space-y-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-[#F0F2F5] flex items-center justify-center text-amber-500" style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.3), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-700">{t('settings.restore_backup')}</h3>
                                        <p className="text-xs text-slate-400">{t('settings.import_from_file')}</p>
                                    </div>
                                </div>

                                <div className="bg-slate-50/50 rounded-xl p-3 border border-slate-100">
                                    <label className="flex items-center gap-2 cursor-pointer mb-2">
                                        <input
                                            type="checkbox"
                                            className="rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                                            checked={isImportEncrypted}
                                            onChange={(e) => setIsImportEncrypted(e.target.checked)}
                                        />
                                        <span className="text-xs font-semibold text-slate-500">{t('settings.backup_is_encrypted')}</span>
                                    </label>

                                    {isImportEncrypted && (
                                        <input
                                            placeholder={t('settings.enter_backup_password')}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2.5 text-xs outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
                                            type="password"
                                            value={importPassword}
                                            onChange={(e) => setImportPassword(e.target.value)}
                                        />
                                    )}
                                </div>

                                <button
                                    onClick={() => triggerFileInput(fileInputRef)}
                                    disabled={isProcessing}
                                    className="data-management-import-button w-full py-3 bg-[#fccfb7] text-slate-700 rounded-xl text-xs font-bold transition-all active:scale-95 border border-[#fbd8c1] shadow-sm"
                                >
                                    {t('common.import')}
                                </button>

                                <input
                                    // generateBackup writes .enc with a password and .json without,
                                    // so restore has to offer both or the plaintext one is unpickable.
                                    accept=".enc,.json,application/json,application/octet-stream"
                                    className="hidden"
                                    type="file"
                                    ref={fileInputRef}
                                    onChange={handleImport}
                                />

                            </div>

                            <div className="h-px bg-slate-200/50 w-full" />

                            {/* IMPORT FROM ANOTHER APP: its own block, apart from restoring a Mooneva backup */}
                            <div className="space-y-4" data-testid="import-from-app">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 shrink-0 rounded-xl bg-[#F0F2F5] flex items-center justify-center text-[#5a7d87]" style={{ boxShadow: 'inset 2px 2px 4px rgba(163, 177, 198, 0.3), inset -2px -2px 4px rgba(255, 255, 255, 0.8)' }}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3h7v7" /><path d="M21 3l-9 9" /><path d="M5 5h6" /><path d="M5 5v14h14v-6" /></svg>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-700">{t('settings.import_from_app')}</h3>
                                        <p className="text-xs text-slate-400">{t('settings.import_app_desc')}</p>
                                    </div>
                                </div>

                                <button
                                    onClick={() => triggerFileInput(appImportInputRef)}
                                    disabled={isProcessing}
                                    className="w-full py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-sm"
                                >
                                    {t('settings.import_app_choose')}
                                </button>

                                <p className="text-xs text-slate-400 text-center">{t('settings.import_app_feedback')}</p>

                                <input
                                    accept=".csv,.json,text/csv,application/json"
                                    className="hidden"
                                    type="file"
                                    ref={appImportInputRef}
                                    onChange={handleAppImport}
                                />
                            </div>

                        </div>
                    </div>

                    {/* Box 2: Archive & Restore */}
                    <div className="bg-[#F0F2F5] rounded-[24px] overflow-hidden" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                        <div className="p-4">
                            <p className="text-xs text-slate-500 leading-relaxed mb-4 px-2">
                                {t('settings.archive_desc_long')}
                            </p>

                            {settings.historyArchivedDate && !showArchiveConfirm && (
                                <div className="mb-3 p-3 bg-white/50 border border-indigo-100 rounded-xl flex items-center justify-between shadow-sm">
                                    <div>
                                        <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">{t('settings.archive_active')}</p>
                                        <p className="text-xs font-semibold text-slate-600">{t('settings.restricting_logs', { date: fmt.dayMonthYear(parseLocalDate(settings.historyArchivedDate)) })}</p>
                                    </div>
                                    <button
                                        onClick={() => {
                                            if (confirm(t('settings.restore_archived_confirm'))) {
                                                onUpdate({ ...settings, historyArchivedDate: undefined });
                                            }
                                        }}
                                        className="px-4 py-2 bg-indigo-500 text-white rounded-lg text-[10px] font-bold shadow-md hover:bg-indigo-600 active:scale-95 transition-all flex items-center gap-1.5"
                                    >
                                        <span>{t('settings.unarchive')}</span>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>
                                    </button>
                                </div>
                            )}

                            {!showArchiveConfirm ? (
                                <button
                                    onClick={() => setShowArchiveConfirm(true)}
                                    className="w-full py-4 px-5 flex items-center justify-between bg-[#F0F2F5] text-slate-600 rounded-xl transition-all active:scale-[0.98] group"
                                    style={{ boxShadow: '5px 5px 10px rgba(163, 177, 198, 0.3), -5px -5px 10px rgba(255, 255, 255, 0.8)' }}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-[#fde68a] flex items-center justify-center text-amber-600 shadow-inner group-hover:scale-110 transition-transform duration-300">
                                            <span className="text-sm">📦</span>
                                        </div>
                                        <span className="text-xs font-bold uppercase tracking-wide group-hover:text-amber-600 transition-colors">
                                            {settings.historyArchivedDate ? t('settings.update_archive_date') : t('settings.archive_historical_data')}
                                        </span>
                                    </div>
                                    <div className="text-slate-400 group-hover:translate-x-1 transition-transform rtl:rotate-180">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                                    </div>
                                </button>
                            ) : (
                                <div className="bg-slate-50/80 rounded-xl p-4 space-y-3 animate-fade-in border border-slate-100">
                                    <div className="text-center space-y-1">
                                        <p className="text-xs font-black text-slate-700 uppercase tracking-wide">{t('settings.archive_older_data_q')}</p>
                                        <p className="text-[11px] text-slate-500 leading-tight max-w-[200px] mx-auto">
                                            {t('settings.archive_older_data_desc')}
                                        </p>
                                    </div>
                                    <div className="px-4">
                                        <input
                                            type="date"
                                            value={archiveDate}
                                            onChange={(e) => setArchiveDate(e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs outline-none focus:border-[#7598a0] focus:ring-1 focus:ring-[#7598a0] text-center font-bold text-slate-600"
                                        />
                                    </div>
                                    <div className="flex gap-2 pt-1">
                                        <button
                                            onClick={() => {
                                                onUpdate({ ...settings, historyArchivedDate: archiveDate });
                                                setShowArchiveConfirm(false);
                                                alert(t('settings.history_archived_msg'));
                                            }}
                                            className="flex-1 bg-[#7598a0] text-white py-3 rounded-xl text-xs font-bold shadow-md active:scale-95 transition-all"
                                        >
                                            {t('common.ok')}
                                        </button>
                                        <button
                                            onClick={() => setShowArchiveConfirm(false)}
                                            className="flex-1 bg-white border border-slate-200 text-slate-500 py-3 rounded-xl text-xs font-bold hover:bg-slate-50 active:scale-95 transition-all"
                                        >
                                            {t('common.cancel')}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Box 3: Nuke */}
                    <div className="bg-[#F0F2F5] rounded-[24px] overflow-hidden" style={{ boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' }}>
                        <div className="p-4">
                            {!showWipeConfirm ? (
                                <button
                                    onClick={() => setShowWipeConfirm(true)}
                                    className="w-full py-3.5 px-4 flex items-center justify-between text-rose-500 active:bg-rose-50 rounded-xl"
                                >
                                    <span className="text-sm font-bold">{t('settings.nuke_data_btn')}</span>
                                    <span className="text-lg">☢️</span>
                                </button>
                            ) : !showFinalWipeConfirm ? (
                                <div className="bg-rose-50 rounded-xl p-4 space-y-3">
                                    <p className="text-xs font-bold text-rose-600 text-center">{t('settings.wipe_confirm')}</p>
                                    <div className="flex gap-2">
                                        <button onClick={() => setShowFinalWipeConfirm(true)} className="flex-1 bg-white border border-rose-200 text-rose-600 py-3 rounded-xl text-xs font-bold shadow-sm">{t('settings.yes_continue')}</button>
                                        <button onClick={() => setShowWipeConfirm(false)} className="flex-1 bg-rose-100 text-rose-700 py-3 rounded-xl text-xs font-bold">{t('common.cancel')}</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="bg-rose-100 rounded-xl p-4 space-y-3 animate-fade-in border-2 border-rose-200">
                                    <p className="text-xs font-black text-rose-700 text-center uppercase tracking-wide">{t('settings.final_warning')}</p>
                                    <p className="text-[10px] text-rose-600 text-center leading-tight">{t('settings.delete_all_data_confirm')}</p>
                                    {/* The encrypted auto-backups live in a folder we do not own and
                                        may not still have access to. They become unopenable when the
                                        password is cleared, but they do not disappear - say so. */}
                                    {settings.autoBackupEnabled && settings.autoBackupTarget && (
                                        <p data-testid="wipe-auto-backup-warning" className="text-[10px] text-rose-600 text-center leading-tight">
                                            {t('settings.wipe_auto_backup_note', {
                                                defaultValue: 'Automatic backup files already saved to "{{folder}}" are not deleted. They can no longer be opened, because the password is erased too. Delete them yourself if you want them gone.',
                                                folder: settings.autoBackupTargetLabel || settings.autoBackupTarget,
                                            })}
                                        </p>
                                    )}
                                    <div className="flex gap-2 pt-1">
                                        <button onClick={wipeAllData} className="flex-1 bg-rose-600 text-white py-3 rounded-xl text-xs font-black shadow-md active:scale-95">{t('settings.nuke_it')}</button>
                                        <button onClick={() => { setShowFinalWipeConfirm(false); setShowWipeConfirm(false); }} className="flex-1 bg-white border border-rose-200 text-slate-500 py-3 rounded-xl text-xs font-bold">{t('common.cancel')}</button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
export default DataManagementView;
