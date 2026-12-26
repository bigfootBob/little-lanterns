import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * Local-only storage for seizure video recordings.
 *
 * Videos never leave the device unless the caregiver explicitly shares one
 * (e.g. to a healthcare professional via the native share sheet). Files live
 * in a dedicated folder inside the app's document directory, and a small
 * metadata index is kept in AsyncStorage so recordings can be listed later
 * alongside the tracked episode data.
 */

export type SeizureVideo = {
    /** Child profile the recording belongs to; only shown for that child */
    childId?: string;
    /** File name inside the seizure-videos directory, e.g. "storm-2026-07-17T101530.mp4" */
    fileName: string;
    /** ISO timestamp of when the recording finished */
    recordedAt: string;
    /** Length of the recording in seconds (approximate) */
    durationSeconds: number;
    /** Seizure timer value (seconds) at the moment recording started, for context */
    stormSecondsAtStart: number;
};

const VIDEO_DIR = `${FileSystem.documentDirectory}seizure-videos/`;
const INDEX_KEY = '@seizure_videos';

async function ensureVideoDir(): Promise<void> {
    const info = await FileSystem.getInfoAsync(VIDEO_DIR);
    if (!info.exists) {
        await FileSystem.makeDirectoryAsync(VIDEO_DIR, { intermediates: true });
    }
}

async function readIndex(): Promise<SeizureVideo[]> {
    try {
        const raw = await AsyncStorage.getItem(INDEX_KEY);
        return raw ? (JSON.parse(raw) as SeizureVideo[]) : [];
    } catch {
        return [];
    }
}

async function writeIndex(videos: SeizureVideo[]): Promise<void> {
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(videos));
}

export function getVideoUri(fileName: string): string {
    return VIDEO_DIR + fileName;
}

/**
 * Moves a freshly recorded video from its temporary cache location into
 * permanent app storage and records its metadata. Returns the saved entry.
 */
export async function saveSeizureVideo(
    childId: string,
    tempUri: string,
    durationSeconds: number,
    stormSecondsAtStart: number,
): Promise<SeizureVideo> {
    await ensureVideoDir();

    const extMatch = tempUri.match(/\.(\w+)$/);
    const ext = extMatch ? extMatch[1] : 'mp4';
    const stamp = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
    const fileName = `storm-${stamp}.${ext}`;

    await FileSystem.moveAsync({ from: tempUri, to: VIDEO_DIR + fileName });

    const entry: SeizureVideo = {
        childId,
        fileName,
        recordedAt: new Date().toISOString(),
        durationSeconds,
        stormSecondsAtStart,
    };

    const index = await readIndex();
    index.unshift(entry); // newest first
    await writeIndex(index);

    return entry;
}

/**
 * Lists the given child's saved recordings (newest first), so someone who
 * signs in to a different profile on a shared phone doesn't see them.
 * Entries whose file has gone missing (e.g. cleared by the OS or a
 * reinstall) are pruned from the index.
 */
export async function listSeizureVideos(childId: string): Promise<SeizureVideo[]> {
    const index = await readIndex();
    const existing: SeizureVideo[] = [];
    for (const entry of index) {
        const info = await FileSystem.getInfoAsync(getVideoUri(entry.fileName));
        if (info.exists) existing.push(entry);
    }
    if (existing.length !== index.length) {
        await writeIndex(existing);
    }
    return existing.filter(v => v.childId === childId);
}

export async function deleteSeizureVideo(fileName: string): Promise<void> {
    await FileSystem.deleteAsync(getVideoUri(fileName), { idempotent: true });
    const index = await readIndex();
    await writeIndex(index.filter(v => v.fileName !== fileName));
}

/**
 * Moves local recordings to another child profile id, e.g. after the
 * family's data is copied to a different place to keep it.
 */
export async function retagSeizureVideos(fromChildId: string, toChildId: string): Promise<void> {
    const index = await readIndex();
    await writeIndex(index.map(v => (v.childId === fromChildId ? { ...v, childId: toChildId } : v)));
}
