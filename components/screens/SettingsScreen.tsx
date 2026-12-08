
import React from 'react';
import { ScreenWrapper } from '../ScreenWrapper';
import Settings from '../Settings';
import BottomNav from '../BottomNav';
import { useMooneva } from '../../contexts/MoonevaContext';
import { DataManagementStart, SubViewType, ViewType } from '../../hooks/useAppNavigation';

interface SettingsScreenProps {
    subView: SubViewType;
    setSubView: (view: SubViewType) => void;
    /** Returns to wherever the sub-screen was opened from, not always the Settings list. */
    closeSubView: () => void;
    setView: (view: ViewType) => void;
    isCloaked: boolean;
    dataManagementStart?: DataManagementStart;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
    subView,
    setSubView,
    closeSubView,
    setView,
    isCloaked,
    dataManagementStart
}) => {
    const { settings, actions, periods, model } = useMooneva();
    const { updateSettings, updatePeriodWithdrawalBleed } = actions;

    return (
        <ScreenWrapper>
            <div className="flex-1 flex flex-col overflow-hidden bg-[#fcfaf6]">
                <Settings
                    settings={settings}
                    onUpdate={updateSettings}
                    subView={subView}
                    onSubViewChange={(sub) => (sub === 'main' ? closeSubView() : setSubView(sub))}
                    periods={periods}
                    onUpdatePeriodWithdrawalBleed={updatePeriodWithdrawalBleed}
                    onViewChange={setView}
                    runBackupNow={actions.runBackupNow}
                    pregnancyAwaitingPeriod={model.pregnancySpans.some(sp => sp.awaitingPeriod)}
                    adaptiveApplied={model.cycleModel.adaptiveApplied}
                    pregnancySpans={model.pregnancySpans}
                    onMarkPregnancy={actions.markPregnancy}
                    dataManagementStart={dataManagementStart}
                />
            </div>

            <BottomNav
                currentView="settings"
                onViewChange={(v) => {
                    setSubView('main');
                    setView(v);
                }}
                onSettingsClick={() => {
                    // already on settings
                    setSubView('main');
                }}
                isCloaked={isCloaked}
            />
        </ScreenWrapper>
    );
};
