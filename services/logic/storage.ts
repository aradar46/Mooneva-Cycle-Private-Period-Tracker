/**
 * Data storage and settings management.
 * Handles encryption, legacy migrations, and schema versioning.
 */

import { INITIAL_SYMPTOMS } from '../../types';
import { repairLogNames } from './logNames';
import { isSavedGoal } from './goal';
import { parseExternalImport, type ExternalImportResult } from './importers';
import type {
    AppSettings,
    BackupData,
    ContraceptionReminder,
    DailyLog,
    PeriodRecord,
} from '../../types';
import Logger from '../logger';

import { Capacitor } from '@capacitor/core';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { normalizeFirstDayOfWeek } from '../../utils/weekStart';
import { readBlob, removeBlob, setBlobValidator, writeBlob } from './blobStore';

// --- Constants ---
const STORAGE_KEY_ENCRYPTED = 'mooneva_data_enc';
const STORAGE_KEY_PERIODS = 'mooneva_periods_enc';
const STORAGE_KEY_LEGACY = 'mooneva_data';
const SETTINGS_KEY = 'mooneva_settings'; // legacy plaintext, migrated on load
const SETTINGS_KEY_ENCRYPTED = 'mooneva_settings_enc';
const PBKDF2_ITERATIONS_DEVICE = 100000;
const PBKDF2_ITERATIONS_BACKUP_V1 = 100000;
// OWASP-recommended minimum for PBKDF2-HMAC-SHA256. Backups are the only
// password-derived keys in the app, so the iteration count actually matters here.
const PBKDF2_ITERATIONS_BACKUP_V2 = 600000;
const BACKUP_VERSION = 2;
const DEVICE_SECRET_KEY = 'mooneva_device_secret';
export const LAB_STORAGE_KEY = 'mooneva_lab_enc';

const BACKUP_SECURITY_SETTING_KEYS = ['pin', 'pinHash', 'pinSalt', 'lockTimeout'] as const;

/**
 * Auto-backup settings describe *this* device's destination folder and its
 * bookkeeping. A SAF tree URI or iOS bookmark is meaningless on another device,
 * so they are excluded from backups and preserved across a restore.
 */
const AUTO_BACKUP_SETTING_KEYS = [
    'autoBackupEnabled',
    'autoBackupEncrypted',
    'autoBackupTarget',
    'autoBackupTargetLabel',
    'autoBackupLastRunAt',
    'autoBackupLastFingerprint',
    'autoBackupLastError',
    // Not auto-backup, but the same kind of device bookkeeping: a date restored from another phone would lie.
    'lastManualBackupAt',
] as const;

/** Settings that belong to the device rather than to the data. */
const DEVICE_LOCAL_SETTING_KEYS = [...BACKUP_SECURITY_SETTING_KEYS, ...AUTO_BACKUP_SETTING_KEYS] as const;

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }

    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
};

const isContraceptionReminder = (value: unknown): value is ContraceptionReminder => {
    if (!isPlainRecord(value)) {
        return false;
    }

    if (
        !Object.hasOwn(value, 'enabled') ||
        typeof value.enabled !== 'boolean' ||
        !Object.hasOwn(value, 'method') ||
        typeof value.method !== 'string' ||
        !Object.hasOwn(value, 'time') ||
        typeof value.time !== 'string'
    ) {
        return false;
    }

    if (value.method === 'pill') {
        return !Object.hasOwn(value, 'repeatUntilTaken') || typeof value.repeatUntilTaken === 'boolean';
    }

    if (value.method === 'patch' || value.method === 'ring') {
        return Object.hasOwn(value, 'anchorDate') && typeof value.anchorDate === 'string';
    }

    if (value.method === 'injection' || value.method === 'iud' || value.method === 'implant') {
        if (!Object.hasOwn(value, 'nextDate') || typeof value.nextDate !== 'string') {
            return false;
        }

        if (Object.hasOwn(value, 'stringCheck') && typeof value.stringCheck !== 'boolean') {
            return false;
        }

        if (!Object.hasOwn(value, 'warningDays')) {
            return true;
        }

        return typeof value.warningDays === 'number' &&
            Number.isInteger(value.warningDays) &&
            value.warningDays >= 0 &&
            value.warningDays <= 365;
    }

    return false;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += 0x8000) {
        chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
    }
    return btoa(chunks.join(''));
};

