import Feather from '@expo/vector-icons/Feather'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { useEffect } from 'react'
import { View } from 'react-native'
import { WebShell } from '../components/web-shell'
import { color, displayFont } from '../components/theme'

export default function Layout() {
  const [loaded, error] = useFonts({
    [displayFont]: require('../assets/BarlowCondensed-Bold.ttf'),
    ...Feather.font,
  })
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = 'tr'
  }, [])

  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: color.paper }} />

  return <>
    <WebShell />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper } }} />
  </>
}
