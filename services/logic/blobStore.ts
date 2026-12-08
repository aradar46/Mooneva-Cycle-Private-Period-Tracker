/**
 * Where the encrypted health data lives.
 *
 * On a phone: one file per key in the app's private Library folder (`@capacitor/filesystem`).
 * WebView localStorage, where the data used to live, may be cleared by the OS when the phone is
 * low on space; app files are not. In a browser (dev and tests): localStorage, as before.
 *
 * Moving from localStorage happens per key, the first time that key is touched, so before
 * anything reads it. The moving code must stay forever: people skip versions, and someone
 * updating from 3.1.0 years later still has their data in localStorage. A copy left in
 * localStorage means a move never finished, so it is always the one to trust: it is moved
 * again (overwriting any file) and deleted only after the file was read back identical.
 *
 * Writes go to `<key>.tmp` first and are then renamed onto `<key>`. The plugin's rename deletes
 * the old file before moving (Android and iOS), so a crash can leave only the `.tmp`: the next
 * read promotes it if it is readable, and deletes it if it is a half-written leftover.
 *
 * See project_details/data_model.md § Storage.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import Logger from '../logger';

const DIRECTORY = Directory.Library;
const FOLDER = 'mooneva';

/** Says whether a stored value is complete and readable. Throws when it cannot tell (key unavailable). */
export type BlobValidator = (value: string) => Promise<boolean>;

const validators = new Map<string, BlobValidator>();

/** Register how to check a key's value, used to decide whether a leftover `.tmp` file is complete. */
export const setBlobValidator = (key: string, validate: BlobValidator): void => {
    validators.set(key, validate);
};

const pathFor = (key: string) => `${FOLDER}/${key}`;
const tmpPathFor = (key: string) => `${FOLDER}/${key}.tmp`;

const fileExists = async (path: string): Promise<boolean> => {
    try {
        await Filesystem.stat({ path, directory: DIRECTORY });
        return true;
    } catch {
        return false;
    }
};

const readFile = async (path: string): Promise<string> => {
    const { data } = await Filesystem.readFile({ path, directory: DIRECTORY, encoding: Encoding.UTF8 });
    if (typeof data !== 'string') throw new Error(`Unexpected non-text content in ${path}`);
    return data;
};

const deleteIfExists = async (path: string): Promise<void> => {
    if (await fileExists(path)) await Filesystem.deleteFile({ path, directory: DIRECTORY });
};

/** Write `<key>.tmp`, then rename it onto `<key>`. */
const writeFileSafely = async (key: string, value: string): Promise<void> => {
    await Filesystem.writeFile({ path: tmpPathFor(key), directory: DIRECTORY, data: value, encoding: Encoding.UTF8, recursive: true });
    await Filesystem.rename({ from: tmpPathFor(key), to: pathFor(key), directory: DIRECTORY, toDirectory: DIRECTORY });
};

/** A `.tmp` left by a crash: promote it if it is complete, otherwise drop it. */
const recoverTmp = async (key: string): Promise<void> => {
    if (!(await fileExists(tmpPathFor(key)))) return;
    const value = await readFile(tmpPathFor(key));
    const validate = validators.get(key);
    // No validator registered: never guess, keep the file that was there before.
    const complete = validate ? await validate(value) : false;
    if (complete) {
        await Filesystem.rename({ from: tmpPathFor(key), to: pathFor(key), directory: DIRECTORY, toDirectory: DIRECTORY });
    } else {
        await Filesystem.deleteFile({ path: tmpPathFor(key), directory: DIRECTORY });
    }
};

/** Per key, for this session: 'file' once moved (or nothing to move), 'local' when the move failed. */
const modes = new Map<string, Promise<'file' | 'local'>>();

const moveKey = async (key: string): Promise<'file' | 'local'> => {
    const local = localStorage.getItem(key);
    try {
        if (local !== null) {
            await writeFileSafely(key, local);
            const back = await readFile(pathFor(key));
            if (back !== local) throw new Error(`Read-back of ${key} does not match`);
            localStorage.removeItem(key);
        } else {
            await recoverTmp(key);
        }
        return 'file';
    } catch (e) {
        if (local === null) throw e; // nothing to fall back to: let the caller's load fail safely
        // The localStorage copy is untouched: keep using it this session, try again next launch.
        Logger.error(`Could not move ${key} to app storage; staying on localStorage for now`, e);
        return 'local';
    }
};

const modeFor = (key: string): Promise<'file' | 'local'> => {
    let mode = modes.get(key);
    if (!mode) {
        mode = moveKey(key);
        // A failure must not stick for the whole session: the next access tries again.
        mode.catch(() => modes.delete(key));
        modes.set(key, mode);
    }
    return mode;
};

/** One operation at a time per key, in call order, so quick saves cannot interleave. */
const queues = new Map<string, Promise<unknown>>();
const enqueue = <T>(key: string, op: () => Promise<T>): Promise<T> => {
    const prev = queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(op);
    queues.set(key, next);
    return next;
};

const native = () => Capacitor.isNativePlatform();

/** The stored value, or null when there is none. Throws when it cannot be read. */
export const readBlob = (key: string): Promise<string | null> => {
    if (!native()) return Promise.resolve(localStorage.getItem(key));
    return enqueue(key, async () => {
        if ((await modeFor(key)) === 'local') return localStorage.getItem(key);
        if (!(await fileExists(pathFor(key)))) return null;
        return readFile(pathFor(key));
    });
};

export const writeBlob = (key: string, value: string): Promise<void> => {
    if (!native()) {
        localStorage.setItem(key, value);
        return Promise.resolve();
    }
    return enqueue(key, async () => {
        if ((await modeFor(key)) === 'local') {
            localStorage.setItem(key, value);
            return;
        }
        await writeFileSafely(key, value);
    });
};

/** Removes the value everywhere it may be: file, leftover `.tmp`, and the old localStorage copy. */
export const removeBlob = (key: string): Promise<void> => {
    localStorage.removeItem(key);
    if (!native()) return Promise.resolve();
    return enqueue(key, async () => {
        await deleteIfExists(pathFor(key));
        await deleteIfExists(tmpPathFor(key));
        modes.set(key, Promise.resolve('file'));
    });
};

/** Test-only: forget per-session state. */
export const __resetBlobStoreForTests = (): void => {
    modes.clear();
    queues.clear();
};