/**
 * Older logs stored `mood` as a single string; it has been an array of MOOD_OPTIONS
 * ids for a long time. Normalising here means every reader can assume string[] rather
 * than repeating an Array.isArray dance, and the declared type can finally be honest.
 */
const migrateMoodToArray = (logs: Record<string, DailyLog>): Record<string, DailyLog> => {
    for (const log of Object.values(logs)) {
        const raw: unknown = (log as { mood?: unknown })?.mood;
        if (raw !== undefined && !Array.isArray(raw)) {
            (log as { mood?: string[] }).mood = raw ? [String(raw)] : [];
        }
    }
    return logs;
};

/**
 * Imports used to store lowercase symptom ids ("cramps") while the log UI stores labels
 * ("Cramps"). Rewrites built-in names to the stored form; unknown (custom) names stay.
 * Returns whether anything changed so the caller can persist only then.
 */
const repairBuiltInNames = (logs: Record<string, DailyLog>): boolean => {
    let changed = false;
    for (const log of Object.values(logs)) if (log && repairLogNames(log)) changed = true;
    return changed;
};

export const loadData = async (): Promise<Record<string, DailyLog>> => {
    const encryptedBase64 = await readBlob(STORAGE_KEY_ENCRYPTED);

    if (!encryptedBase64) {
        // Check for legacy unencrypted data
        const legacyData = localStorage.getItem(STORAGE_KEY_LEGACY);
        if (legacyData) {
            let parsed: Record<string, DailyLog>;
            try {
                parsed = migrateMoodToArray(JSON.parse(legacyData));
                repairBuiltInNames(parsed);
            } catch (e) {
                Logger.error("Failed to migrate legacy data:", e);
                return {};
            }
            // Outside the catch on purpose: a failed encrypted write keeps the legacy key and fails
            // the load, so the caller's load-failure guard blocks writes instead of saving {} over it.
            await saveData(parsed);
            localStorage.removeItem(STORAGE_KEY_LEGACY);
            return parsed;
        }
        return {};
    }

    try {
        const masterKey = await getDeviceMasterKey();
        const combined = Uint8Array.from(atob(encryptedBase64), c => c.charCodeAt(0));
        const iv = combined.slice(0, 12);
        const data = combined.slice(12);

        const decrypted = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv },
            masterKey,
            data
        );

        const decoder = new TextDecoder();
        const parsed = migrateMoodToArray(JSON.parse(decoder.decode(decrypted)));
        if (repairBuiltInNames(parsed)) await saveData(parsed).catch(() => undefined); // saveData already logs; a failed write must not block loading

        // In a future update, we can handle DATA_SCHEMA_VERSION migrations here
        return parsed;
    } catch (e) {
        Logger.error("Failed to decrypt local data:", e);
        throw e;
    }
};

// Once a wipe starts, a debounced save that fires during its awaits must not write the old data
// back under the key the wipe just removed. The wipe ends in a page reload, which clears this.
let wiping = false;
/** True once wipeAllData has started. The Lab store checks it before its own write. */
export const isWiping = (): boolean => wiping;
/** Test-only: the real flag resets with the page reload that ends a wipe. */
export const __resetWipingForTests = (): void => { wiping = false; };

export const saveData = async (data: Record<string, DailyLog>) => {
    if (wiping) return;
    try {
        const masterKey = await getDeviceMasterKey();
        const encoder = new TextEncoder();

        // We could wrap the data in a metadata object with versioning
        const payload = JSON.stringify(data);

        const encodedData = encoder.encode(payload);
        const iv = crypto.getRandomValues(new Uint8Array(12));

        const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            masterKey,
            encodedData
        );

        const combined = new Uint8Array(iv.length + encrypted.byteLength);
        combined.set(iv);
        combined.set(new Uint8Array(encrypted), iv.length);

        const base64 = bytesToBase64(combined);
        if (wiping) return;
        await writeBlob(STORAGE_KEY_ENCRYPTED, base64);
    } catch (e) {
        Logger.error("Failed to save encrypted data:", e);
        throw e;
    }
};

export const DEFAULT_SETTINGS: AppSettings = {
    discreteMode: false,
    darkNeumorphism: false,
    userName: 'User',
    onboardingCompleted: false,
    symptoms: INITIAL_SYMPTOMS,
    predictionsPaused: false,
    isOnBirthControl: false,
    // Prediction Settings
    cycleLength: 28,
    periodLength: 5,
    lutealPhaseLength: 14,
    pmsLength: 3,
    showFertileWindow: true,
    hideFertilityLevel: false,
    showPMS: true, // #20
    adaptivePrediction: false
};

