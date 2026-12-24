import { ClientResponseError } from 'pocketbase';
import { useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import i18n from '../app/i18n';
import {
    checkServer, isAllowedServerUrl, isNetworkError, normaliseServerUrl, ServerStore,
} from '../lib/data/serverStore';

type Props = {
    /** Pre-filled address (e.g. the server this phone used before). */
    initialUrl?: string;
    onConnected: (store: ServerStore) => void;
};

/**
 * Sign in to (or create an account on) a family's own Little Lanterns
 * server. Only HTTPS addresses are accepted.
 */
export default function ServerConnectForm({ initialUrl, onConnected }: Props) {
    const [url, setUrl] = useState(initialUrl ?? '');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [mode, setMode] = useState<'signIn' | 'create'>('signIn');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async () => {
        const address = normaliseServerUrl(url);
        if (!address || !email.trim() || !password) { setError(i18n.t('serverErrorFields')); return; }
        if (!isAllowedServerUrl(address)) { setError(i18n.t('serverErrorHttps')); return; }

        setBusy(true);
        setError('');
        try {
            if (!(await checkServer(address))) { setError(i18n.t('serverErrorUnreachable')); return; }
            const store = await ServerStore.open(address);
            if (mode === 'create') await store.createAccount(email, password);
            else await store.signIn(email, password);
            setPassword('');
            onConnected(store);
        } catch (e) {
            console.error('Server sign-in failed:', e);
            if (isNetworkError(e)) setError(i18n.t('serverErrorUnreachable'));
            else if (e instanceof ClientResponseError && e.status === 400) {
                setError(i18n.t(mode === 'create' ? 'serverErrorSignup' : 'serverErrorLogin'));
            } else setError(i18n.t('genericError'));
        } finally {
            setBusy(false);
        }
    };

    const input = 'bg-[#2a2a2a] text-white p-4 rounded-xl mb-3 font-quicksand text-base border border-gray-600';

    return (
        <View>
            <Text className="text-white font-quicksand mb-2">{i18n.t('serverUrl')}</Text>
            <TextInput
                className={input}
                placeholder={i18n.t('serverUrlPlaceholder')}
                placeholderTextColor="#888"
                value={url}
                onChangeText={setUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                textContentType="URL"
                accessibilityLabel={i18n.t('serverUrl')}
            />
            <TextInput
                className={input}
                placeholder={i18n.t('serverEmail')}
                placeholderTextColor="#888"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
                autoComplete="email"
                accessibilityLabel={i18n.t('serverEmail')}
            />
            <TextInput
                className={input}
                placeholder={i18n.t('serverPassword')}
                placeholderTextColor="#888"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                textContentType={mode === 'create' ? 'newPassword' : 'password'}
                autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                accessibilityLabel={i18n.t('serverPassword')}
            />

            <TouchableOpacity
                className={`p-4 rounded-full items-center border-2 border-lantern-light mt-2 ${busy ? 'bg-gray-600' : 'bg-lantern-marine'}`}
                onPress={submit}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={i18n.t(mode === 'create' ? 'serverCreateAccount' : 'serverSignIn')}
                accessibilityState={{ disabled: busy, busy }}
            >
                {busy ? (
                    <View className="flex-row items-center">
                        <ActivityIndicator color="#f3d275" />
                        <Text className="text-white font-bold text-lg font-quicksand ml-3">{i18n.t('serverConnecting')}</Text>
                    </View>
                ) : (
                    <Text className="text-white font-bold text-lg font-quicksand">
                        {i18n.t(mode === 'create' ? 'serverCreateAccount' : 'serverSignIn')}
                    </Text>
                )}
            </TouchableOpacity>

            <TouchableOpacity
                className="mt-4 self-center"
                onPress={() => { setMode(mode === 'create' ? 'signIn' : 'create'); setError(''); }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
            >
                <Text className="text-gray-300 text-sm font-quicksand underline">
                    {i18n.t(mode === 'create' ? 'serverHaveAccount' : 'serverNeedAccount')}
                </Text>
            </TouchableOpacity>

            {error ? (
                <Text className="text-red-400 text-center font-quicksand mt-4" accessibilityRole="alert">{error}</Text>
            ) : null}
        </View>
    );
}
