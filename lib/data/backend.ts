import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseStore } from './firebaseStore';
import { ServerStore } from './serverStore';
import { BackendConfig, ChildProfile, DataStore } from './types';

const CONFIG_KEY = '@storage_backend';
const CHILD_ID_KEY = '@child_id';
const CHILD_PROFILE_KEY = '@child_profile';

export async function loadBackendConfig(): Promise<BackendConfig> {
    try {
        const raw = await AsyncStorage.getItem(CONFIG_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed?.kind === 'server' && typeof parsed.url === 'string') return { kind: 'server', url: parsed.url };
    } catch {
        // fall through to the default
    }
    return { kind: 'cloud' };
}

export async function saveBackendConfig(config: BackendConfig): Promise<void> {
    await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

export async function openStore(config: BackendConfig): Promise<DataStore> {
    return config.kind === 'server' ? ServerStore.open(config.url) : new FirebaseStore();
}

export function describeBackend(config: BackendConfig): string {
    return config.kind === 'server' ? config.url.replace(/^https?:\/\//, '') : 'Little Lanterns cloud';
}

/**
 * The open child profile is cached on the phone so the app still starts when
 * the server can't be reached (e.g. away from home without Tailscale).
 */
export async function saveCurrentChild(child: ChildProfile): Promise<void> {
    await AsyncStorage.multiSet([[CHILD_ID_KEY, child.id], [CHILD_PROFILE_KEY, JSON.stringify(child)]]);
}

export async function loadCachedChild(): Promise<{ id: string | null; profile: ChildProfile | null }> {
    const [[, id], [, raw]] = await AsyncStorage.multiGet([CHILD_ID_KEY, CHILD_PROFILE_KEY]);
    let profile: ChildProfile | null = null;
    try {
        profile = raw ? (JSON.parse(raw) as ChildProfile) : null;
    } catch {
        profile = null;
    }
    return { id, profile: profile && profile.id === id ? profile : null };
}

export async function clearCurrentChild(): Promise<void> {
    await AsyncStorage.multiRemove([CHILD_ID_KEY, CHILD_PROFILE_KEY]);
}
