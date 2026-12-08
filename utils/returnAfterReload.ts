// Restore and import reload the app so every screen reads the new data. A reload resets
// navigation to the calendar, so the person would land on Home after closing the result
// dialog. This flag (sessionStorage: survives a reload, gone when the app is closed) lets
// useAppNavigation start on Settings > Data Management instead.
export const RETURN_TO_DATA_MANAGEMENT_KEY = 'mooneva_return_to_data_management';

export const reloadBackToDataManagement = (): void => {
    try {
        sessionStorage.setItem(RETURN_TO_DATA_MANAGEMENT_KEY, '1');
    } catch {
        // best effort: without it the app just opens on Home
    }
    window.location.reload();
};

export const shouldReturnToDataManagement = (): boolean => {
    try {
        return sessionStorage.getItem(RETURN_TO_DATA_MANAGEMENT_KEY) === '1';
    } catch {
        return false;
    }
};

export const clearReturnToDataManagement = (): void => {
    try {
        sessionStorage.removeItem(RETURN_TO_DATA_MANAGEMENT_KEY);
    } catch {
        // best effort
    }
};
