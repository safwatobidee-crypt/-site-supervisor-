import React, { useEffect } from 'react';
import { I18nManager, View, ActivityIndicator, Text } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { StoreProvider, useStore } from './src/store';
import { C } from './src/ui';
import { UpdateBanner } from './src/UpdateBanner';
import { LightFixHost } from './src/lightFix';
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

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const icon = (e: string) => ({ focused }: { focused: boolean }) => <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{e}</Text>;

function Tabs() {
  return (
    <Tab.Navigator screenOptions={{ tabBarActiveTintColor: C.primary, headerStyle: { backgroundColor: C.primary }, headerTintColor: '#fff', tabBarLabelStyle: { fontSize: 11 } }}>
      <Tab.Screen name="الكاميرا" component={CameraScreen} options={{ headerShown: false, tabBarIcon: icon('📷') }} />
      <Tab.Screen name="الصور" component={PhotosScreen} options={{ tabBarIcon: icon('🖼') }} />
      <Tab.Screen name="الملاحظات" component={NotesScreen} options={{ tabBarIcon: icon('📝') }} />
      <Tab.Screen name="أوامر العمل" component={WorkOrdersScreen} options={{ tabBarIcon: icon('🧰') }} />
      <Tab.Screen name="المزيد" component={MoreScreen} options={{ tabBarIcon: icon('☰') }} />
    </Tab.Navigator>
  );
}

function Root() {
  const { ready } = useStore();
  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" color={C.primary} /></View>;
  return (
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
        <Stack.Screen name="Docs" component={DocsScreen} options={{ title: 'الملفات والذكاء الاصطناعي' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <StatusBar style="light" />
        <Root />
        <UpdateBanner />
        <LightFixHost />
      </StoreProvider>
    </SafeAreaProvider>
  );
}
