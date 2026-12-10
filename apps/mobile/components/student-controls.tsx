import Feather from '@expo/vector-icons/Feather'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTabKeyboard } from './tab-keyboard'
import { color, displayFont } from './theme'

export function Button({ label, onPress, disabled, secondary }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>
}

export function IconButton({ icon, label, onPress, disabled, busy, expanded, tinted }: {
  icon: ComponentProps<typeof Feather>['name']
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
  expanded?: boolean
  tinted?: boolean
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled }} aria-expanded={expanded}
    onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.iconButton, tinted && styles.secondary, disabled && styles.disabled, pressed && styles.pressed]}>
    {busy ? <ActivityIndicator size="small" color={color.action} />
      : <Feather name={icon} size={20} color={color.action} aria-hidden />}
  </Pressable>
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>
}

export function EmptyState({ icon, title, description, children }: {
  icon: ComponentProps<typeof Feather>['name']
  title: string
  description?: string
  children?: ReactNode
}) {
  return <View style={styles.empty}>
    <View style={styles.emptyIcon} aria-hidden>
      <Feather name={icon} size={21} color={color.action} />
    </View>
    <View style={styles.emptyCopy}>
      <Text accessibilityRole="header" style={styles.emptyTitle}>{title}</Text>
      {description && <Text style={styles.small}>{description}</Text>}
      {children}
    </View>
  </View>
}

export function Field({ label, value, change, mode = 'text', multiline, maxLength }: { label: string; value: string; change: (value: string) => void; mode?: 'text' | 'email' | 'numeric' | 'decimal'; multiline?: boolean; maxLength?: number }) {
  return <View style={styles.field}>
    <Text style={styles.small}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={change} inputMode={mode}
      autoCapitalize={mode === 'text' ? 'sentences' : 'none'}
      autoComplete={mode === 'email' ? 'email' : label === 'Giriş kodu' ? 'one-time-code' : 'off'}
      multiline={multiline} maxLength={maxLength} style={[styles.input, multiline && styles.multiline]} />
  </View>
}

export function SectionTabs<T extends string>({ items, selected, onSelect, label, itemCount, titles }: {
  items: readonly T[]
  selected: T
  onSelect: (value: T) => void
  label?: string
  itemCount?: (item: T) => number
  titles?: Partial<Record<T, string>>
}) {
  const keyboard = useTabKeyboard(selected)
  return <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.sections} {...keyboard.group}>
    {items.map(item => {
      const active = item === selected
      const count = itemCount?.(item) ?? 0
      return <Pressable key={item} accessibilityRole="tab" aria-selected={active} {...keyboard.tab(item)}
        accessibilityLabel={count > 0 ? `${item}, ${count} yeni` : item}
        onPress={() => onSelect(item)} style={({ pressed }) => [styles.sectionTab, active && styles.sectionActive, pressed && styles.pressed]}>
        <View style={styles.sectionLabel}>
          <Text style={[styles.sectionText, active && styles.sectionTextActive]}>{titles?.[item] ?? item}</Text>
          {count > 0 && <Text style={styles.sectionCount} aria-hidden>{count > 99 ? '99+' : count}</Text>}
        </View>
      </Pressable>
    })}
  </View>
}

export function Disclosure({ label, icon, children }: {
  label: string
  icon?: ComponentProps<typeof Feather>['name']
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  return <View style={styles.disclosure}>
    <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => setExpanded(!expanded)}
      style={({ pressed }) => [styles.disclosureButton, pressed && styles.pressed]}>
      {icon && <Feather name={icon} size={17} color={color.action} aria-hidden />}
      <Text style={styles.disclosureLabel}>{label}</Text>
      <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={color.action} aria-hidden />
    </Pressable>
    {expanded && <View style={styles.disclosureBody}>{children}</View>}
  </View>
}

const styles = StyleSheet.create({
  disclosure: { borderTopWidth: 1, borderColor: color.line },
  disclosureButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  disclosureLabel: { flex: 1, color: color.action, fontSize: 14, fontWeight: '800', paddingVertical: 5 },
  disclosureBody: { gap: 9, paddingBottom: 7 },
  sections: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderColor: color.line },
  sectionTab: { flexGrow: 1, flexBasis: '24%', minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, paddingVertical: 7, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  sectionActive: { borderBottomColor: color.action },
  sectionLabel: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', flexWrap: 'wrap', columnGap: 3 },
  sectionCount: { color: color.surface, backgroundColor: color.action, borderRadius: 8, paddingHorizontal: 4, fontSize: 10, fontWeight: '800' },
  sectionText: { flexShrink: 1, color: color.muted, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  sectionTextActive: { color: color.ink, fontWeight: '800' },
  small: { color: color.muted, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: color.surface, borderColor: color.line, borderWidth: 1, borderRadius: 13, padding: 15, gap: 8 },
  empty: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 13, flexDirection: 'row', alignItems: 'flex-start', padding: 14, gap: 11 },
  emptyIcon: { backgroundColor: color.tint, borderRadius: 8, width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  emptyCopy: { flex: 1, minWidth: 0, gap: 7 },
  emptyTitle: { color: color.ink, fontFamily: displayFont, fontSize: 24 },
  field: { gap: 4 },
  multiline: { minHeight: 94, textAlignVertical: 'top' },
  input: { borderWidth: 1, borderColor: color.field, borderRadius: 9, padding: 10, color: color.ink, minHeight: 48, fontSize: 16 },
  button: { userSelect: 'none', backgroundColor: color.action, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 9, minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  buttonText: { color: color.surface, fontSize: 13, fontWeight: '700' },
  iconButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  secondary: { backgroundColor: color.tint },
  secondaryText: { color: color.ink },
  pressed: { opacity: 0.82, transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.5 },
})
