import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TouchableOpacity, View } from 'react-native';
import { saveSeizureVideo, SeizureVideo } from '../lib/videoStorage';

interface SeizureRecorderProps {
    visible: boolean;
    /** Current storm timer value in seconds, shown as an overlay for context */
    stormSeconds: number;
    onClose: () => void;
    /** Called after a recording has been saved to local storage */
    onSaved: (video: SeizureVideo) => void;
    onError: (message: string) => void;
}

/**
 * Pop-over camera for optionally recording a seizure episode while the storm
 * timer is running. Recordings are saved to local device storage only — see
 * lib/videoStorage.ts — and can be shared with a healthcare professional
 * later from the Review tab.
 */
export default function SeizureRecorder({ visible, stormSeconds, onClose, onSaved, onError }: SeizureRecorderProps) {
    const cameraRef = useRef<CameraView>(null);
    const [cameraPermission, requestCameraPermission] = useCameraPermissions();
    const [micPermission, requestMicPermission] = useMicrophonePermissions();

    const [isRecording, setIsRecording] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [recordSeconds, setRecordSeconds] = useState(0);
    const recordStartStormSeconds = useRef(0);
    const recordStartedAt = useRef(0);

    // Tick the recording-elapsed counter
    useEffect(() => {
        if (!isRecording) return;
        const interval = setInterval(() => setRecordSeconds(s => s + 1), 1000);
        return () => clearInterval(interval);
    }, [isRecording]);

    // Reset transient state whenever the pop-over closes
    useEffect(() => {
        if (!visible) {
            setIsRecording(false);
            setIsSaving(false);
            setRecordSeconds(0);
        }
    }, [visible]);

    const permissionsGranted = cameraPermission?.granted && micPermission?.granted;

    const requestPermissions = async () => {
        if (!cameraPermission?.granted) await requestCameraPermission();
        if (!micPermission?.granted) await requestMicPermission();
    };

    const startRecording = async () => {
        if (!cameraRef.current || isRecording) return;
        recordStartStormSeconds.current = stormSeconds;
        recordStartedAt.current = Date.now();
        setRecordSeconds(0);
        setIsRecording(true);
        try {
            // recordAsync resolves once stopRecording() is called
            const result = await cameraRef.current.recordAsync();
            if (result?.uri) {
                setIsSaving(true);
                const durationSeconds = Math.max(1, Math.round((Date.now() - recordStartedAt.current) / 1000));
                const saved = await saveSeizureVideo(
                    result.uri,
                    durationSeconds,
                    recordStartStormSeconds.current,
                );
                onSaved(saved);
            }
        } catch (e: any) {
            onError(e?.message ?? 'Video recording failed.');
        } finally {
            setIsRecording(false);
            setIsSaving(false);
            onClose();
        }
    };

    const stopRecording = () => {
        cameraRef.current?.stopRecording();
    };

    const handleClose = () => {
        if (isRecording) {
            // Stop first; recordAsync's resolution will save and close.
            stopRecording();
        } else {
            onClose();
        }
    };

    const formatTime = (total: number) => {
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    return (
        <Modal
            animationType="slide"
            transparent={true}
            visible={visible}
            onRequestClose={handleClose}
            accessibilityViewIsModal={true}
        >
            <View className="flex-1 justify-center items-center bg-black/85 p-5">
                <View className="bg-[#1a3749] rounded-2xl w-full max-w-md border border-[#f3d275] overflow-hidden">
                    {/* Header */}
                    <View className="flex-row justify-between items-center p-4 border-b border-gray-600">
                        <Text className="text-white text-lg font-bold font-castoro">Record Episode</Text>
                        <Text
                            className="text-lantern-light font-bold font-quicksand"
                            accessibilityLabel={`Storm timer at ${formatTime(stormSeconds)}`}
                        >
                            Storm: {formatTime(stormSeconds)}
                        </Text>
                    </View>

                    {!permissionsGranted ? (
                        <View className="p-6 items-center">
                            <Text className="text-white font-quicksand text-center mb-4">
                                To record a video of the episode, Little Lanterns needs camera and microphone access.
                                Videos are saved only on this device.
                            </Text>
                            <TouchableOpacity
                                className="bg-lantern-marine p-4 rounded-full items-center border border-[#f3d275] w-[80%]"
                                onPress={requestPermissions}
                                accessibilityRole="button"
                                accessibilityLabel="Allow camera and microphone access"
                            >
                                <Text className="text-white font-bold font-quicksand">Allow Access</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                className="mt-4"
                                onPress={onClose}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                accessibilityRole="button"
                                accessibilityLabel="Cancel recording"
                            >
                                <Text className="text-gray-400 font-quicksand underline text-sm">Cancel</Text>
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <>
                            {/* Camera preview */}
                            <View style={{ width: '100%', aspectRatio: 3 / 4 }}>
                                <CameraView
                                    ref={cameraRef}
                                    style={{ flex: 1 }}
                                    facing="back"
                                    mode="video"
                                />
                                {isRecording && (
                                    <View
                                        className="absolute top-3 left-3 flex-row items-center bg-black/60 px-3 py-1.5 rounded-full"
                                        accessibilityRole="alert"
                                        accessibilityLabel={`Recording, ${formatTime(recordSeconds)} elapsed`}
                                    >
                                        <View className="w-2.5 h-2.5 rounded-full bg-red-500 mr-2" />
                                        <Text className="text-white font-bold font-quicksand text-sm">
                                            REC {formatTime(recordSeconds)}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {/* Controls */}
                            <View className="p-4 items-center">
                                {isSaving ? (
                                    <View className="flex-row items-center p-2">
                                        <ActivityIndicator color="#f3d275" />
                                        <Text className="text-white font-quicksand ml-3">Saving video...</Text>
                                    </View>
                                ) : (
                                    <TouchableOpacity
                                        className={`p-4 rounded-full w-[80%] items-center border-2 ${isRecording ? 'bg-red-600 border-red-300' : 'bg-lantern-marine border-lantern-light'}`}
                                        onPress={isRecording ? stopRecording : startRecording}
                                        accessibilityRole="button"
                                        accessibilityLabel={isRecording ? 'Stop and save recording' : 'Start recording'}
                                        accessibilityState={{ busy: isSaving }}
                                    >
                                        <Text className="text-white text-lg font-bold font-quicksand">
                                            {isRecording ? '■ Stop & Save' : '● Record'}
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {!isRecording && !isSaving && (
                                    <TouchableOpacity
                                        className="mt-4"
                                        onPress={onClose}
                                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                        accessibilityRole="button"
                                        accessibilityLabel="Close camera without recording"
                                    >
                                        <Text className="text-gray-400 font-quicksand underline text-sm">Close</Text>
                                    </TouchableOpacity>
                                )}

                                <Text className="text-gray-400 text-xs font-quicksand text-center mt-3">
                                    Saved to this device only. Share from the Review tab.
                                </Text>
                            </View>
                        </>
                    )}
                </View>
            </View>
        </Modal>
    );
}
