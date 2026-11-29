import { useEffect, useState } from 'react'
import { Platform, type ViewProps } from 'react-native'

export function useTabKeyboard<T extends string>(selected: T) {
  const [focusTab, setFocusTab] = useState(selected)

  useEffect(() => { setFocusTab(selected) }, [selected])

  const group: Pick<ViewProps, 'onKeyDown' | 'onBlur'> = Platform.OS === 'web' ? {
    onKeyDown: nativeEvent => {
      const event = nativeEvent as unknown as KeyboardEvent
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      const target = event.target as HTMLElement
      const parent = event.currentTarget as HTMLElement
      if (target.closest('[role="tablist"]') !== parent || target.getAttribute('role') !== 'tab') return
      const tabs = Array.from(parent.querySelectorAll<HTMLElement>('[role="tab"]:not([aria-disabled="true"])'))
      const current = tabs.indexOf(target)
      if (current < 0 || tabs.length < 2) return
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
      tabs[next]?.focus()
    },
    onBlur: nativeEvent => {
      const event = nativeEvent as unknown as FocusEvent
      const parent = event.currentTarget as HTMLElement
      if (!parent.contains(event.relatedTarget as Node | null)) setFocusTab(selected)
    },
  } : {}

  function tab(value: T) {
    return Platform.OS === 'web' ? {
      tabIndex: (value === focusTab ? 0 : -1) as 0 | -1,
      onFocus: () => setFocusTab(value),
    } : {}
  }

  return { group, tab }
}
