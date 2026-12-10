import { Pressable, StyleSheet, Text, View } from 'react-native'
import Feather from '@expo/vector-icons/Feather'
import type { ComponentProps } from 'react'
import type { useTabKeyboard } from './tab-keyboard'
import { color } from './theme'

export const studentTabs = ['Harita', 'Tesisler', 'Kampüs Ağı', 'Rezervasyonlar', 'Fırsatlar'] as const
export type StudentTab = typeof studentTabs[number]

const tabIcons = {
  Tesisler: 'map-pin',
  Rezervasyonlar: 'calendar',
  Harita: 'map',
  Fırsatlar: 'tag',
  'Kampüs Ağı': 'users',
} satisfies Record<StudentTab, ComponentProps<typeof Feather>['name']>

export function StudentTabBar({ selected, keyboard, networkUnread, facilityUnread, onSelect }: {
  // The highlighted tab, or undefined while an account overlay covers the pages.
  selected: StudentTab | undefined
  keyboard: ReturnType<typeof useTabKeyboard<StudentTab>>
  networkUnread: number
  facilityUnread: number
  onSelect: (tab: StudentTab) => void
}) {
  return <View role="navigation" accessibilityLabel="Öğrenci bölümleri">
    <View accessibilityRole="tablist" accessibilityLabel="Öğrenci menüsü" style={styles.nav} {...keyboard.group}>
      {studentTabs.map(label => {
        const active = selected === label
        const unread = label === 'Kampüs Ağı' ? networkUnread : label === 'Tesisler' ? facilityUnread : 0
        return <Pressable key={label} accessibilityRole="tab" aria-selected={active} {...keyboard.tab(label)}
          accessibilityLabel={unread ? `${label}, ${unread} ${label === 'Tesisler' ? 'yeni boş saat' : 'okunmamış mesaj'}` : label}
          onPress={() => onSelect(label)} style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
          <View style={[styles.tabIcon, active && styles.activeIcon]} aria-hidden>
            <Feather name={tabIcons[label]} color={active ? color.forest : color.muted} size={23} />
            {unread > 0 && <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{unread > 99 ? '99+' : unread}</Text></View>}
          </View>
        </Pressable>
      })}
    </View>
  </View>
}

const styles = StyleSheet.create({
  nav: { width: '100%', maxWidth: 680, alignSelf: 'center', backgroundColor: color.paper, borderTopWidth: 1, borderColor: color.line, flexDirection: 'row', padding: 4, gap: 2 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  tabIcon: { alignItems: 'center', justifyContent: 'center', width: 44, minHeight: 36, borderRadius: 9 },
  tabBadge: { position: 'absolute', left: 30, top: 0, borderRadius: 9, backgroundColor: color.forest, minWidth: 17, minHeight: 17, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  tabBadgeText: { color: color.surface, fontSize: 10, fontWeight: '800' },
  pressed: { opacity: 0.76 },
  activeIcon: { backgroundColor: color.accent },
})