export const loadSettings = async (): Promise<AppSettings> => {
    const defaults = DEFAULT_SETTINGS;

    const encryptedBase64 = await readBlob(SETTINGS_KEY_ENCRYPTED);
    let settings: string | null = null;

    if (encryptedBase64) {
        try {
            const masterKey = await getDeviceMasterKey();
            const combined = Uint8Array.from(atob(encryptedBase64), c => c.charCodeAt(0));
            const iv = combined.slice(0, 12);
            const data = combined.slice(12);
            const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, masterKey, data);
            settings = new TextDecoder().decode(decrypted);
        } catch (e) {
            Logger.error("Failed to decrypt settings:", e);
            throw e;
        }
    } else {
        settings = localStorage.getItem(SETTINGS_KEY);
    }

    if (settings) {
        let migrated: AppSettings | null;
        try {
            const parsed: unknown = JSON.parse(settings);
            if (!isPlainRecord(parsed)) {
                return defaults;
            }

            // Legacy migrations
            if (parsed.theme === 'discrete' || parsed.cloakedMode) {
                parsed.discreteMode = true;
            }

            // The length kept aside for birth control is put back into cycleLength later: drop anything that isn't one.
            if (Object.hasOwn(parsed, 'cycleLengthBeforeBirthControl') &&
                !(Number.isInteger(parsed.cycleLengthBeforeBirthControl) && (parsed.cycleLengthBeforeBirthControl as number) > 0)) {
                delete parsed.cycleLengthBeforeBirthControl;
            }

            // A goal that can't be saved (a newer version's, a hand-edited backup) is dropped: the app then works one out.
            if (Object.hasOwn(parsed, 'goal') && !isSavedGoal(parsed.goal)) {
                delete parsed.goal;
            }

            const normalizedFirstDayOfWeek = normalizeFirstDayOfWeek(parsed.firstDayOfWeek);
            if (normalizedFirstDayOfWeek) {
                parsed.firstDayOfWeek = normalizedFirstDayOfWeek;
            } else {
                delete parsed.firstDayOfWeek;
            }

            const hasModernProfile = Object.hasOwn(parsed, 'contraceptionReminder');
            const modernProfile = hasModernProfile &&
                isContraceptionReminder(parsed.contraceptionReminder)
                ? parsed.contraceptionReminder
                : undefined;

            const normalizedSettings: AppSettings = {
                ...defaults,
                ...parsed
            };

            if (hasModernProfile) {
                delete normalizedSettings.contraceptionReminder;
            }
            if (modernProfile) {
                normalizedSettings.contraceptionReminder = modernProfile;
            }

            const hasValidLegacyPillSetting =
                (Object.hasOwn(parsed, 'reminderPillDaily') &&
                    typeof parsed.reminderPillDaily === 'boolean') ||
                (Object.hasOwn(parsed, 'reminderPillDailyTime') &&
                    typeof parsed.reminderPillDailyTime === 'string');
            if (!modernProfile && hasValidLegacyPillSetting) {
                normalizedSettings.contraceptionReminder = {
                    enabled: Object.hasOwn(parsed, 'reminderPillDaily') &&
                        typeof parsed.reminderPillDaily === 'boolean'
                        ? parsed.reminderPillDaily
                        : false,
                    method: 'pill',
                    time: Object.hasOwn(parsed, 'reminderPillDailyTime') &&
                        typeof parsed.reminderPillDailyTime === 'string'
                        ? parsed.reminderPillDailyTime
                        : '09:00',
                };
            }

            migrated = encryptedBase64 ? null : normalizedSettings;
            if (!migrated) return normalizedSettings;
        } catch (e) {
            Logger.error("Failed to load settings:", e);
            return defaults;
        }
        // First read of a legacy plaintext blob: persist encrypted, drop the plaintext copy.
        // Outside the catch on purpose: a failed write must not fall back to defaults (a legacy PIN
        // would be lost), so it throws and the caller's load-failure guard blocks writes.
        await saveSettings(migrated);
        localStorage.removeItem(SETTINGS_KEY);
        return migrated;
    }

    return defaults;
};

