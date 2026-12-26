import { GoogleSignin, GoogleSigninButton } from '@react-native-google-signin/google-signin';
import { useRouter } from 'expo-router';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { ImageBackground, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ServerConnectForm from '../components/ServerConnectForm';
import { auth } from '../firebaseConfig';
import { useChild } from '../hooks/use-child';
import { useStore } from '../hooks/use-store';
import { describeBackend } from '../lib/data/backend';
import { FirebaseStore } from '../lib/data/firebaseStore';
import { ServerStore } from '../lib/data/serverStore';
import i18n from './i18n';

type Tab = 'create' | 'join';

type Step = 'storage' | 'server' | 'profile';

export default function ChildSetupScreen() {
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const { setChild } = useChild();
    const { store, config, setBackend } = useStore();

    // Cloud users and people signed in to their server go straight to the
    // profile step; a server user who was signed out signs in again.
    const [step, setStep] = useState<Step>(() =>
        config.kind === 'server' ? (store.currentUser() ? 'profile' : 'server') : 'storage');
    const [tab, setTab] = useState<Tab>('create');
    const [childName, setChildName] = useState('');
    const [inviteCode, setInviteCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [error, setError] = useState('');
    const [pendingChildId, setPendingChildId] = useState<string | null>(null);
    const [checkingApproval, setCheckingApproval] = useState(false);

    const user = store.currentUser();
    const isLinkedToGoogle = store.kind === 'cloud'
        && (auth.currentUser?.providerData.some(p => p.providerId === 'google.com') ?? false);

    useEffect(() => { setError(''); }, [step]);

    const openProfile = async (child: Parameters<typeof setChild>[0]) => {
        await setChild(child);
        router.replace('/(tabs)');
    };

    const chooseCloud = async () => {
        const cloud = new FirebaseStore();
        await cloud.ensureSignedIn();
        await setBackend({ kind: 'cloud' }, cloud);
        setStep('profile');
    };

    const handleServerConnected = async (server: ServerStore) => {
        await setBackend({ kind: 'server', url: server.url }, server);
        try {
            // Returning to a server account that already has a profile.
            const existing = await server.findMyChild();
            if (existing) { await openProfile(existing); return; }
        } catch (e) {
            console.error('Profile lookup failed:', e);
        }
        setStep('profile');
    };

    const handleGoogleSignIn = async () => {
        setGoogleLoading(true);
        setError('');
        try {
            await GoogleSignin.hasPlayServices();
            const userInfo = await GoogleSignin.signIn();
            if (!userInfo.data?.idToken) throw new Error('No ID token returned.');
            await signInWithCredential(auth, GoogleAuthProvider.credential(userInfo.data.idToken));

            // Returning user: restore their profile and go straight to the app.
            const existing = await store.findMyChild();
            if (existing) await openProfile(existing);
            // Otherwise stay on this screen so they can create/join a profile.
        } catch (e: any) {
            if (e.code !== 'SIGN_IN_CANCELLED') {
                console.error('Google sign-in failed:', e);
                setError(i18n.t('loginError'));
            }
        } finally {
            setGoogleLoading(false);
        }
    };

    const handleCreate = async () => {
        const name = childName.trim();
        if (!name) { setError('Please enter a first name.'); return; }
        if (!user) { setError('Not signed in. Please restart the app.'); return; }

        setLoading(true);
        setError('');
        try {
            await openProfile(await store.createChild(name));
        } catch (e) {
            console.error(e);
            setError(i18n.t('genericError'));
        } finally {
            setLoading(false);
        }
    };

    const handleJoin = async () => {
        const code = inviteCode.trim().toUpperCase();
        if (!code) { setError('Please enter an invite code.'); return; }
        if (!user) { setError('Not signed in. Please restart the app.'); return; }
        // The approving caregiver sees the requester's email; in the cloud
        // that has to be a verified Google email (the rules enforce it).
        if (!store.canRequestToJoin()) {
            setError('Please sign in with Google above first, so the caregiver can see who is asking to join.');
            return;
        }

        setLoading(true);
        setError('');
        try {
            const childId = await store.lookupInviteCode(code);
            if (!childId) {
                setError('Invite code not found. Check with the primary caregiver.');
                return;
            }
            // Already an approved caregiver for this child? Go straight in.
            // (getChild only succeeds for profiles this account can see.)
            const visible = await store.getChild(childId).catch(() => null);
            if (visible?.moved) { setError(i18n.t('familyMovedMessage')); return; }
            if (visible && visible.caregivers.includes(user.id)) {
                await openProfile(visible);
                return;
            }
            // Knowing the code never grants access by itself: an existing
            // caregiver must approve the request.
            await store.requestToJoin(childId);
            setPendingChildId(childId);
        } catch (e) {
            console.error(e);
            setError(i18n.t('genericError'));
        } finally {
            setLoading(false);
        }
    };

    const handleCheckApproval = async () => {
        if (!pendingChildId || !user) return;
        setCheckingApproval(true);
        setError('');
        try {
            const child = await store.getChild(pendingChildId);
            if (child && child.caregivers.includes(user.id)) {
                await openProfile(child);
                return;
            }
            setError('Still waiting for a caregiver to approve your request.');
        } catch (e) {
            console.error(e);
            setError(i18n.t('genericError'));
        } finally {
            setCheckingApproval(false);
        }
    };

    const storageOption = (kind: 'cloud' | 'server') => (
        <TouchableOpacity
            key={kind}
            className="bg-[#1a1a1a] border border-gray-600 rounded-2xl p-5 mb-4"
            onPress={kind === 'cloud' ? chooseCloud : () => setStep('server')}
            accessibilityRole="button"
            accessibilityLabel={i18n.t(kind === 'cloud' ? 'storageCloud' : 'storageServer')}
            accessibilityHint={i18n.t(kind === 'cloud' ? 'storageCloudDesc' : 'storageServerDesc')}
        >
            <Text className="text-white text-lg font-bold font-quicksand mb-1">
                {i18n.t(kind === 'cloud' ? 'storageCloud' : 'storageServer')}
            </Text>
            <Text className="text-gray-300 text-sm font-quicksand">
                {i18n.t(kind === 'cloud' ? 'storageCloudDesc' : 'storageServerDesc')}
            </Text>
        </TouchableOpacity>
    );

    const backToStorage = (
        <TouchableOpacity
            className="mt-6 self-center"
            onPress={() => { setPendingChildId(null); setStep('storage'); }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
        >
            <Text className="text-gray-300 text-sm font-quicksand underline">
                {i18n.t('prefStorageHeading')}: {describeBackend(config)} · {i18n.t('storageChange')}
            </Text>
        </TouchableOpacity>
    );

    return (
        <ImageBackground
            source={require('../assets/images/LittleLanterns-bg.webp')}
            resizeMode="cover"
            className="flex-1"
        >
            <KeyboardAvoidingView
                className="flex-1"
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                    <ScrollView
                        className="flex-1 bg-black/65"
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}
                        keyboardShouldPersistTaps="handled"
                    >
                    <View className="px-6">
                        <Text className="text-white text-3xl font-castoro text-center mb-2">Little Lanterns</Text>
                        <Text className="text-white/70 text-sm font-castoro-italic text-center mb-8">
                            Let&apos;s get set up for your family
                        </Text>

                        {step === 'storage' && (
                            <View>
                                <Text className="text-white text-xl font-quicksand text-center mb-6">{i18n.t('storageTitle')}</Text>
                                {storageOption('cloud')}
                                {storageOption('server')}
                            </View>
                        )}

                        {step === 'server' && (
                            <View>
                                <Text className="text-white text-xl font-quicksand text-center mb-6">{i18n.t('storageServer')}</Text>
                                <ServerConnectForm
                                    initialUrl={config.kind === 'server' ? config.url : undefined}
                                    onConnected={handleServerConnected}
                                />
                                <TouchableOpacity
                                    className="mt-6 self-center"
                                    onPress={() => setStep('storage')}
                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                    accessibilityRole="button"
                                >
                                    <Text className="text-gray-300 text-sm font-quicksand underline">{i18n.t('cancel')}</Text>
                                </TouchableOpacity>
                            </View>
                        )}

                        {step === 'profile' && (<>
                        {store.kind === 'server' ? (
                            <View className="bg-green-900/30 border border-green-700 rounded-xl p-3 mb-6 items-center">
                                <Text className="text-green-400 text-sm font-quicksand text-center">
                                    {i18n.t('serverSignedInAs', { server: describeBackend(config), email: user?.email ?? '' })}
                                </Text>
                            </View>
                        ) : !isLinkedToGoogle ? (
                            <View className="items-center mb-8">
                                <GoogleSigninButton
                                    size={GoogleSigninButton.Size.Wide}
                                    color={GoogleSigninButton.Color.Dark}
                                    onPress={handleGoogleSignIn}
                                    disabled={googleLoading}
                                />
                                {googleLoading ? (
                                    <Text className="text-gray-400 text-xs font-quicksand mt-2">Signing in...</Text>
                                ) : (
                                    <Text className="text-gray-400 text-xs font-quicksand mt-2">
                                        Sign in to restore an existing account
                                    </Text>
                                )}
                                <View className="flex-row items-center w-full mt-6 mb-2">
                                    <View className="flex-1 h-px bg-gray-700" />
                                    <Text className="text-gray-400 font-quicksand text-xs mx-3">or set up a new profile</Text>
                                    <View className="flex-1 h-px bg-gray-700" />
                                </View>
                            </View>
                        ) : (
                            <View className="bg-green-900/30 border border-green-700 rounded-xl p-3 mb-6 items-center">
                                <Text className="text-green-400 text-sm font-quicksand">
                                    Signed in as {auth.currentUser?.email}
                                </Text>
                            </View>
                        )}

                        {/* Tab toggle */}
                        <View className="flex-row bg-[#1a1a1a] rounded-xl p-1 mb-6 border border-gray-700">
                            <TouchableOpacity
                                className={`flex-1 py-3 rounded-lg items-center ${tab === 'create' ? 'bg-lantern-marine' : 'bg-transparent'}`}
                                onPress={() => { setTab('create'); setError(''); }}
                            >
                                <Text className={`font-bold font-quicksand ${tab === 'create' ? 'text-white' : 'text-gray-400'}`}>
                                    New Profile
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                className={`flex-1 py-3 rounded-lg items-center ${tab === 'join' ? 'bg-lantern-marine' : 'bg-transparent'}`}
                                onPress={() => { setTab('join'); setError(''); }}
                            >
                                <Text className={`font-bold font-quicksand ${tab === 'join' ? 'text-white' : 'text-gray-400'}`}>
                                    Join Family
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {tab === 'create' ? (
                            <View>
                                <Text className="text-white font-quicksand mb-2">Child&apos;s first name</Text>
                                <TextInput
                                    className="bg-[#2a2a2a] text-white p-4 rounded-xl mb-6 font-quicksand text-lg border border-gray-600"
                                    placeholder="e.g. Lily"
                                    placeholderTextColor="#666"
                                    value={childName}
                                    onChangeText={setChildName}
                                    autoCapitalize="words"
                                    maxLength={30}
                                />
                                <TouchableOpacity
                                    className={`p-4 rounded-full items-center border-2 border-lantern-light ${loading ? 'bg-gray-600' : 'bg-lantern-marine'}`}
                                    onPress={handleCreate}
                                    disabled={loading}
                                >
                                    <Text className="text-white font-bold text-lg font-quicksand">
                                        {loading ? 'Creating...' : 'Create Profile'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        ) : pendingChildId ? (
                            <View accessible accessibilityRole="alert">
                                <View className="bg-amber-900/30 border border-amber-700 rounded-xl p-4 mb-4 items-center">
                                    <Text className="text-amber-400 font-bold font-quicksand text-center mb-1">
                                        Request sent
                                    </Text>
                                    <Text className="text-gray-300 text-sm font-quicksand text-center">
                                        A caregiver already on this profile needs to approve you before you can see this child&apos;s data. Check back once they&apos;ve approved your request.
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    className={`p-4 rounded-full items-center border-2 border-lantern-light ${checkingApproval ? 'bg-gray-600' : 'bg-lantern-marine'}`}
                                    onPress={handleCheckApproval}
                                    disabled={checkingApproval}
                                    accessibilityRole="button"
                                    accessibilityLabel="Check approval status"
                                    accessibilityHint="Checks whether a caregiver has approved your join request yet"
                                >
                                    <Text className="text-white font-bold text-lg font-quicksand">
                                        {checkingApproval ? 'Checking...' : "I've been approved — Continue"}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    className="mt-4 self-center"
                                    onPress={() => { setPendingChildId(null); setInviteCode(''); setError(''); }}
                                    accessibilityRole="button"
                                    accessibilityLabel="Cancel request and enter a different code"
                                >
                                    <Text className="text-gray-400 text-xs font-quicksand underline">
                                        Use a different code
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <View>
                                <Text className="text-white font-quicksand mb-2">Enter the invite code</Text>
                                <Text className="text-gray-400 text-xs font-quicksand mb-4">
                                    {store.kind === 'server'
                                        ? i18n.t('serverJoinNote')
                                        : 'Ask the primary caregiver to share their invite code from the app\'s settings. Joining requires their approval.'}
                                </Text>
                                <TextInput
                                    className="bg-[#2a2a2a] text-white p-4 rounded-xl mb-6 font-quicksand text-lg border border-gray-600 text-center tracking-widest"
                                    placeholder="LL-XXXXXXXX"
                                    placeholderTextColor="#666"
                                    value={inviteCode}
                                    onChangeText={setInviteCode}
                                    autoCapitalize="characters"
                                    maxLength={11}
                                    accessibilityLabel="Invite code"
                                    accessibilityHint="Enter the invite code shared by the primary caregiver"
                                />
                                <TouchableOpacity
                                    className={`p-4 rounded-full items-center border-2 border-lantern-light ${loading ? 'bg-gray-600' : 'bg-lantern-marine'}`}
                                    onPress={handleJoin}
                                    disabled={loading}
                                    accessibilityRole="button"
                                    accessibilityLabel={loading ? 'Sending join request' : 'Send join request'}
                                    accessibilityState={{ disabled: loading, busy: loading }}
                                >
                                    <Text className="text-white font-bold text-lg font-quicksand">
                                        {loading ? 'Sending request...' : 'Request to Join'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        )}

                        {error ? (
                            <Text
                                className="text-red-400 text-center font-quicksand mt-4"
                                accessibilityRole="alert"
                            >
                                {error}
                            </Text>
                        ) : null}

                        {backToStorage}
                        </>)}
                    </View>
                    </ScrollView>
                </TouchableWithoutFeedback>
            </KeyboardAvoidingView>
        </ImageBackground>
    );
}
