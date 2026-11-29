import Feather from '@expo/vector-icons/Feather'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { studentSports, type StudentDetails, type StudentYear, type SupabaseClient } from '@zemin/pilot'
import { Button, Disclosure } from './student-controls'
import { color, displayFont } from './theme'

function Avatar({ name }: { name?: string }) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase('tr-TR')
  return <View aria-hidden style={styles.avatar}>
    {initials ? <Text style={styles.initials}>{initials}</Text> : <Feather name="user" size={18} color={color.accent} />}
  </View>
}

export function ProfileEntry({ name, onPress }: { name?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={name ? `${name}, kişisel bilgiler ve ayarlar` : 'Hesap ve ayarlar'}
    onPress={onPress} style={({ pressed }) => [styles.profileEntry, pressed && styles.pressed]}>
    <Avatar name={name} />
  </Pressable>
}

const years: [StudentYear, string][] = [
  ['prep', 'Hazırlık'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['graduate', 'Lisansüstü'],
]
const emptyDetails: StudentDetails = { faculty: null, department: null, study_year: null, sports: [] }
const cleanField = (value: string | null) => value?.trim().replace(/\s+/g, ' ') || null

type Props = {
  client: SupabaseClient | null
  name?: string
  email?: string
  role?: 'student' | 'staff'
  close: () => void
  onDirtyChange: (dirty: boolean) => void
  openWallet?: () => void
  save: (name: string, details?: StudentDetails) => Promise<{ name: string; details?: StudentDetails }>
  signOut: () => Promise<boolean>
}

export function StudentProfile({ client, name, email, role, close, openWallet, save, signOut, onDirtyChange }: Props) {
  const [draft, setDraft] = useState<string>()
  const [details, setDetails] = useState<StudentDetails>()
  const [savedDetails, setSavedDetails] = useState<StudentDetails>()
  const [busy, setBusy] = useState<'save' | 'signout'>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [signOutError, setSignOutError] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const back = useRef<ComponentRef<typeof Pressable>>(null)
  const cleanName = cleanField(draft ?? name ?? '') ?? ''
  const cleanedDetails = details && { ...details, faculty: cleanField(details.faculty), department: cleanField(details.department) }
  const dirty = (!!name && cleanName !== name) || JSON.stringify(cleanedDetails) !== JSON.stringify(savedDetails)

  useEffect(() => { back.current?.focus() }, [])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!client || role !== 'student') return
    const abort = new AbortController()
    void client.rpc('pilot_student_details').abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted) return
      if (error || !data) {
        setLoadFailed(true)
        return
      }
      setDetails(data as StudentDetails)
      setSavedDetails(data as StudentDetails)
    })
    return () => abort.abort()
  }, [client, role, loadAttempt])

  function updateDetails(part: Partial<StudentDetails>) {
    setDetails(previous => ({ ...(previous ?? emptyDetails), ...part }))
    setStatus('')
    setError('')
  }

  async function saveDetails() {
    if (busy) return
    setStatus('')
    setError('')
    if (Array.from(cleanName).length < 2) {
      setError('Görünen ad en az iki karakter olmalı.')
      return
    }
    setBusy('save')
    try {
      const updated = await save(cleanName, cleanedDetails)
      setDraft(undefined)
      if (updated.details) {
        setDetails(updated.details)
        setSavedDetails(updated.details)
      }
      setStatus('Profil bilgileri güncellendi.')
    } catch {
      setError('Profil bilgileri kaydedilemedi. Tekrar dene.')
    } finally {
      setBusy(undefined)
    }
  }

  async function endSession() {
    if (busy) return
    setBusy('signout')
    setSignOutError(false)
    try {
      if (!await signOut()) setSignOutError(true)
    } catch {
      setSignOutError(true)
    } finally {
      setBusy(undefined)
    }
  }

  return <ScrollView role="main" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.header}>
      <Pressable ref={back} accessibilityRole="button" accessibilityLabel="Önceki ekrana dön" onPress={close} style={styles.back}>
        <Feather name="arrow-left" size={20} color={color.action} aria-hidden />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>Profil ve ayarlar</Text>
    </View>
    <View style={styles.identity}>
      <Avatar name={name} />
      <View style={styles.identityCopy}>
        <Text style={styles.identityName}>{name || 'Hesabım'}</Text>
        {!!role && <Text style={styles.identityRole}>{role === 'staff' ? 'Görevli hesabı' : 'Öğrenci hesabı'}</Text>}
        {!!email && <Text selectable accessibilityLabel={'Giriş e-postası ' + email} style={styles.email}>{email}</Text>}
      </View>
    </View>
    {openWallet && <Pressable accessibilityRole="button" onPress={openWallet}
      style={({ pressed }) => [styles.walletEntry, pressed && styles.pressed]}>
      <Feather name="credit-card" size={20} color={color.action} aria-hidden />
      <Text style={[styles.entryName, styles.walletLabel]}>Cüzdan</Text>
      <Feather name="chevron-right" size={18} color={color.action} aria-hidden />
    </Pressable>}
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Kişisel bilgiler</Text>
      <View style={styles.field}>
        <Text style={styles.label}>Görünen ad</Text>
        <TextInput value={draft ?? name ?? ''} accessibilityLabel="Görünen ad" editable={!busy && !!name}
          onChangeText={value => { setDraft(value); setStatus(''); setError('') }} maxLength={60}
          autoComplete="name" autoCapitalize="words" style={styles.input} />
      </View>
    </View>
    {role === 'student' && <Disclosure label="Akademik bilgiler" icon="book-open">
      <Text style={styles.note}>İsteğe bağlı · Yalnızca sen görürsün</Text>
      {!details && (loadFailed ? <>
        <Text accessibilityRole="alert" style={styles.error}>Akademik bilgiler yüklenemedi.</Text>
        <View style={styles.action}><Button secondary label="Yeniden yükle" onPress={() => {
          setLoadFailed(false)
          setLoadAttempt(previous => previous + 1)
        }} /></View>
      </> : <Text accessibilityRole="status" style={styles.note}>Profil ayrıntıları yükleniyor…</Text>)}
      {details && <>
        <View style={styles.fields}>
          <View style={[styles.field, styles.studyField]}>
            <Text style={styles.label}>Fakülte</Text>
            <TextInput accessibilityLabel="Fakülte" value={details.faculty ?? ''} onChangeText={faculty => updateDetails({ faculty })}
              autoCapitalize="words" maxLength={80} editable={!busy} style={styles.input} />
          </View>
          <View style={[styles.field, styles.studyField]}>
            <Text style={styles.label}>Bölüm</Text>
            <TextInput accessibilityLabel="Bölüm" value={details.department ?? ''} onChangeText={department => updateDetails({ department })}
              autoCapitalize="words" maxLength={80} editable={!busy} style={styles.input} />
          </View>
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Sınıf</Text>
          <View accessibilityRole="group" accessibilityLabel="Sınıf" style={styles.choices}>
            {years.map(([id, label]) => <Choice key={id} label={label} accessibilityLabel={id.length === 1 ? label + '. sınıf' : label}
              active={details.study_year === id} disabled={!!busy} onPress={() => updateDetails({ study_year: details.study_year === id ? null : id })} />)}
          </View>
        </View>
      </>}
    </Disclosure>}
    {details && <Disclosure label="Spor tercihleri" icon="activity">
      <View accessibilityRole="group" accessibilityLabel="Spor tercihleri" style={styles.choices}>
        {(Object.keys(studentSports) as (keyof typeof studentSports)[]).map(id => {
          const active = details.sports.includes(id)
          return <Choice key={id} label={studentSports[id]} active={active} disabled={!!busy} onPress={() =>
            updateDetails({ sports: active ? details.sports.filter(item => item !== id) : [...details.sports, id].sort() })} />
        })}
      </View>
    </Disclosure>}
    {(dirty || status || error || busy === 'save') ? <View style={styles.action}>
      {dirty && <Button label={busy === 'save' ? 'Kaydediliyor…' : 'Kaydet'}
        disabled={!!busy || !name || (role === 'student' && !details)} onPress={() => void saveDetails()} />}
      {status !== '' && <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={styles.note}>{status}</Text>}
      {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View> : null}
    <View style={styles.section}>
      <View style={styles.action}>
        <Button label={busy === 'signout' ? 'Çıkış yapılıyor…' : 'Çıkış yap'} onPress={() => void endSession()} disabled={!!busy} secondary />
      </View>
      {signOutError && <Text accessibilityRole="alert" style={styles.error}>Oturum kapatılamadı. Tekrar dene.</Text>}
    </View>
  </ScrollView>
}