export const saveSettings = async (settings: AppSettings): Promise<void> => {
    if (wiping) return;
    try {
        const masterKey = await getDeviceMasterKey();
        const encoder = new TextEncoder();
        const encodedData = encoder.encode(JSON.stringify(settings));
        const iv = crypto.getRandomValues(new Uint8Array(12));

        const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            masterKey,
            encodedData
        );

        const combined = new Uint8Array(iv.length + encrypted.byteLength);
        combined.set(iv);
        combined.set(new Uint8Array(encrypted), iv.length);

        if (wiping) return;
        await writeBlob(SETTINGS_KEY_ENCRYPTED, bytesToBase64(combined));
    } catch (e) {
        Logger.error("Failed to save encrypted settings:", e);
        throw e;
    }
};

/** Encrypt a string with the device key. Same iv + ciphertext base64 format as saveData. Used by Lab. */
export const encryptString = async (plain: string): Promise<string> => {
    const masterKey = await getDeviceMasterKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, masterKey, new TextEncoder().encode(plain));
    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);
    return bytesToBase64(combined);
};

/** Inverse of encryptString. Throws when the key or the data is wrong. */
export const decryptString = async (b64: string): Promise<string> => {
    const masterKey = await getDeviceMasterKey();
    const combined = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, masterKey, combined.slice(12));
    return new TextDecoder().decode(decrypted);
};

// How the blob store tells a complete leftover `.tmp` file from a half-written one (blobStore.ts).
// Encrypted blobs: complete when they decrypt. Throws, rather than answering, when the device key
// itself can't be read, so a good file is never thrown away because of a Keychain glitch.
const decryptsWithDeviceKey = async (b64: string): Promise<boolean> => {
    const masterKey = await getDeviceMasterKey();
    try {
        const combined = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12) }, masterKey, combined.slice(12));
        return true;
    } catch {
        return false;
    }
};
for (const key of [STORAGE_KEY_ENCRYPTED, STORAGE_KEY_PERIODS, SETTINGS_KEY_ENCRYPTED, LAB_STORAGE_KEY]) {
    setBlobValidator(key, decryptsWithDeviceKey);
}
// Device secret fallbacks are hex strings: 32 random bytes, and 16 for the salt.
setBlobValidator(DEVICE_SECRET_KEY, async v => /^[0-9a-f]{64}$/.test(v));
setBlobValidator(`${DEVICE_SECRET_KEY}_salt`, async v => /^[0-9a-f]{32}$/.test(v));

/** Deletes everything. Reloads the app at the end unless the caller wants to say something first (`reload: false`) and reloads itself. */
export const wipeAllData = async (options: { reload?: boolean } = {}) => {
    wiping = true;
    localStorage.removeItem(STORAGE_KEY_LEGACY);
    localStorage.removeItem(SETTINGS_KEY);
    // Files, leftover .tmp files and any old localStorage copies; device secret fallbacks included.
    await Promise.all([STORAGE_KEY_ENCRYPTED, SETTINGS_KEY_ENCRYPTED, STORAGE_KEY_PERIODS, LAB_STORAGE_KEY,
        DEVICE_SECRET_KEY, `${DEVICE_SECRET_KEY}_salt`].map(key => removeBlob(key).catch(e => {
        Logger.error(`Wipe could not remove ${key}`, e);
    })));
    try {
        await SecureStoragePlugin.remove({ key: DEVICE_SECRET_KEY });
        await SecureStoragePlugin.remove({ key: `${DEVICE_SECRET_KEY}_salt` });
    } catch (e) {
        // SecureStorage may not be available on web
    }
    // Best effort: pending Lab reminders (ids 140-143) must not outlive the data they were built from.
    try {
        if (Capacitor.isNativePlatform()) {
            const [{ LocalNotifications }, { LAB_REMINDER_ID, LAB_OVERDUE_REMINDERS }] = await Promise.all([
                import('@capacitor/local-notifications'),
                import('../notifications'),
            ]);
            await LocalNotifications.cancel({ notifications: [LAB_REMINDER_ID, ...LAB_OVERDUE_REMINDERS.map(o => o.id)].map(id => ({ id })) });
        }
    } catch (e) {
        // Notifications may not be available on web
    }
    // Settings are gone after this, so the Settings toggle that would otherwise
    // clear the auto-backup password becomes unreachable. This is the last chance
    // to stop the key to the backup files outliving the data it protects.
    await clearAutoBackupPassword();
    cachedMasterKeyPromise = null;
    if (options.reload !== false) window.location.reload();
};

