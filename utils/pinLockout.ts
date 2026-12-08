// Wrong-PIN counter shared by the lock screen and the "remove PIN" check in Settings,
// so guessing in either place counts toward the same 30 s lockout. Stored in localStorage
// so a reload does not reset it.
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_SECONDS = 30;

const PIN_LOCKOUT_KEY = 'mooneva_pin_lockout';

export interface PinLockoutState {
    attempts: number;
    lockedUntil: number;
}

export const readLockoutState = (): PinLockoutState => {
    try {
        const raw = localStorage.getItem(PIN_LOCKOUT_KEY);
        if (!raw) return { attempts: 0, lockedUntil: 0 };
        const parsed = JSON.parse(raw);
        return {
            attempts: typeof parsed.attempts === 'number' ? parsed.attempts : 0,
            lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
        };
    } catch {
        return { attempts: 0, lockedUntil: 0 };
    }
};

export const writeLockoutState = (state: PinLockoutState) => {
    try {
        localStorage.setItem(PIN_LOCKOUT_KEY, JSON.stringify(state));
    } catch {
        // best effort
    }
};

export const clearLockoutState = () => {
    try {
        localStorage.removeItem(PIN_LOCKOUT_KEY);
    } catch {
        // best effort
    }
};

/** Seconds left on a running lockout, 0 if none. */
export const lockoutSecondsLeft = (): number => {
    const { lockedUntil } = readLockoutState();
    return lockedUntil > Date.now() ? Math.ceil((lockedUntil - Date.now()) / 1000) : 0;
};

/** Tries left to show when a count is already stored (no count, or a running lockout: none). */
export const storedTriesLeft = (): number | null => {
    const { attempts } = readLockoutState();
    return attempts > 0 && attempts < MAX_FAILED_ATTEMPTS ? MAX_FAILED_ATTEMPTS - attempts : null;
};

/** Counts one wrong PIN. Returns the lockout seconds if this one triggered it, else the tries left. */
export const recordWrongPin = (): { lockedFor: number; triesLeft: number | null } => {
    const nextAttempts = readLockoutState().attempts + 1;
    if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        writeLockoutState({ attempts: 0, lockedUntil: Date.now() + LOCKOUT_DURATION_SECONDS * 1000 });
        return { lockedFor: LOCKOUT_DURATION_SECONDS, triesLeft: null };
    }
    writeLockoutState({ attempts: nextAttempts, lockedUntil: 0 });
    return { lockedFor: 0, triesLeft: MAX_FAILED_ATTEMPTS - nextAttempts };
};
