import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';
import '../global.css';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { Castoro_400Regular, Castoro_400Regular_Italic } from '@expo-google-fonts/castoro';
import { Quicksand_300Light, Quicksand_400Regular, Quicksand_500Medium, Quicksand_600SemiBold, Quicksand_700Bold, useFonts } from '@expo-google-fonts/quicksand';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { ChildContext } from '../hooks/use-child';
import { StoreContext } from '../hooks/use-store';
import {
    clearCurrentChild, loadBackendConfig, loadCachedChild, openStore, saveBackendConfig, saveCurrentChild,
} from '../lib/data/backend';
import { recoverMove } from '../lib/data/copyData';
import { FirebaseStore } from '../lib/data/firebaseStore';
import { isNetworkError, ServerStore } from '../lib/data/serverStore';
import { BackendConfig, ChildProfile, DataStore } from '../lib/data/types';
import i18n from './i18n';

GoogleSignin.configure({
    webClientId: '551704278731-mcrfljd8ullhn3prljlqamhdm1g05132.apps.googleusercontent.com',
});

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
    anchor: '(tabs)',
};

export default function RootLayout() {
    const colorScheme = useColorScheme();
    const router = useRouter();
    const [loaded, error] = useFonts({
        Quicksand_300Light,
        Quicksand_400Regular,
        Quicksand_500Medium,
        Quicksand_600SemiBold,
        Quicksand_700Bold,
        Castoro_400Regular,
        Castoro_400Regular_Italic,
    });

    const [appReady, setAppReady] = useState(false);
    const [child, setChildState] = useState<ChildProfile | null>(null);
    const [config, setConfig] = useState<BackendConfig>({ kind: 'cloud' });
    const [store, setStore] = useState<DataStore>(() => new FirebaseStore());

    useEffect(() => {
        const initializeApp = async () => {
            if (!loaded && !error) return;

            // 1. Which backend this family uses, and sign in to it.
            const savedConfig = await loadBackendConfig();
            const activeStore = await openStore(savedConfig);
            setConfig(savedConfig);
            setStore(activeStore);

            let signedIn = false;
            try {
                if (activeStore instanceof ServerStore) {
                    // A saved sign-in is renewed; offline still counts as signed in.
                    signedIn = await activeStore.refreshSignIn();
                } else {
                    if (!auth.currentUser) {
                        try {
                            const userInfo = await GoogleSignin.signInSilently();
                            if (userInfo.data?.idToken) {
                                await signInWithCredential(auth, GoogleAuthProvider.credential(userInfo.data.idToken));
                            }
                        } catch {
                            // No prior Google session: fall through to anonymous.
                        }
                        await (activeStore as FirebaseStore).ensureSignedIn();
                    }
                    signedIn = !!auth.currentUser;
                }
            } catch (e) {
                console.error('Failed to authenticate:', e);
            }

            // Finish or undo a move to the home server that was interrupted. In
            // the cloud, wait for it: an undone move must unlock the profile
            // before it's opened below.
            const recovery = recoverMove(savedConfig.kind).catch(e => console.warn('Unfinished move will be retried:', e));
            if (savedConfig.kind === 'cloud') await recovery;

            // 2. Child profile: the one cached on this phone if it's still ours,
            //    otherwise the first profile this account cares for.
            if (signedIn) {
                const uid = activeStore.currentUser()?.id;
                const cached = await loadCachedChild();
                try {
                    let found: ChildProfile | null = null;
                    if (cached.id) {
                        const c = await activeStore.getChild(cached.id);
                        if (c?.moved) Alert.alert(i18n.t('familyMovedTitle'), i18n.t('familyMovedMessage'));
                        else if (c && uid && c.caregivers.includes(uid)) found = c;
                    }
                    if (!found) found = await activeStore.findMyChild();
                    if (found) {
                        await saveCurrentChild(found);
                        setChildState(found);
                        activeStore.onChildOpened(found).catch(err => console.warn('Profile upkeep failed:', err));
                    } else {
                        await clearCurrentChild();
                    }
                } catch (e) {
                    // Can't reach the backend (e.g. away from home): keep using
                    // the profile cached on this phone.
                    if (cached.profile && (isNetworkError(e) || activeStore.kind === 'cloud')) {
                        setChildState(cached.profile);
                    }
                    console.warn('Child profile lookup failed:', e);
                }
            }

            setAppReady(true);
            SplashScreen.hideAsync();
        };

        initializeApp();
    }, [loaded, error]);

    // Redirect to setup if no child profile found
    useEffect(() => {
        if (appReady && child === null) {
            router.replace('/child-setup' as any);
        }
    }, [appReady, child, router]);

    const handleSetChild = async (next: ChildProfile) => {
        await saveCurrentChild(next);
        setChildState(next);
    };

    const handleClearChild = async () => {
        await clearCurrentChild();
        setChildState(null);
    };

    const handleSetBackend = async (nextConfig: BackendConfig, nextStore: DataStore) => {
        await saveBackendConfig(nextConfig);
        setConfig(nextConfig);
        setStore(nextStore);
    };

    if (!appReady) return null;

    const appContent = (
        <StoreContext.Provider value={{ store, config, setBackend: handleSetBackend }}>
        <ChildContext.Provider value={{
            childId: child?.id ?? null,
            childName: child?.name ?? null,
            inviteCode: child?.inviteCode ?? null,
            setChild: handleSetChild,
            clearChild: handleClearChild,
        }}>
            <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
                <Stack>
                    <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                    <Stack.Screen name="child-setup" options={{ headerShown: false }} />
                    <Stack.Screen name="preferences" options={{ headerShown: false }} />
                    <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
                </Stack>
                <StatusBar style="auto" />
            </ThemeProvider>
        </ChildContext.Provider>
        </StoreContext.Provider>
    );

    if (Platform.OS === 'web') {
        return (
            <View style={{ flex: 1, alignItems: 'center', width: '100%' }}>
                <View style={{ width: '100%', maxWidth: 480, height: '100%', overflow: 'hidden' }}>
                    {appContent}
                </View>
            </View>
        );
    }

    return appContent;
}
