import 'react-native-url-polyfill/auto'
import { createClient } from '@zemin/pilot'
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { createDemoClient } from './demo-client'

const url = process.env.EXPO_PUBLIC_SUPABASE_URL
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY

export const demoMode = Platform.OS === 'web' && process.env.EXPO_PUBLIC_DEMO_MODE === '1'
let demoRequest = 0
export const createStudentRequestId = demoMode ? () => `demo-${++demoRequest}` : randomUUID
export const client = demoMode ? createDemoClient() : url && key ? createClient(url, key, {
  auth: {
    ...(Platform.OS === 'web' ? {} : {
      storage: { getItem: SecureStore.getItemAsync, setItem: SecureStore.setItemAsync, removeItem: SecureStore.deleteItemAsync },
    }),
    detectSessionInUrl: false,
    autoRefreshToken: true,
    persistSession: true,
  },
}) : null
