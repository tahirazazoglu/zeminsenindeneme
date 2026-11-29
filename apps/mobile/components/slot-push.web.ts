import type { SupabaseClient } from '@zemin/pilot'

export const slotPushAvailable = false
export const hasSlotPush = async (_member: string) => false
export const changeSlotPush = async (_client: SupabaseClient, _member: string, _enabled: boolean) => {}
export const listenForSlotAlert = (_open: (slotId: string) => void) => () => {}
