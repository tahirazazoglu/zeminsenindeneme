import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { BackHandler, Platform, type Pressable } from 'react-native'

type ProfileExit = { leave: () => void; stay?: () => void }

// Profile and wallet sit over the student pages. Leaving a profile with unsaved edits asks first,
// and Escape (web) or the hardware back button (native) steps out of the overlay one layer at a time.
export function useAccountOverlay() {
  const [profileOpen, setProfileOpen] = useState(false)
  const [walletOpen, setWalletOpen] = useState(false)
  const accountOpen = profileOpen || walletOpen
  const walletBack = useRef<ComponentRef<typeof Pressable>>(null)
  const openWallet = useCallback(() => setWalletOpen(true), [])
  const closeWallet = useCallback(() => setWalletOpen(false), [])
  const profileOrigin = useRef<HTMLElement>(null)
  const profileDirty = useRef(false)
  const [profileExit, setProfileExit] = useState<ProfileExit>()
  const updateProfileDirty = useCallback((dirty: boolean) => { profileDirty.current = dirty }, [])
  const openProfile = useCallback(() => {
    if (Platform.OS === 'web' && document.activeElement instanceof HTMLElement) {
      profileOrigin.current = document.activeElement
    }
    setProfileOpen(true)
  }, [])
  const closeProfile = useCallback(() => {
    profileDirty.current = false
    setProfileOpen(false)
    const origin = profileOrigin.current
    profileOrigin.current = null
    if (origin) requestAnimationFrame(() => { if (origin.getClientRects().length) origin.focus() })
  }, [])
  // Hides the profile without restoring focus or clearing the dirty flag (used when a notification takes over).
  const hideProfile = useCallback(() => setProfileOpen(false), [])
  const guardProfileExit = useCallback((leave: () => void, stay?: () => void) => {
    if (profileDirty.current) setProfileExit({ leave, stay })
    else leave()
  }, [])
  const stayOnProfile = useCallback(() => {
    setProfileExit(undefined)
    profileExit?.stay?.()
  }, [profileExit])
  const leaveProfile = useCallback(() => {
    setProfileExit(undefined)
    profileExit?.leave()
  }, [profileExit])
  const resetAccount = useCallback(() => {
    setProfileOpen(false)
    profileDirty.current = false
    setProfileExit(undefined)
    closeWallet()
  }, [closeWallet])

  useEffect(() => { if (walletOpen) walletBack.current?.focus() }, [walletOpen])

  useEffect(() => {
    if (!accountOpen) return
    const close = profileExit ? stayOnProfile : walletOpen ? closeWallet : () => guardProfileExit(closeProfile)
    if (Platform.OS === 'web') {
      const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
      window.addEventListener('keydown', keydown)
      return () => window.removeEventListener('keydown', keydown)
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true })
    return () => subscription.remove()
  }, [accountOpen, walletOpen, closeProfile, closeWallet, profileExit, stayOnProfile, guardProfileExit])

  return {
    profileOpen, walletOpen, accountOpen, walletBack, profileExit,
    openProfile, closeProfile, hideProfile, openWallet, closeWallet,
    updateProfileDirty, guardProfileExit, stayOnProfile, leaveProfile, resetAccount,
  }
}
