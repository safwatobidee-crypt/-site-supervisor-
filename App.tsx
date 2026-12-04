import React, { useEffect } from 'react';
import { Alert, ScrollView, KeyboardAvoidingView } from 'react-native';
import { I18nManager, View, ActivityIndicator, Text } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { StoreProvider, useStore } from './src/store';
import { C, KeyboardHideButton } from './src/ui';
import { UpdateBanner } from './src/UpdateBanner';
import { LightFixHost } from './src/lightFix';
import { StampEraserHost } from './src/stampEraser';
import FeaturesScreen from './src/screens/FeaturesScreen';
import ShareScreen from './src/screens/ShareScreen';
import ExcelWorkScreen from './src/screens/ExcelWorkScreen';
import { feat, allOff } from './src/features';
import TemplatesScreen from './src/screens/TemplatesScreen';
import DailyReportScreen from './src/screens/DailyReportScreen';
import CameraScreen from './src/screens/CameraScreen';
import PhotosScreen from './src/screens/PhotosScreen';
import NotesScreen from './src/screens/NotesScreen';
import NoteEditScreen from './src/screens/NoteEditScreen';
import ImportScreen from './src/screens/ImportScreen';
import WorkOrdersScreen from './src/screens/WorkOrdersScreen';
import WorkOrderEditScreen from './src/screens/WorkOrderEditScreen';
import PlacesScreen from './src/screens/PlacesScreen';
import CompaniesScreen from './src/screens/CompaniesScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import DocsScreen from './src/screens/DocsScreen';
import MoreScreen from './src/screens/MoreScreen';
import TranslateScreen from './src/screens/TranslateScreen';

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const icon = (e: string) => ({ focused }: { focused: boolean }) => <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{e}</Text>;

function Tabs() {
  return (
    <Tab.Navigator screenOptions={{ tabBarActiveTintColor: C.primary, headerStyle: { backgroundColor: C.primary }, headerTintColor: '#fff', tabBarLabelStyle: { fontSize: 11 }, tabBarHideOnKeyboard: true }}>
      <Tab.Screen name="الكاميرا" component={CameraScreen} options={{ headerShown: false, tabBarIcon: icon('📷') }} />
      <Tab.Screen name="الصور" component={PhotosScreen} options={{ tabBarIcon: icon('🖼') }} />
      <Tab.Screen name="الملاحظات" component={NotesScreen} options={{ tabBarIcon: icon('📝') }} />
      <Tab.Screen name="أوامر العمل" component={WorkOrdersScreen} options={{ tabBarIcon: icon('🧰') }} />
      <Tab.Screen name="المزيد" component={MoreScreen} options={{ tabBarIcon: icon('☰') }} />
    </Tab.Navigator>
  );
}

function LightFixGate() {
  const { data, ready } = useStore();
  return ready && feat(data.settings, 'lightFix') ? <LightFixHost /> : null;
}

function StampEraserGate() {
  const { data, ready } = useStore();
  return ready && feat(data.settings, 'stampErase') ? <StampEraserHost /> : null;
}

/** لو صار خطأ يطيّح الشاشة: نعرض زر يطفي المزايا الجديدة بدل ما يقفل التطبيق */
class Guard extends React.Component<{ onSafe: () => void; children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: any) { return { err: String(e?.message || e) }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: '700', textAlign: 'center' }}>صار خطأ في التطبيق</Text>
        <Text style={{ textAlign: 'center', color: '#666' }}>بياناتك سليمة. اضغط الزر يطفي المزايا الجديدة ويرجع التطبيق يشتغل، وبعدها شغّلها وحدة وحدة من "المزيد ← المزايا" عشان تعرف وين المشكلة.</Text>
        <Text style={{ textAlign: 'center', color: '#c92a2a', fontSize: 12 }}>{this.state.err}</Text>
        <Text onPress={() => { this.props.onSafe(); this.setState({ err: null }); }} style={{ backgroundColor: C.primary, color: '#fff', textAlign: 'center', padding: 14, borderRadius: 10, fontSize: 16, fontWeight: '700' }}>تشغيل الوضع الآمن</Text>
        <Text onPress={() => this.setState({ err: null })} style={{ textAlign: 'center', color: C.primary, padding: 10 }}>المحاولة مرة ثانية</Text>
      </ScrollView>
    );
  }
}

function Root() {
  const { ready, safeMode, update } = useStore();
  useEffect(() => {
    if (safeMode) Alert.alert('الوضع الآمن', 'التطبيق طاح أكثر من مرة وقت التشغيل، فطفّيت المزايا الجديدة. بياناتك سليمة. تقدر تشغلها من المزيد ← المزايا.');
  }, [safeMode]);
  const safe = () => update(d => ({ ...d, settings: { ...d.settings, features: allOff() } }));
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" color={C.primary} /></View>;
  return (
    <Guard onSafe={safe}>
    <NavigationContainer theme={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: C.primary, background: C.bg } }}>
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: C.primary }, headerTintColor: '#fff' }}>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="NoteEdit" component={NoteEditScreen} options={{ title: 'ملاحظة' }} />
        <Stack.Screen name="Import" component={ImportScreen} options={{ title: 'استيراد سناق لست' }} />
        <Stack.Screen name="WorkOrderEdit" component={WorkOrderEditScreen} options={{ title: 'أمر عمل' }} />
        <Stack.Screen name="Places" component={PlacesScreen} options={{ title: 'المواقع والمرافق' }} />
        <Stack.Screen name="Companies" component={CompaniesScreen} options={{ title: 'الشركات' }} />
        <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'الإعدادات والختم' }} />
 <Stack.Screen name="Templates" component={TemplatesScreen} options={{ title: 'تنسيق التقارير وفريق العمل' }} />
        <Stack.Screen name="Daily" component={DailyReportScreen} options={{ title: 'التقرير اليومي' }} />
        <Stack.Screen name="Features" component={FeaturesScreen} options={{ title: 'المزايا' }} />
        <Stack.Screen name="ExcelWork" component={ExcelWorkScreen} options={{ title: 'مساحة Excel' }} />
        <Stack.Screen name="Share" component={ShareScreen} options={{ title: 'المشاركة والنسخة الاحتياطية' }} />
        <Stack.Screen name="Docs" component={DocsScreen} options={{ title: 'الملفات والذكاء الاصطناعي' }} />
        <Stack.Screen name="Translate" component={TranslateScreen} options={{ title: 'ترجمة سريعة' }} />
      </Stack.Navigator>
    </NavigationContainer>
    </Guard>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <StatusBar style="light" />
        {/* التطبيق يرسم خلف أشرطة النظام، فالكيبورد ما يصغّر الشاشة لحاله: نرفع المحتوى بمقدار الكيبورد */}
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <Root />
        </KeyboardAvoidingView>
        <KeyboardHideButton />
        <UpdateBanner />
        <LightFixGate />
        <StampEraserGate />
      </StoreProvider>
    </SafeAreaProvider>
  );
}
