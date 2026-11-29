export function listingUrl(id: string) {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set('ilan', id)
  return url.toString()
}

export async function shareListing(url: string): Promise<'shared' | 'copied' | 'manual' | 'cancelled'> {
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Zemin Senin · Kampüs Ağı', url })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'manual'
  }
}
