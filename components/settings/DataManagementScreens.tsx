import React from 'react';
import { useTranslation } from 'react-i18next';
import type { DataManagementStart } from '../../hooks/useAppNavigation';

/**
 * The screens of the Data Management wizard (Phase 3 step 5). It opens on "What do you want to
 * do?" and each path asks only what it needs, so backup, restore and import from another app
 * are never confused. The forms and dialogs themselves live in DataManagementView.
 */
export type DataScreen = 'home' | DataManagementStart | 'backup_auto' | 'backup_file' | 'new_phone' | 'archive' | 'delete';

/** Where the back arrow (and Android's back) goes from each screen. */
export const parentScreen = (screen: DataScreen): DataScreen | null =>
    screen === 'home' ? null : screen === 'backup_auto' || screen === 'backup_file' ? 'backup' : 'home';

const raised = { boxShadow: 'rgba(163, 177, 198, 0.4) 6px 6px 12px, rgba(255, 255, 255, 0.8) -6px -6px 12px' };

/** One choice: a whole-width button with a title and one line under it. */
export const ChoiceRow: React.FC<{ title: string; desc: string; onClick: () => void; danger?: boolean; testId?: string }> = ({ title, desc, onClick, danger, testId }) => (
    <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        className="w-full flex items-center justify-between gap-3 p-4 bg-[#F0F2F5] rounded-2xl text-start active:scale-[0.98] transition-transform"
        style={raised}
    >
        <span className="min-w-0">
            <span className={`block text-sm font-bold ${danger ? 'text-rose-600' : 'text-slate-700'}`}>{title}</span>
            <span className="block text-xs text-slate-400 mt-0.5">{desc}</span>
        </span>
        <span className="inline-block text-slate-400 shrink-0 rtl:rotate-180" aria-hidden="true">›</span>
    </button>
);

export const HomeScreen: React.FC<{
    lastBackupText: string;
    autoBackupOn: boolean;
    go: (s: DataScreen) => void;
}> = ({ lastBackupText, autoBackupOn, go }) => {
    const { t } = useTranslation();
    return (
        <div className="space-y-6">
            <div data-testid="data-status" className="bg-[#F0F2F5] rounded-[24px] p-5 space-y-1" style={raised}>
                <p data-testid="last-backup-status" className="text-sm font-bold text-slate-700">{lastBackupText}</p>
                <p className="text-xs text-slate-500">{t(autoBackupOn ? 'settings.dm_status_auto_on' : 'settings.dm_status_auto_off')}</p>
                <p className="text-xs text-slate-500 pt-1">{t('settings.dm_status_loss')}</p>
            </div>
            <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-600 px-1">{t('settings.dm_question')}</h3>
                <ChoiceRow testId="dm-go-backup" title={t('settings.dm_backup')} desc={t('settings.dm_backup_desc')} onClick={() => go('backup')} />
                <ChoiceRow testId="dm-go-restore" title={t('settings.dm_restore')} desc={t('settings.dm_restore_desc')} onClick={() => go('restore')} />
                <ChoiceRow testId="dm-go-import" title={t('settings.dm_import')} desc={t('settings.dm_import_desc')} onClick={() => go('import')} />
                <ChoiceRow testId="dm-go-new-phone" title={t('settings.dm_new_phone')} desc={t('settings.dm_new_phone_desc')} onClick={() => go('new_phone')} />
                <ChoiceRow testId="dm-go-archive" title={t('settings.dm_archive')} desc={t('settings.dm_archive_desc')} onClick={() => go('archive')} />
            </div>
            <div className="pt-2">
                <ChoiceRow testId="dm-go-delete" danger title={t('settings.delete_all_btn')} desc={t('settings.dm_delete_desc')} onClick={() => go('delete')} />
            </div>
        </div>
    );
};