// --- Period Storage ---
export const loadPeriods = async (): Promise<PeriodRecord[]> => {
    const encryptedBase64 = await readBlob(STORAGE_KEY_PERIODS);
    if (!encryptedBase64) return [];

    try {
        const masterKey = await getDeviceMasterKey();
        const combined = Uint8Array.from(atob(encryptedBase64), c => c.charCodeAt(0));
        const iv = combined.slice(0, 12);
        const data = combined.slice(12);

        const decrypted = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv },
            masterKey,
            data
        );

        const decoder = new TextDecoder();
        return JSON.parse(decoder.decode(decrypted));
    } catch (e) {
        Logger.error("Failed to decrypt periods:", e);
        throw e;
    }
};

export const savePeriods = async (periods: PeriodRecord[]) => {
    if (wiping) return;
    try {
        const masterKey = await getDeviceMasterKey();
        const encoder = new TextEncoder();
        const payload = JSON.stringify(periods);
        const encodedData = encoder.encode(payload);
        const iv = crypto.getRandomValues(new Uint8Array(12));

        const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            masterKey,
            encodedData
        );

        const combined = new Uint8Array(iv.length + encrypted.byteLength);
        combined.set(iv);
        combined.set(new Uint8Array(encrypted), iv.length);

        const base64 = bytesToBase64(combined);
        if (wiping) return;
        await writeBlob(STORAGE_KEY_PERIODS, base64);
    } catch (e) {
        Logger.error("Failed to save encrypted periods:", e);
        throw e;
    }
};

// --- Crypto & Security (Merged) ---

const isKeyNotFoundError = (e: unknown): boolean => {
    const message = typeof e === 'string' ? e : e instanceof Error ? e.message : '';
    return message.toLowerCase().includes('does not exist');
};

/** Keystore/Keychain entry holding the automatic-backup password. */
export const AUTO_BACKUP_PASSWORD_KEY = 'mooneva_auto_backup_password';

/**
 * The automatic-backup password, unlike the device secret, has no localStorage
 * fallback. The device secret can fall back because it is useless without the
 * app's own storage; this password decrypts a file the user deliberately writes
 * to shared storage, so writing it in plaintext would defeat the encryption.
 * If the Keystore cannot hold it, auto-backup must not be enabled at all.
 */
export const writeAutoBackupPassword = async (password: string): Promise<void> => {
    try {
        await SecureStoragePlugin.set({ key: AUTO_BACKUP_PASSWORD_KEY, value: password });
    } catch (e) {
        Logger.warn('Secure storage unavailable; refusing to persist the auto-backup password', e);
        throw new Error('Unable to store the backup password: secure storage is unavailable on this device');
    }
};

export const readAutoBackupPassword = async (): Promise<string | null> => {
    try {
        const result = await SecureStoragePlugin.get({ key: AUTO_BACKUP_PASSWORD_KEY });
        return result.value;
    } catch (e) {
        if (isKeyNotFoundError(e)) return null;
        Logger.warn('Ambiguous secure-storage read failure for the auto-backup password', e);
        throw new Error('Unable to read the backup password: secure storage error');
    }
};

export const clearAutoBackupPassword = async (): Promise<void> => {
    try {
        await SecureStoragePlugin.remove({ key: AUTO_BACKUP_PASSWORD_KEY });
    } catch (e) {
        if (isKeyNotFoundError(e)) return;
        Logger.warn('Failed to clear the auto-backup password', e);
    }
};

/**
 * Reads one device-secret part: secure storage first, the app-storage fallback (blobStore)
 * second (the same place writeDeviceSecretPart falls back to when set() fails).
 * Throws on an ambiguous secure-storage error with no local fallback, rather than
 * letting the caller treat it as "absent" and mint (and overwrite) a new secret.
 */
const readDeviceSecretPart = async (key: string): Promise<string | null> => {
    try {
        const result = await SecureStoragePlugin.get({ key });
        return result.value;
    } catch (e) {
        const local = await readBlob(key);
        if (local) return local;
        if (isKeyNotFoundError(e)) return null;
        Logger.warn(`Ambiguous secure-storage read failure for ${key}`, e);
        throw new Error(`Unable to read ${key}: secure storage error and no local fallback`);
    }
};

const writeDeviceSecretPart = async (key: string, value: string): Promise<void> => {
    try {
        await SecureStoragePlugin.set({ key, value });
    } catch (e) {
        Logger.warn(`Secure storage unavailable, falling back to app storage for ${key}`);
        await writeBlob(key, value);
    }
};

