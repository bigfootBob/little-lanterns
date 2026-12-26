import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ImageBackground, KeyboardAvoidingView, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ServerConnectForm from '../components/ServerConnectForm';
import { useChild } from '../hooks/use-child';
import { useStore } from '../hooks/use-store';
import { describeBackend } from '../lib/data/backend';
import { MoveError, moveChildData } from '../lib/data/copyData';
import { FirebaseStore } from '../lib/data/firebaseStore';
import { offlineQueue } from '../lib/data/offlineQueue';
import { ServerStore } from '../lib/data/serverStore';
import { BackendConfig, DataStore, RecordIds } from '../lib/data/types';
import i18n from './i18n';

type Step = 'view' | 'choose' | 'server' | 'confirm' | 'copying';
type Target = { config: BackendConfig; store: DataStore };

/**
 * Preferences: where this family's data is kept, and moving it.
 *
 * Moving copies every record to the new place, compares the contents, and
 * only then switches (lib/data/copyData.ts). The cloud copy is then removed
 * automatically; a copy on a home server is only removed if the caregiver
 * chooses to.
 */
export default function PreferencesScreen() {
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const { store, config, setBackend } = useStore();
    const { childId, childName, inviteCode, setChild } = useChild();

    const [step, setStep] = useState<Step>('view');
    const [target, setTarget] = useState<Target | null>(null);
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [pending, setPending] = useState(0);
    const [failed, setFailed] = useState(0);
    const [householdEntries, setHouseholdEntries] = useState(0);

    const refreshQueueCounts = useCallback(async () => {
        if (store.kind !== 'server') { setPending(0); setFailed(0); return; }
        const total = await offlineQueue.pendingCount();
        const bad = await offlineQueue.failedCount();
        setPending(total - bad);
        setFailed(bad);
    }, [store]);

    useFocusEffect(useCallback(() => {
        refreshQueueCounts();
        return offlineQueue.subscribe(() => { refreshQueueCounts(); });
    }, [refreshQueueCounts]));

    const user = store.currentUser();

    const go = (next: Step) => { setError(''); setMessage(''); setStep(next); };

    const chooseCloud = async () => {
        try {
            const cloud = new FirebaseStore();
            await cloud.ensureSignedIn();
            setHouseholdEntries(store instanceof ServerStore && childId ? await store.countHouseholdEntries(childId) : 0);
            setTarget({ config: { kind: 'cloud' }, store: cloud });
            go('confirm');
        } catch (e) {
            console.error('Cloud sign-in failed:', e);
            setError(i18n.t('genericError'));
        }
    };

    const handleServerConnected = (server: ServerStore) => {
        if (config.kind === 'server' && config.url === server.url) {
            setError(i18n.t('switchSameTarget'));
            go('view');
            return;
        }
        setTarget({ config: { kind: 'server', url: server.url }, store: server });
        go('confirm');
    };

    const offerDeleteOld = (oldStore: DataStore, oldConfig: BackendConfig, oldChildId: string, ids: RecordIds) => {
        Alert.alert(
            i18n.t('switchDeleteOldTitle'),
            i18n.t('switchDeleteOldMessage', { old: describeBackend(oldConfig) }),
            [
                { text: i18n.t('switchKeepOld'), style: 'cancel' },
                {
                    text: i18n.t('switchDeleteOld'),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await oldStore.deleteRecords(oldChildId, ids);
                        } catch (e) {
                            console.error('Deleting the old copy failed:', e);
                            Alert.alert(i18n.t('errorTitle'), i18n.t('genericError'));
                        }
                    },
                },
            ],
        );
    };

    const copyAndSwitch = async () => {
        if (!target || !childId || !childName) return;
        go('copying');
        const oldStore = store;
        const oldConfig = config;
        const oldChildId = childId;
        try {
            const result = await moveChildData(
                oldStore,
                target.store,
                { id: childId, name: childName, inviteCode: inviteCode ?? '', caregivers: [] },
                setProgress,
                // Everything arrived and matches: switch over.
                async newChild => {
                    await setBackend(target.config, target.store);
                    await setChild(newChild);
                },
            );
            setTarget(null);
            go('view');
            setMessage([
                i18n.t('switchDone', { count: result.copied, target: describeBackend(target.config) }),
                result.cloudRemoval === 'removed' ? i18n.t('switchCloudRemoved') : '',
                result.cloudRemoval === 'pending' ? i18n.t('switchCloudPending') : '',
                result.leftBehind > 0 ? i18n.t('switchLeftBehind', { count: result.leftBehind, old: describeBackend(oldConfig) }) : '',
            ].filter(Boolean).join(' '));
            if (result.cloudRemoval === 'not-applicable') offerDeleteOld(oldStore, oldConfig, oldChildId, result.sourceIds);
        } catch (e) {
            console.error('Copying data failed:', e);
            go('confirm');
            setError(i18n.t('switchFailed') + (e instanceof MoveError ? ` ${i18n.t(e.key)}` : ''));
        }
    };

    const discardFailed = () => {
        Alert.alert(i18n.t('prefDiscardTitle'), i18n.t('prefDiscardMessage'), [
            { text: i18n.t('cancel'), style: 'cancel' },
            { text: i18n.t('prefDiscard'), style: 'destructive', onPress: () => { offlineQueue.discardFailed(); } },
        ]);
    };

    const retryFailed = async () => {
        await offlineQueue.retryFailed();
        if (store instanceof ServerStore) await store.flushQueue();
    };

    const card = 'bg-[#1a1a1a]/90 p-5 rounded-2xl w-full border border-gray-700 mb-5';
    const button = 'p-4 rounded-full items-center border-2 border-lantern-light bg-lantern-marine';

    return (
        <ImageBackground source={require('../assets/images/background.webp')} resizeMode="cover" className="flex-1">
            <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <ScrollView
                    className="flex-1 bg-black/70"
                    contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }}
                    keyboardShouldPersistTaps="handled"
                >
                    <View className="flex-row items-center justify-between mb-6">
                        <Text className="text-white text-2xl font-castoro" accessibilityRole="header">{i18n.t('preferencesTitle')}</Text>
                        {step !== 'copying' && (
                            <TouchableOpacity
                                onPress={() => (step === 'view' ? router.back() : go('view'))}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                accessibilityRole="button"
                            >
                                <Text className="text-lantern-light font-quicksand underline">
                                    {i18n.t(step === 'view' ? 'close' : 'cancel')}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    {step === 'view' && (
                        <>
                            <View className={card}>
                                <Text className="text-amber-500 font-bold font-quicksand mb-2">{i18n.t('prefStorageHeading')}</Text>
                                <Text className="text-white text-lg font-quicksand">
                                    {config.kind === 'server' ? i18n.t('storageServer') : i18n.t('storageCloud')}
                                </Text>
                                {config.kind === 'server' ? (
                                    <Text className="text-gray-300 text-sm font-quicksand mt-1">
                                        {i18n.t('serverSignedInAs', { server: describeBackend(config), email: user?.email ?? '' })}
                                    </Text>
                                ) : null}
                                <TouchableOpacity
                                    className={`${button} mt-5`}
                                    onPress={() => go('choose')}
                                    disabled={!childId}
                                    accessibilityRole="button"
                                    accessibilityState={{ disabled: !childId }}
                                >
                                    <Text className="text-white font-bold font-quicksand">{i18n.t('prefChangeStorage')}</Text>
                                </TouchableOpacity>
                            </View>

                            {pending > 0 && (
                                <View className={card} accessibilityRole="summary">
                                    <Text className="text-gray-200 font-quicksand">{i18n.t('prefPendingWrites', { count: pending })}</Text>
                                </View>
                            )}

                            {failed > 0 && (
                                <View className={`${card} border-red-800`} accessibilityRole="alert">
                                    <Text className="text-red-300 font-quicksand mb-4">{i18n.t('prefFailedWrites', { count: failed })}</Text>
                                    <View className="flex-row gap-3">
                                        <TouchableOpacity className="flex-1 p-3 rounded-full items-center bg-lantern-marine border border-lantern-light/60" onPress={retryFailed} accessibilityRole="button">
                                            <Text className="text-white font-bold font-quicksand">{i18n.t('prefRetry')}</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity className="flex-1 p-3 rounded-full items-center border border-red-800" onPress={discardFailed} accessibilityRole="button">
                                            <Text className="text-red-300 font-bold font-quicksand">{i18n.t('prefDiscard')}</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            )}
                        </>
                    )}

                    {step === 'choose' && (
                        <View>
                            <Text className="text-white text-lg font-quicksand mb-4">{i18n.t('switchChooseTarget')}</Text>
                            {config.kind !== 'cloud' && (
                                <TouchableOpacity className={card} onPress={chooseCloud} accessibilityRole="button" accessibilityHint={i18n.t('storageCloudDesc')}>
                                    <Text className="text-white text-lg font-bold font-quicksand mb-1">{i18n.t('storageCloud')}</Text>
                                    <Text className="text-gray-300 text-sm font-quicksand">{i18n.t('storageCloudDesc')}</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity className={card} onPress={() => go('server')} accessibilityRole="button" accessibilityHint={i18n.t('storageServerDesc')}>
                                <Text className="text-white text-lg font-bold font-quicksand mb-1">{i18n.t('storageServer')}</Text>
                                <Text className="text-gray-300 text-sm font-quicksand">{i18n.t('storageServerDesc')}</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {step === 'server' && (
                        <View className={card}>
                            <ServerConnectForm onConnected={handleServerConnected} />
                        </View>
                    )}

                    {step === 'confirm' && target && (
                        <View className={card}>
                            <Text className="text-white text-lg font-bold font-quicksand mb-3">{i18n.t('switchCopyTitle')}</Text>
                            <Text className="text-gray-200 font-quicksand mb-3">
                                {i18n.t('switchCopyMessage', { name: childName ?? '', target: describeBackend(target.config) })}
                            </Text>
                            {config.kind === 'cloud' && (
                                <Text className="text-amber-500 font-quicksand mb-3">{i18n.t('switchRemovesCloud')}</Text>
                            )}
                            {householdEntries > 0 && (
                                <Text className="text-amber-500 font-quicksand mb-3">{i18n.t('switchHouseholdStays', { count: householdEntries })}</Text>
                            )}
                            {target.config.kind === 'cloud' && (
                                <Text className="text-gray-400 text-sm font-quicksand mb-3">{i18n.t('switchCloudNote')}</Text>
                            )}
                            <TouchableOpacity className={`${button} mt-2`} onPress={copyAndSwitch} accessibilityRole="button">
                                <Text className="text-white font-bold font-quicksand">{i18n.t('switchCopy')}</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {step === 'copying' && (
                        <View className={`${card} items-center`} accessibilityRole="progressbar" accessibilityLiveRegion="polite">
                            <ActivityIndicator color="#f3d275" size="large" />
                            <Text className="text-white font-quicksand mt-4">
                                {i18n.t('switchCopying', { done: progress.done, total: progress.total })}
                            </Text>
                        </View>
                    )}

                    {message ? (
                        <Text className="text-green-400 text-center font-quicksand mt-2" accessibilityRole="alert">{message}</Text>
                    ) : null}
                    {error ? (
                        <Text className="text-red-400 text-center font-quicksand mt-2" accessibilityRole="alert">{error}</Text>
                    ) : null}
                </ScrollView>
            </KeyboardAvoidingView>
        </ImageBackground>
    );
}