export const BackupChoiceScreen: React.FC<{ autoBackupOn: boolean; go: (s: DataScreen) => void }> = ({ autoBackupOn, go }) => {
    const { t } = useTranslation();
    return (
        <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-600 px-1">{t('settings.dm_backup_q')}</h3>
            <ChoiceRow
                testId="dm-go-backup-auto"
                title={t('settings.dm_backup_auto')}
                desc={`${t('settings.dm_backup_auto_desc')} ${t(autoBackupOn ? 'settings.dm_status_auto_on' : 'settings.dm_status_auto_off')}`}
                onClick={() => go('backup_auto')}
            />
            <ChoiceRow testId="dm-go-backup-file" title={t('settings.dm_backup_file')} desc={t('settings.dm_backup_file_desc')} onClick={() => go('backup_file')} />
        </div>
    );
};

/** A line of text plus a quiet link to the other path, for people who picked the wrong one. */
const OtherPathLink: React.FC<{ label: string; onClick: () => void; testId: string }> = ({ label, onClick, testId }) => (
    <button type="button" data-testid={testId} onClick={onClick} className="w-full text-center text-xs font-semibold text-[#5a7d87] underline underline-offset-2 py-2">
        {label}
    </button>
);

export const RestoreIntro: React.FC<{ go: (s: DataScreen) => void; children: React.ReactNode }> = ({ go, children }) => {
    const { t } = useTranslation();
    return (
        <>
            <div className="bg-[#F0F2F5] rounded-[24px] p-6 space-y-4 text-xs text-slate-600 leading-relaxed" style={raised}>
                <p>{t('settings.dm_restore_intro')}</p>
                <p>{t('settings.dm_restore_replaces')}</p>
                {children}
            </div>
            <OtherPathLink testId="dm-restore-to-import" label={t('settings.dm_restore_other_app')} onClick={() => go('import')} />
        </>
    );
};

export const ImportIntro: React.FC<{ go: (s: DataScreen) => void; children: React.ReactNode }> = ({ go, children }) => {
    const { t } = useTranslation();
    return (
        <>
            <div data-testid="import-from-app" className="bg-[#F0F2F5] rounded-[24px] p-6 space-y-4 text-xs text-slate-600 leading-relaxed" style={raised}>
                <p>{t('settings.dm_import_intro')}</p>
                <ul className="space-y-1.5 list-disc ps-5">
                    <li>{t('settings.dm_import_flo')}</li>
                    <li>{t('settings.dm_import_clue')}</li>
                    <li>{t('settings.dm_import_drip')}</li>
                    <li>{t('settings.dm_import_si')}</li>
                </ul>
                <p>{t('settings.dm_import_no_password')}</p>
                {children}
            </div>
            <OtherPathLink testId="dm-import-to-restore" label={t('settings.dm_import_backup_instead')} onClick={() => go('restore')} />
        </>
    );
};

export const NewPhoneScreen: React.FC<{ go: (s: DataScreen) => void }> = ({ go }) => {
    const { t } = useTranslation();
    const steps = ['settings.dm_new_phone_1', 'settings.dm_new_phone_2', 'settings.dm_new_phone_3'];
    return (
        <div className="bg-[#F0F2F5] rounded-[24px] p-6 space-y-4" style={raised}>
            <ol className="space-y-3">
                {steps.map((key, i) => (
                    <li key={key} className="flex gap-3 text-xs text-slate-600 leading-relaxed">
                        <span className="w-6 h-6 shrink-0 rounded-full bg-[#7598a0] text-white text-[11px] font-bold flex items-center justify-center">{i + 1}</span>
                        <span>{t(key)}</span>
                    </li>
                ))}
            </ol>
            <button
                type="button"
                data-testid="dm-new-phone-backup"
                onClick={() => go('backup_file')}
                className="w-full py-3 bg-[#7598a0] text-white rounded-xl text-xs font-bold shadow-md active:scale-95 transition-transform"
            >
                {t('settings.dm_new_phone_backup')}
            </button>
        </div>
    );
};

/** The header title for each screen. */
export const screenTitleKey = (screen: DataScreen): string => ({
    home: 'settings.data_management_title',
    backup: 'settings.dm_backup',
    backup_auto: 'settings.dm_backup_auto',
    backup_file: 'settings.dm_backup_file',
    restore: 'settings.dm_restore',
    import: 'settings.dm_import',
    new_phone: 'settings.dm_new_phone',
    archive: 'settings.dm_archive',
    delete: 'settings.delete_all_btn',
} satisfies Record<DataScreen, string>)[screen];