function Choice({ label, accessibilityLabel, active, disabled, onPress }: {
  label: string; accessibilityLabel?: string; active: boolean; disabled: boolean; onPress: () => void
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} aria-pressed={active} disabled={disabled}
    onPress={onPress} style={[styles.choice, active && styles.choiceActive]}>
    {active && <Feather name="check" size={14} color={color.forest} aria-hidden />}
    <Text style={styles.choiceText}>{label}</Text>
  </Pressable>
}

const styles = StyleSheet.create({
  profileEntry: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  walletEntry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 9 },
  entryName: { flexShrink: 1, color: color.ink, fontSize: 15, fontWeight: '800' },
  walletLabel: { flex: 1 },
  avatar: { width: 38, height: 38, borderRadius: 10, backgroundColor: color.forest, alignItems: 'center', justifyContent: 'center' },
  initials: { color: color.accent, fontSize: 14, fontWeight: '800' },
  pressed: { opacity: .7 },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  back: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flexShrink: 1, color: color.ink, fontFamily: displayFont, fontSize: 34 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, backgroundColor: color.tint },
  identityCopy: { flex: 1, gap: 3 },
  identityName: { color: color.ink, fontWeight: '800', fontSize: 20 },
  identityRole: { color: color.muted, fontSize: 14 },
  section: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: 14, gap: 12 },
  sectionTitle: { color: color.ink, fontFamily: displayFont, fontSize: 25 },
  field: { gap: 4 },
  label: { color: color.ink, fontWeight: '700', fontSize: 14 },
  input: { minHeight: 46, borderWidth: 1, borderColor: color.muted, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 8, color: color.ink, backgroundColor: color.surface, fontSize: 16 },
  note: { color: color.muted, fontSize: 14, lineHeight: 20 },
  email: { color: color.body, fontSize: 14, lineHeight: 20 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  studyField: { flexGrow: 1, flexBasis: 180 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minWidth: 44, minHeight: 44, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1,
    borderColor: color.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  choiceActive: { borderColor: color.action, backgroundColor: color.tint },
  choiceText: { color: color.ink, fontSize: 14, fontWeight: '700' },
  action: { alignItems: 'flex-start', gap: 5 },
  error: { color: color.danger, backgroundColor: color.dangerTint, borderRadius: 8, padding: 10 },
})
