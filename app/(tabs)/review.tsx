import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useFocusEffect } from 'expo-router';
import { collection, onSnapshot, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Dimensions, ImageBackground, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { BarChart, LineChart, PieChart } from 'react-native-gifted-charts';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ConfirmModal from '../../components/ConfirmModal';
import { getCalmLabel, getCategoryForCalmKey } from '../../constants/calmCategories';
import { useChild } from '../../hooks/use-child';
import { deleteSeizureVideo, getVideoUri, listSeizureVideos, SeizureVideo } from '../../lib/videoStorage';
import { auth, db } from '../../firebaseConfig';
import i18n from '../i18n';

const screenWidth = Dimensions.get('window').width;

type FilterType = '30' | '90' | 'YTD';

type Episode = {
    id: string;
    timestamp: Date;
    duration_seconds: number;
    notes?: string;
    calmed_by?: string;
};

type GILog = {
    id: string;
    timestamp: Date;
    type: number;
};

/**
 * Quotes a value for CSV and neutralises spreadsheet formula injection:
 * values starting with = + - @ (or tab/CR) are prefixed with a single quote
 * so Excel/Sheets treat them as text rather than executing them.
 */
const csvField = (value: unknown): string => {
    if (value === null || value === undefined || value === '') return '';
    let text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
};

export default function ReviewScreen() {
    const insets = useSafeAreaInsets();
    const { childId } = useChild();
    const [selectedFilter, setSelectedFilter] = useState<FilterType>('30');

    // Raw Data
    const [allEpisodes, setAllEpisodes] = useState<Episode[]>([]);
    const [allGILogs, setAllGILogs] = useState<GILog[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const [detailModalVisible, setDetailModalVisible] = useState(false);
    const [selectedPoint, setSelectedPoint] = useState<any>(null);

    // Locally saved seizure videos
    const [videos, setVideos] = useState<SeizureVideo[]>([]);
    const [pendingVideoDelete, setPendingVideoDelete] = useState<string | null>(null);

    // Refresh the video list whenever this tab gains focus
    useFocusEffect(
        useCallback(() => {
            if (!childId) { setVideos([]); return; }
            let cancelled = false;
            listSeizureVideos(childId).then(v => { if (!cancelled) setVideos(v); });
            return () => { cancelled = true; };
        }, [childId])
    );

    const handleShareVideo = async (video: SeizureVideo) => {
        try {
            if (!(await Sharing.isAvailableAsync())) {
                Alert.alert(i18n.t('sharingUnavailableTitle'), i18n.t('sharingUnavailableMessage'));
                return;
            }
            await Sharing.shareAsync(getVideoUri(video.fileName), {
                mimeType: 'video/mp4',
                dialogTitle: i18n.t('videoShareDialogTitle'),
            });
        } catch (e) {
            console.error('Video share failed:', e);
            Alert.alert(i18n.t('errorTitle'), i18n.t('videoShareError'));
        }
    };

    const confirmVideoDelete = async () => {
        if (!pendingVideoDelete) return;
        const fileName = pendingVideoDelete;
        setPendingVideoDelete(null);
        try {
            await deleteSeizureVideo(fileName);
            setVideos(v => v.filter(x => x.fileName !== fileName));
        } catch (e) {
            console.error('Video delete failed:', e);
            Alert.alert(i18n.t('errorTitle'), i18n.t('videoDeleteError'));
        }
    };

    const formatVideoDuration = (total: number) => {
        const m = Math.floor(total / 60);
        const s = total % 60;
        return m > 0 ? `${m}m ${s}s` : `${s}s`;
    };

    // Fetch Date Logic: Minimum of 30 days, 90 days, or Jan 1st of current year.
    useEffect(() => {
        const now = new Date();
        const thirtyDaysAgo = new Date(now);
        thirtyDaysAgo.setDate(now.getDate() - 30);

        const ninetyDaysAgo = new Date(now);
        ninetyDaysAgo.setDate(now.getDate() - 90);

        const startOfYear = new Date(now.getFullYear(), 0, 1);

        // Find the absolute oldest date we need to fetch
        const minDate = new Date(Math.min(thirtyDaysAgo.getTime(), ninetyDaysAgo.getTime(), startOfYear.getTime()));

        if (!childId) return;

        const unsubEpisodes = onSnapshot(
            query(
                collection(db, "episodes"),
                where("childId", "==", childId),
                where("timestamp", ">=", Timestamp.fromDate(minDate)),
                orderBy("timestamp", "asc")
            ),
            (snapshot) => {
                setAllEpisodes(snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data(),
                    timestamp: doc.data().timestamp.toDate(),
                } as Episode)));
                setIsLoading(false);
            },
            (error) => {
                console.error("Error fetching episodes:", error);
                setIsLoading(false);
            }
        );

        const unsubGI = onSnapshot(
            query(
                collection(db, "gi_logs"),
                where("childId", "==", childId),
                where("timestamp", ">=", Timestamp.fromDate(minDate)),
                orderBy("timestamp", "asc")
            ),
            (snapshot) => {
                setAllGILogs(snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data(),
                    timestamp: doc.data().timestamp.toDate(),
                } as GILog)));
            }
        );

        return () => {
            unsubEpisodes();
            unsubGI();
        };
    }, [childId]);

    // 1. FILTERING
    const { filteredEpisodes, filteredGI, filterStartDate } = useMemo(() => {
        const now = new Date();
        let startDate = new Date();
        if (selectedFilter === '30') startDate.setDate(now.getDate() - 30);
        else if (selectedFilter === '90') startDate.setDate(now.getDate() - 90);
        else if (selectedFilter === 'YTD') startDate = new Date(now.getFullYear(), 0, 1);

        startDate.setHours(0, 0, 0, 0);

        return {
            filteredEpisodes: allEpisodes.filter(e => e.timestamp >= startDate),
            filteredGI: allGILogs.filter(g => g.timestamp >= startDate),
            filterStartDate: startDate
        };
    }, [allEpisodes, allGILogs, selectedFilter]);

    // Export to CSV
    const exportToCSV = async () => {
        if (allEpisodes.length === 0 && allGILogs.length === 0) {
            Alert.alert(i18n.t('exportNoData'));
            return;
        }

        try {
            // CSV Header
            let csvContent = "Type,Date,Time,Duration (Minutes),Bristol/GI Type,Calmed By,Notes\n";

            // Map Episodes (Storms)
            allEpisodes.forEach(ep => {
                const dateStr = ep.timestamp.toLocaleDateString();
                const timeStr = ep.timestamp.toLocaleTimeString();
                const durationMins = (ep.duration_seconds / 60).toFixed(2);

                const safeNotes = csvField(ep.notes);
                const safeCalm = csvField(ep.calmed_by);

                csvContent += `Storm,${dateStr},${timeStr},${durationMins},,${safeCalm},${safeNotes}\n`;
            });

            // Map GI Logs
            allGILogs.forEach(gi => {
                const dateStr = gi.timestamp.toLocaleDateString();
                const timeStr = gi.timestamp.toLocaleTimeString();

                csvContent += `GI Log,${dateStr},${timeStr},,${gi.type},,\n`;
            });

            // Generate File
            const fileName = `LittleLanterns_Export_${Date.now()}.csv`;
            // Temporary cache (not backed up), removed once sharing finishes, so
            // exported health data doesn't pile up on the device.
            const filePath = `${FileSystem.cacheDirectory}${fileName}`;

            await FileSystem.writeAsStringAsync(filePath, csvContent, {
                encoding: FileSystem.EncodingType.UTF8
            });

            // Share File
            try {
                const isAvailable = await Sharing.isAvailableAsync();
                if (isAvailable) {
                    await Sharing.shareAsync(filePath, {
                        dialogTitle: 'Export Little Lanterns Data',
                        mimeType: 'text/csv',
                        UTI: 'public.comma-separated-values-text'
                    });
                } else {
                    Alert.alert("Sharing is not available on this platform.");
                }
            } finally {
                await FileSystem.deleteAsync(filePath, { idempotent: true });
            }

        } catch (error) {
            console.error("CSV Export Error:", error);
            Alert.alert(i18n.t('exportError'));
        }
    };


    // 2. HEATMAP DATA PREP (24 Grid)
    // Y-axis = Days (Sun-Sat), X-axis = Hours (0-23)
    const heatmapData = useMemo(() => {
        const grid: number[][] = Array(7).fill(null).map(() => Array(24).fill(0));
        let maxVal = 0;

        filteredEpisodes.forEach(ep => {
            const day = ep.timestamp.getDay(); // 0 is Sunday
            const hour = ep.timestamp.getHours(); // 0-23
            // Sum duration in minutes
            grid[day][hour] += ep.duration_seconds / 60;
            if (grid[day][hour] > maxVal) maxVal = grid[day][hour];
        });

        return { grid, maxVal };
    }, [filteredEpisodes]);

    // Grouping Helper (Day/Week/Month)
    const getGroupKey = (date: Date, filter: FilterType) => {
        if (filter === '30') {
            // Group by Day: "MM/DD"
            return `${date.getMonth() + 1}/${date.getDate()}`;
        } else if (filter === '90') {
            // Group by Week: "Wk X"
            // Use ISO week logic or simple custom offset
            const startOfYear = new Date(date.getFullYear(), 0, 1);
            const days = Math.floor((date.getTime() - startOfYear.getTime()) / (24 * 60 * 60 * 1000));
            const weekNumber = Math.ceil((date.getDay() + 1 + days) / 7);
            return `Wk${weekNumber}`;
        } else {
            // Group by Month: "Jan", "Feb"
            const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            return months[date.getMonth()];
        }
    };

    // Initialize groupings to ensure sequential layout (even if 0)
    const initializeGroups = (filter: FilterType, startDate: Date) => {
        const groups: string[] = [];
        const now = new Date();
        let curr = new Date(startDate);

        while (curr <= now) {
            const key = getGroupKey(curr, filter);
            if (groups.length === 0 || groups[groups.length - 1] !== key) {
                groups.push(key);
            }
            curr.setDate(curr.getDate() + 1); // Advance by day to catch every group boundary
        }
        return groups;
    };

    // 3. INCIDENT STACKED BAR CHART & DURATION VS FREQ PREP
    const { stackedBarData, lineChartData, lineChartData2 } = useMemo(() => {
        const orderedKeys = initializeGroups(selectedFilter, filterStartDate);

        const epGrouped: Record<string, { count: number, totalDuration: number }> = {};
        const giGrouped: Record<string, { count: number }> = {};

        orderedKeys.forEach(k => {
            epGrouped[k] = { count: 0, totalDuration: 0 };
            giGrouped[k] = { count: 0 };
        });

        filteredEpisodes.forEach(ep => {
            const key = getGroupKey(ep.timestamp, selectedFilter);
            if (epGrouped[key]) {
                epGrouped[key].count += 1;
                epGrouped[key].totalDuration += (ep.duration_seconds / 60);
            }
        });

        filteredGI.forEach(gi => {
            const key = getGroupKey(gi.timestamp, selectedFilter);
            // Consider "Distress" GI as types 1, 2, 6, 7 (Constipation or Diarrhea)
            if (giGrouped[key] && (gi.type <= 2 || gi.type >= 6)) {
                giGrouped[key].count += 1;
            }
        });

        const stackedResult: any[] = [];
        const freqLine: any[] = [];
        const durLine: any[] = [];

        // To prevent overcrowding x-axis on 30 day view
        const numLabels = orderedKeys.length;
        const labelInterval = numLabels > 15 ? Math.ceil(numLabels / 6) : 1;

        orderedKeys.forEach((key, index) => {
            const showLabel = index % labelInterval === 0 || index === numLabels - 1;

            // Stacked Bar Data
            stackedResult.push({
                stacks: [
                    { value: giGrouped[key].count, color: '#f87171', marginBottom: 2 }, // Red for GI
                    { value: epGrouped[key].count, color: '#facc15' } // Yellow for Storms
                ],
                label: showLabel ? key : '',
            });

            // Line Chart Data
            freqLine.push({
                value: epGrouped[key].count,
                label: showLabel ? key : '',
                dataPointText: epGrouped[key].count > 0 ? epGrouped[key].count.toString() : ''
            });

            const avgDur = epGrouped[key].count > 0 ? (epGrouped[key].totalDuration / epGrouped[key].count) : 0;
            durLine.push({
                value: avgDur,
            });
        });

        return { stackedBarData: stackedResult, lineChartData: freqLine, lineChartData2: durLine };
    }, [filteredEpisodes, filteredGI, selectedFilter, filterStartDate]);

    const pieChartData = useMemo(() => {
        const counts: Record<string, number> = {};
        const colorMap: Record<string, string> = {};
        let total = 0;

        filteredEpisodes.forEach(ep => {
            if (!ep.calmed_by) return;
            const label = getCalmLabel(ep.calmed_by, (key: string) => i18n.t(key));
            const category = getCategoryForCalmKey(ep.calmed_by);

            if (!counts[label]) {
                counts[label] = 0;
                colorMap[label] = category.color; // Map the specific label to its parent category color
            }

            counts[label]++;
            total++;
        });

        const result = [];
        for (const [label, count] of Object.entries(counts)) {
            const percentage = Math.round((count / total) * 100);
            result.push({
                value: count,
                color: colorMap[label],
                text: `${percentage}%`,
                title: label
            });
        }

        // Sort by largest segments first
        return result.sort((a, b) => b.value - a.value);
    }, [filteredEpisodes]);


    const renderHeatmap = () => {
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const hours = [0, 4, 8, 12, 16, 20]; // Just showing some axis labels

        return (
            <View className="bg-[#1a1a1a] p-4 rounded-xl border border-gray-700 w-full mb-8">
                <Text className="text-white text-lg font-bold mb-1 font-quicksand">Episode Heatmap</Text>
                <Text className="text-gray-400 text-xs mb-4 font-quicksand">Distribution of episodes over 24 hours.</Text>

                <View className="flex-row w-full">
                    {/* Y-Axis */}
                    <View className="mr-2 mt-6 justify-between" style={{ height: 7 * 16 + 6 * 4 }}>
                        {days.map(d => <Text key={d} className="text-gray-400 text-[10px] h-4 font-quicksand">{d}</Text>)}
                    </View>

                    {/* Grid */}
                    <View className="flex-1">
                        {/* X-Axis labels */}
                        <View className="flex-row justify-between mb-2">
                            {hours.map(h => <Text key={h} className="text-gray-400 text-[10px] font-quicksand">{h}:00</Text>)}
                        </View>

                        {heatmapData.grid.map((row, dayIdx) => (
                            <View key={dayIdx} className="flex-row justify-between mb-1 w-full">
                                {row.map((val, hourIdx) => {
                                    // Calculate opacity based on max value (ensure min opacity if > 0)
                                    const opacity = val === 0 ? 0.05 : Math.max(0.2, val / heatmapData.maxVal);
                                    return (
                                        <View
                                            key={hourIdx}
                                            style={{
                                                flex: 1, // Let it shrink to fit perfectly
                                                height: 16,
                                                backgroundColor: `rgba(243, 210, 117, ${opacity})`,
                                                marginHorizontal: 1,
                                                borderRadius: 2
                                            }}
                                        />
                                    );
                                })}
                            </View>
                        ))}
                        <View className="flex-row items-center justify-between mt-4">
                            <Text className="text-gray-400 text-xs font-quicksand">Less</Text>
                            <View className="flex-row gap-1">
                                <View className="w-4 h-4 bg-[#f3d275] opacity-10 rounded-sm" />
                                <View className="w-4 h-4 bg-[#f3d275] opacity-40 rounded-sm" />
                                <View className="w-4 h-4 bg-[#f3d275] opacity-70 rounded-sm" />
                                <View className="w-4 h-4 bg-[#f3d275] opacity-100 rounded-sm" />
                            </View>
                            <Text className="text-gray-400 text-xs font-quicksand">More</Text>
                        </View>
                    </View>
                </View>
            </View>
        );
    };

    return (
        <ImageBackground source={require('../../assets/images/background.webp')} resizeMode="cover" className="flex-1">
            <View className="flex-1 bg-black/85" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>

                {/* Header & Filter */}
                <View className="px-5 pt-5 pb-2 border-b border-gray-800">
                    <Text className="text-white text-3xl font-bold mb-4 text-center font-castoro">{i18n.t('tabReview')}</Text>

                    <View className="flex-row bg-[#1a1a1a] rounded-lg p-1 border border-gray-700">
                        {(['30', '90', 'YTD'] as FilterType[]).map(f => (
                            <TouchableOpacity
                                key={f}
                                onPress={() => setSelectedFilter(f)}
                                className={`flex-1 py-2 rounded-md items-center ${selectedFilter === f ? 'bg-amber-600' : 'bg-transparent'}`}
                                accessibilityRole="radio"
                                accessibilityLabel={f === 'YTD' ? 'Year to date' : `${f} days`}
                                accessibilityState={{ selected: selectedFilter === f }}
                            >
                                <Text className={`font-bold font-quicksand ${selectedFilter === f ? 'text-white' : 'text-gray-400'}`}>
                                    {f === 'YTD' ? 'YTD' : `${f} Days`}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    <TouchableOpacity
                        className="mt-3 bg-gray-800 py-2 px-4 rounded-lg self-end border border-gray-600"
                        onPress={exportToCSV}
                        accessibilityRole="button"
                        accessibilityLabel={i18n.t('exportData')}
                    >
                        <Text className="text-white text-sm font-bold font-quicksand">↓ {i18n.t('exportData')}</Text>
                    </TouchableOpacity>
                </View>

                {isLoading ? (
                    <View className="flex-1 justify-center items-center">
                        <Text className="text-gray-400 font-quicksand">Loading data...</Text>
                    </View>
                ) : allEpisodes.length === 0 && allGILogs.length === 0 ? (
                    <View className="flex-1 justify-center items-center px-8">
                        <Text className="text-white text-xl font-castoro mb-2">No Data Yet</Text>
                        <Text className="text-gray-400 font-quicksand text-center">Track your first storm or GI event to see your patterns visualized here.</Text>
                    </View>
                ) : (
                    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 160 }}>

                        {/* 1. Heatmap View */}
                        {renderHeatmap()}

                        {/* 2. Incident Stacked Bar Chart */}
                        <View className="bg-[#1a1a1a] p-4 rounded-xl border border-gray-700 w-full mb-8">
                            <Text className="text-white text-lg font-bold mb-1 font-quicksand">Incident Stacks</Text>
                            <Text className="text-gray-400 text-xs mb-6 font-quicksand">Red = GI Distress | Yellow = Storms</Text>
                            <View style={{ marginLeft: -10 }}>
                                <BarChart
                                    stackData={stackedBarData}
                                    width={screenWidth - 100}
                                    height={200}
                                    barWidth={(screenWidth - 120) / Math.max(stackedBarData.length, 1) - 4}
                                    spacing={4}
                                    hideRules
                                    xAxisThickness={1}
                                    yAxisThickness={0}
                                    xAxisColor="gray"
                                    yAxisTextStyle={{ color: 'gray', fontSize: 10 }}
                                    xAxisLabelTextStyle={{ color: 'gray', fontSize: 10, width: 40, marginLeft: -10 }}
                                    noOfSections={4}
                                    isAnimated
                                />
                            </View>
                        </View>

                        {/* 3. Duration vs Frequency Line Graph */}
                        <View className="bg-[#1a1a1a] p-4 rounded-xl border border-gray-700 w-full mb-8">
                            <Text className="text-white text-lg font-bold mb-1 font-quicksand">Duration vs. Frequency</Text>
                            <Text className="text-gray-400 text-xs mb-6 font-quicksand">Solid = Count | Dashed = Avg Duration (mins)</Text>
                            <View style={{ marginLeft: -10 }}>
                                <LineChart
                                    data={lineChartData}
                                    data2={lineChartData2}
                                    width={screenWidth - 100}
                                    height={200}
                                    spacing={(screenWidth - 120) / Math.max(lineChartData.length - 1, 1)}
                                    color="#facc15" // Yellow for Count
                                    color2="#4ade80" // Green for Duration
                                    strokeDashArray2={[5, 5]}
                                    thickness={3}
                                    thickness2={2}
                                    dataPointsColor="#facc15"
                                    dataPointsColor2="#4ade80"
                                    dataPointsRadius={3}
                                    dataPointsRadius2={3}
                                    hideRules
                                    xAxisThickness={1}
                                    yAxisThickness={0}
                                    xAxisColor="gray"
                                    yAxisTextStyle={{ color: 'gray', fontSize: 10 }}
                                    xAxisLabelTextStyle={{ color: 'gray', fontSize: 10, width: 40, marginLeft: -10 }}
                                    noOfSections={4}
                                    isAnimated
                                />
                            </View>
                        </View>

                        {/* 4. Effective Interventions Pie Chart */}
                        <View className="bg-[#1a1a1a] p-4 rounded-xl border border-gray-700 w-full mb-8">
                            <Text className="text-white text-lg font-bold mb-1 font-quicksand">Effective Interventions</Text>
                            <Text className="text-gray-400 text-xs mb-6 font-quicksand">What successfully resolved the storm?</Text>

                            {pieChartData.length > 0 ? (
                                <View className="items-center w-full">
                                    <PieChart
                                        data={pieChartData}
                                        donut
                                        sectionAutoFocus
                                        radius={100}
                                        innerRadius={60}
                                        innerCircleColor="#1a1a1a"
                                        textColor="white"
                                        textSize={10}
                                        showText
                                        textBackgroundRadius={12}
                                    />
                                    <View className="w-full mt-6">
                                        {pieChartData.map((item, index) => (
                                            <View key={index} className="flex-row items-center mb-2">
                                                <View className="w-4 h-4 rounded-full mr-3" style={{ backgroundColor: item.color }} />
                                                <Text className="text-white text-sm font-quicksand">{item.title} ({item.value})</Text>
                                            </View>
                                        ))}
                                    </View>
                                </View>
                            ) : (
                                <Text className="text-gray-400 font-quicksand text-center py-4">No intervention data saved yet.</Text>
                            )}
                        </View>

                        {/* Seizure Videos (stored locally on this device) */}
                        <View className="bg-[#1a1a1a] p-5 rounded-2xl mb-6 border border-gray-800">
                            <Text className="text-white text-lg font-bold mb-1 font-quicksand">{i18n.t('videosTitle')}</Text>
                            <Text className="text-gray-400 text-xs mb-4 font-quicksand">
                                {i18n.t('videosSubtitle')}
                            </Text>

                            {videos.length === 0 ? (
                                <Text className="text-gray-400 font-quicksand text-center py-4">
                                    {i18n.t('videosEmpty')}
                                </Text>
                            ) : (
                                videos.map((video) => {
                                    const recordedDate = new Date(video.recordedAt);
                                    return (
                                        <View
                                            key={video.fileName}
                                            className="bg-[#2a2a2a] p-4 rounded-xl mb-3"
                                        >
                                            <View className="flex-row justify-between items-center mb-3">
                                                <View className="flex-1">
                                                    <Text className="text-white font-bold font-quicksand">
                                                        {recordedDate.toLocaleDateString()} {recordedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </Text>
                                                    <Text className="text-gray-400 text-xs font-quicksand">
                                                        {i18n.t('videoLength', { duration: formatVideoDuration(video.durationSeconds) })}
                                                        {video.stormSecondsAtStart > 0 ? i18n.t('videoStartedInto', { duration: formatVideoDuration(video.stormSecondsAtStart) }) : ''}
                                                    </Text>
                                                </View>
                                            </View>
                                            <View className="flex-row gap-3">
                                                <TouchableOpacity
                                                    className="flex-1 bg-lantern-marine p-3 rounded-full items-center border border-lantern-light/60"
                                                    onPress={() => handleShareVideo(video)}
                                                    accessibilityRole="button"
                                                    accessibilityLabel={i18n.t('videoShareA11y', { date: recordedDate.toLocaleString() })}
                                                    accessibilityHint={i18n.t('videoShareHint')}
                                                >
                                                    <Text className="text-white font-bold font-quicksand text-sm">{i18n.t('videoShare')}</Text>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    className="px-5 p-3 rounded-full items-center border border-red-900/60"
                                                    onPress={() => setPendingVideoDelete(video.fileName)}
                                                    accessibilityRole="button"
                                                    accessibilityLabel={i18n.t('videoDeleteA11y', { date: recordedDate.toLocaleString() })}
                                                >
                                                    <Text className="text-red-400 font-bold font-quicksand text-sm">{i18n.t('deleteLog')}</Text>
                                                </TouchableOpacity>
                                            </View>
                                        </View>
                                    );
                                })
                            )}
                        </View>

                    </ScrollView>
                )}

                {/* Confirm video delete */}
                <ConfirmModal
                    visible={pendingVideoDelete !== null}
                    title={i18n.t('videoDeleteTitle')}
                    message={i18n.t('videoDeleteMessage')}
                    onConfirm={confirmVideoDelete}
                    onCancel={() => setPendingVideoDelete(null)}
                />
            </View>
        </ImageBackground>
    );
}
