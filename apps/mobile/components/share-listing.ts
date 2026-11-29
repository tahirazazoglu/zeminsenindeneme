import { createURL } from 'expo-linking'
import { Platform, Share } from 'react-native'

export function listingUrl(id: string) {
  const base = process.env.EXPO_PUBLIC_WEB_URL?.trim()
  if (base) {
    try {
      const url = new URL(base)
      if (url.protocol === 'https:') {
        url.search = ''
        url.hash = ''
        url.searchParams.set('ilan', id)
        return url.toString()
      }
    } catch {
      // An invalid web address falls back to the app's configured scheme.
    }
  }
  return createURL('/', { queryParams: { ilan: id } })
}

export async function shareListing(url: string): Promise<'shared' | 'copied' | 'manual' | 'cancelled'> {
  const title = 'Zemin Senin · Kampüs Ağı'
  const result = await Share.share(Platform.OS === 'ios' ? { message: title, url } : { title, message: url })
  return result.action === Share.dismissedAction ? 'cancelled' : 'shared'
}
