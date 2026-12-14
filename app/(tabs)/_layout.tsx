import React from 'react';
import { PixelRatio, Text, View, StyleSheet } from 'react-native';
import { Tabs } from 'expo-router';
import { RangeNoticeBanner } from '@/components/mesh/RangeNoticeBanner';
import { RelayKeepPrompt } from '@/components/mesh/RelayConsentSheet';
import { Ionicons } from '@/components/ui/Icon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { AppIcons } from '@/theme/icons';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { tabBarMinHeight, TAB_BAR_MIN_BOTTOM_INSET, TAB_BAR_PADDING_TOP } from '@/theme/tabBarLayout';
import { tree140 } from '@/i18n/settingsTree140';
import { PlatinumTabBar } from '@/components/ui/PlatinumTabBar';

function TabIcon({
  name,
  color,
}: {
  name: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  focused: boolean;
}) {
  return (
    // 11.7.0: PlatinumTabBar draws the animated selected pill; the icon only keeps its 56×32 slot.
    <View style={styles.pill} accessibilityElementsHidden>
      <Ionicons name={name} size={24} color={color} />
    </View>
  );
}

/**
 * v11.4.2 look pass: keep the user-requested "Hajj & Umrah" label (do not rename to Guide).
 * 12 sp medium labels may wrap to two lines; no shrink-to-fit. 24 dp icons sit on a 56×32
 * selected-indicator pill. The bar grows with the system font scale.
 */
export default function TabLayout() {
  const { language, appMode } = useAppStore();
  const strings = t(language);
  const tr = tree140(language);
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, TAB_BAR_MIN_BOTTOM_INSET);
  const fontScale = PixelRatio.getFontScale();
  const barMinHeight = tabBarMinHeight(insets.bottom, fontScale);

  return (
    <View style={{ flex: 1 }}>
      <RangeNoticeBanner />
      <RelayKeepPrompt />
      <View style={{ flex: 1 }}>
    <Tabs
      tabBar={(props) => <PlatinumTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: PlatinumTheme.colors.bg },
        tabBarStyle: {
          backgroundColor: PlatinumTheme.colors.surface,
          borderTopColor: PlatinumTheme.colors.border,
          minHeight: barMinHeight,
          paddingBottom: bottomInset,
          paddingTop: TAB_BAR_PADDING_TOP,
        },
        tabBarActiveTintColor:
          appMode === 'pilgrimage' ? PlatinumTheme.colors.gold : PlatinumTheme.colors.cyan,
        tabBarInactiveTintColor: PlatinumTheme.colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '500',
        },
        tabBarLabel: ({ color, children }) => (
          <Text
            numberOfLines={2}
            style={{
              color,
              fontSize: 12,
              lineHeight: 16,
              fontWeight: '500',
              textAlign: 'center',
              paddingHorizontal: 1,
            }}
          >
            {children}
          </Text>
        ),
      }}
    >
      <Tabs.Screen
        name="chat"
        options={{
          title: strings.tabChat,
          tabBarAccessibilityLabel: strings.tabChat,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name={AppIcons.chat} color={String(color)} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="people"
        options={{
          title: tr.tabPeople,
          tabBarAccessibilityLabel: tr.tabPeople,
          tabBarIcon: ({ color, focused }) => <TabIcon name="people-outline" color={String(color)} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="tawaf"
        options={{
          // t626u: Guides tab is the Umrah ritual hub (Duas, Tawaf/Sa'i counters, Ihram steps).
          // Label kept as the user asked earlier: "Hajj & Umrah".
          title: strings.tabTawaf,
          tabBarAccessibilityLabel: strings.tabTawaf,
          tabBarIcon: ({ color, focused }) => <TabIcon name="book-outline" color={String(color)} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="radar"
        options={{
          title: 'SOS',
          tabBarAccessibilityLabel: 'SOS',
          tabBarIcon: ({ color, focused }) => <TabIcon name="alert-circle-outline" color={String(color)} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="prefs"
        options={{
          title: tr.settingsTab,
          tabBarAccessibilityLabel: tr.settingsTab,
          tabBarIcon: ({ color, focused }) => <TabIcon name="settings-outline" color={String(color)} focused={focused} />,
        }}
      />
      <Tabs.Screen name="vault" options={{ href: null, title: strings.tabToolkit }} />
      <Tabs.Screen name="ziyarah" options={{ href: null, title: strings.tabWayfinder }} />
      <Tabs.Screen name="guide" options={{ href: null }} />
    </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    width: 56,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