const deriveDeviceMasterKey = async (): Promise<CryptoKey> => {
    let secret = await readDeviceSecretPart(DEVICE_SECRET_KEY);
    if (!secret) {
        secret = Array.from(crypto.getRandomValues(new Uint8Array(32)))
            .map(b => b.toString(16).padStart(2, '0')).join('');
        await writeDeviceSecretPart(DEVICE_SECRET_KEY, secret);
    }

    let saltStr = await readDeviceSecretPart(`${DEVICE_SECRET_KEY}_salt`);
    if (!saltStr) {
        saltStr = Array.from(crypto.getRandomValues(new Uint8Array(16)))
            .map(b => b.toString(16).padStart(2, '0')).join('');
        await writeDeviceSecretPart(`${DEVICE_SECRET_KEY}_salt`, saltStr);
    }

    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        encoder.encode(secret),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
    );

    return await crypto.subtle.deriveKey(
        {
            name: "PBKDF2",
            salt: encoder.encode(saltStr),
            iterations: PBKDF2_ITERATIONS_DEVICE,
            hash: "SHA-256"
        },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
};

// The device secret + salt never change once written, so the derived key is
// always identical - deriving it fresh on every save/load is pure wasted CPU
// (100k PBKDF2 rounds each time). Cache the promise, not just the resolved
// key, so concurrent calls before the first derivation resolves share one
// derivation instead of racing to start their own.
let cachedMasterKeyPromise: Promise<CryptoKey> | null = null;

const getDeviceMasterKey = async (): Promise<CryptoKey> => {
    if (!cachedMasterKeyPromise) {
        cachedMasterKeyPromise = deriveDeviceMasterKey().catch((e) => {
            // Don't let a transient failure (e.g. secure storage glitch) wedge
            // every future save/load for the rest of the session.
            cachedMasterKeyPromise = null;
            throw e;
        });
    }
    return cachedMasterKeyPromise;
};

/** Test-only: clears the cached key so each test can start from a fresh derivation. */
export const __resetDeviceMasterKeyCacheForTests = (): void => {
    cachedMasterKeyPromise = null;
};

/**
 * Backups contain health data and app preferences, but must not contain the
 * credentials or lock policy belonging to the device that created them.
 */
export const sanitizeSettingsForBackup = (settings: AppSettings): AppSettings => {
    const safeSettings = { ...settings };
    for (const key of DEVICE_LOCAL_SETTING_KEYS) {
        delete safeSettings[key];
    }
    return safeSettings;
};

/**
 * Restore normal preferences from a backup while keeping this device's
 * security settings. This also handles older backups that still contain the
 * security fields.
 */
export const mergeRestoredSettings = (
    restoredSettings: AppSettings,
    currentSettings: AppSettings,
): AppSettings => {
    const safeSettings = sanitizeSettingsForBackup(restoredSettings);

    for (const key of DEVICE_LOCAL_SETTING_KEYS) {
        if (Object.hasOwn(currentSettings, key)) {
            Object.assign(safeSettings, { [key]: currentSettings[key] });
        }
    }

    // A backup from before Lab has no labEnabled: keep this device's choice.
    if (!Object.hasOwn(restoredSettings, 'labEnabled') && Object.hasOwn(currentSettings, 'labEnabled')) {
        safeSettings.labEnabled = currentSettings.labEnabled;
    }

    return safeSettings;
};

/**
 * Why a backup file could not be read. The message is English (logs, tests); the screen turns the code
 * into a translated sentence.
 */
export type BackupErrorCode =
    | 'not_backup'          // empty, text, or JSON that is not a Mooneva backup
    | 'unsupported_version' // binary file with a version byte this app does not know (newer app?)
    | 'password_needed'     // encrypted, and no password was given
    | 'wrong_password'      // encrypted, and the password (or the file) is wrong
    | 'too_large';

export class BackupError extends Error {
    readonly code: BackupErrorCode;
    constructor(code: BackupErrorCode, message: string) {
        super(message);
        this.name = 'BackupError';
        this.code = code;
    }
}

const NOT_A_BACKUP_MESSAGE = 'Invalid file format. This is not a Mooneva backup.';

