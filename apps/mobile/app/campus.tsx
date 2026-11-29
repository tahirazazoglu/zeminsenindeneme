import { useLocalSearchParams } from 'expo-router'
import { lazy, Suspense } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { client } from '../components/mobile-supabase'
import { useCampusBookingLinks } from '../campus/campus-links'
import { color } from '../components/theme'

const CampusExplorer = lazy(() => import('../campus/campus-explorer'))

export default function CampusPage() {
  const { tesis } = useLocalSearchParams<{ tesis?: string }>()
  const { links: bookingLinks } = useCampusBookingLinks(client)
  return <SafeAreaView role="main" style={styles.screen}>
    <Suspense fallback={<View style={styles.loading}>
      <ActivityIndicator accessibilityLabel="Kampüs Ağı yükleniyor" color={color.action} />
    </View>}>
      <CampusExplorer key={tesis} facilityId={tesis} bookingLinks={bookingLinks} />
    </Suspense>
  </SafeAreaView>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