export const generateEncryptedBackup = async (data: BackupData, password: string): Promise<Blob> => {
    const version = new Uint8Array([BACKUP_VERSION]);
    const textEncoder = new TextEncoder();
    const backupData: BackupData = data.settings
        ? { ...data, settings: sanitizeSettingsForBackup(data.settings) }
        : data;
    const encodedData = textEncoder.encode(JSON.stringify(backupData));
    const salt = crypto.getRandomValues(new Uint8Array(16));

    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        textEncoder.encode(password),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
    );

    const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: PBKDF2_ITERATIONS_BACKUP_V2, hash: "SHA-256" },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"]
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedContent = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv },
        key,
        encodedData
    );

    return new Blob(
        [version, salt, iv, new Uint8Array(encryptedContent)],
        { type: 'application/octet-stream' }
    );
};

export const decryptBackup = async (file: File, password: string): Promise<BackupData> => {
    const buffer = await file.arrayBuffer();
    const view = new Uint8Array(buffer);

    const version = view[0];
    if (version !== 1 && version !== 2) {
        throw new BackupError('unsupported_version', `Unsupported backup version (v${version}). Please update the app to import this backup.`);
    }
    const offset = 1;

    // v2 raised the iteration count; older backups must still decrypt with theirs.
    const iterations = version === 2
        ? PBKDF2_ITERATIONS_BACKUP_V2
        : PBKDF2_ITERATIONS_BACKUP_V1;

    const salt = buffer.slice(offset, offset + 16);
    const iv = buffer.slice(offset + 16, offset + 28);
    const data = buffer.slice(offset + 28);

    const textEncoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        textEncoder.encode(password),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
    );

    const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
    );

    try {
        const decrypted = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: new Uint8Array(iv) },
            key,
            data
        );
        const textDecoder = new TextDecoder();
        return JSON.parse(textDecoder.decode(decrypted));
    } catch (e) {
        throw new BackupError('wrong_password', "Incorrect password or damaged file. Please verify your password and try again.");
    }
};

export const generateBackup = async (data: BackupData, password?: string): Promise<{ blob: Blob, filename: string }> => {
    if (password) {
        const blob = await generateEncryptedBackup(data, password);
        return { blob, filename: 'mooneva-backup.enc' };
    } else {
        const backupData: BackupData = data.settings
            ? { ...data, settings: sanitizeSettingsForBackup(data.settings) }
            : data;
        const json = JSON.stringify(backupData, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        return { blob, filename: 'mooneva-backup.json' };
    }
};

const readBlobAsText = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsText(blob);
    });
};

const readBlobAsArrayBuffer = (blob: Blob): Promise<ArrayBuffer> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
    });
};

// Generous cap for years of daily logs as JSON/encrypted text; guards against
// an oversized file hanging the device on decrypt/parse. Shared with the
// other-app import path, which reads whole files the same way.
export const MAX_IMPORT_FILE_SIZE_BYTES = 50 * 1024 * 1024;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isValidBackupShape = (value: unknown): value is BackupData =>
    isPlainObject(value) && isPlainObject(value.data) && isPlainObject(value.settings);

/** An encrypted backup is a version byte (1 or 2), a 16-byte salt, a 12-byte IV, then AES-GCM data (16-byte tag at least). */
const ENCRYPTED_BACKUP_MIN_BYTES = 1 + 16 + 12 + 16;

/**
 * Reads a backup file and works out by itself whether it is encrypted. Encrypted files start with a version
 * byte (1 or 2); plain ones are JSON text, which never starts with those bytes. Everything the app has ever
 * written restores here: encrypted v1 and v2, and plain JSON with or without `periods`, `lab` or `timestamp`.
 * Encrypted without a password throws 'password_needed'; the caller asks for one and calls again.
 */
export const restoreBackup = async (file: File, password?: string): Promise<BackupData> => {
    if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
        throw new BackupError('too_large', "Backup file is too large (max 50MB).");
    }
    if (file.size === 0) {
        throw new BackupError('not_backup', NOT_A_BACKUP_MESSAGE);
    }

    const first = new Uint8Array(await readBlobAsArrayBuffer(file.slice(0, 1)))[0];
    let restored: unknown;
    if ((first === 1 || first === 2) && file.size >= ENCRYPTED_BACKUP_MIN_BYTES) {
        if (!password) throw new BackupError('password_needed', 'This backup is encrypted. A password is needed.');
        restored = await decryptBackup(file, password);
    } else {
        let text: string;
        try {
            text = await readBlobAsText(file);
            // A byte order mark (some editors add one) is not part of the JSON.
            restored = JSON.parse(text.replace(/^\uFEFF/, ''));
        } catch {
            // Not JSON. A low control byte means binary from some other version; anything else is just not ours.
            const looksBinary = first < 32 && first !== 1 && first !== 2 && first !== 9 && first !== 10 && first !== 13;
            throw looksBinary
                ? new BackupError('unsupported_version', `Unsupported backup version (v${first}). Please update the app to import this backup.`)
                : new BackupError('not_backup', NOT_A_BACKUP_MESSAGE);
        }
    }

    if (!isValidBackupShape(restored)) {
        throw new BackupError('not_backup', NOT_A_BACKUP_MESSAGE);
    }
    return restored;
};

export type DataFileKind =
    | { kind: 'mooneva'; encrypted: boolean }
    | { kind: 'other_app'; source: ExternalImportResult['source'] }
    | { kind: 'unknown' };

/**
 * What a picked file is, by the same rules Restore and Import use, so a file picked under the
 * wrong one can be sent to the other. Reads only; never throws.
 */
export const identifyDataFile = async (file: File): Promise<DataFileKind> => {
    if (file.size === 0 || file.size > MAX_IMPORT_FILE_SIZE_BYTES) return { kind: 'unknown' };
    try {
        const first = new Uint8Array(await readBlobAsArrayBuffer(file.slice(0, 1)))[0];
        if ((first === 1 || first === 2) && file.size >= ENCRYPTED_BACKUP_MIN_BYTES) return { kind: 'mooneva', encrypted: true };
        const text = (await readBlobAsText(file)).replace(/^\uFEFF/, '');
        try {
            if (isValidBackupShape(JSON.parse(text))) return { kind: 'mooneva', encrypted: false };
        } catch { /* not JSON: may still be a CSV export */ }
        const other = parseExternalImport(text);
        return other ? { kind: 'other_app', source: other.source } : { kind: 'unknown' };
    } catch {
        return { kind: 'unknown' };
    }
};

// --- Backup Sharing (Merged) ---

/**
 * 'shared': handed to the system share sheet (we cannot see where the user saved it).
 * 'downloaded': the browser was asked to download it (no share sheet here, or the share call failed); we cannot see the result either.
 * 'cancelled': the share sheet was dismissed. Capacitor's Share rejects with "Share canceled" on iOS and Android, which is
 * the only way to tell a dismissal from a failure, so nothing is downloaded behind the user's back.
 */
export const shareOrDownloadBackup = async (blob: Blob, filename = 'mooneva-backup.enc'): Promise<'shared' | 'downloaded' | 'cancelled'> => {
    try {
        // Convert Blob to Base64 for Capacitor
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        await new Promise<void>((resolve, reject) => {
            reader.onload = () => resolve();
            reader.onerror = () => reject(reader.error ?? new Error('Failed to read backup file'));
        });
        const base64Data = (reader.result as string).split(',')[1];

        // Write file to Cache Directory
        const result = await Filesystem.writeFile({
            path: filename,
            data: base64Data,
            directory: Directory.Cache,
        });

        // Clean up the temporary cache export file after sharing
        const cleanUpLater = () => setTimeout(async () => {
            try {
                await Filesystem.deleteFile({
                    path: filename,
                    directory: Directory.Cache,
                });
            } catch {
                // Best effort cleanup
            }
        }, 60000);

        // Share the File URI
        try {
            await Share.share({
                title: 'Mooneva Backup',
                text: filename.endsWith('.enc') ? 'Keep this file safe! It is encrypted with your password.' : 'Mooneva backup file.',
                files: [result.uri],
            });
        } catch (shareError) {
            if (/cancel/i.test(shareError instanceof Error ? shareError.message : String(shareError))) {
                cleanUpLater();
                return 'cancelled';
            }
            throw shareError;
        }
        cleanUpLater();

        return 'shared';
    } catch (e) {
        // Fallback to classic download (Browsers / Desktop)
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return 'downloaded';
    }
};

export const cleanupStaleBackupFiles = async () => {
    try {
        const files = await Filesystem.readdir({
            path: '',
            directory: Directory.Cache,
        });
        for (const file of files.files) {
            if (file.name.startsWith('mooneva-backup')) {
                try {
                    await Filesystem.deleteFile({
                        path: file.name,
                        directory: Directory.Cache,
                    });
                } catch {
                    // Ignore individual removal errors
                }
            }
        }
    } catch {
        // Cache directory read not supported on web
    }
};
