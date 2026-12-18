import { useCallback, useContext, useId, useLayoutEffect, useMemo } from 'react'
import { NavigationProtectionContext } from './NavigationProtectionStore'

const defaultProtection = {
  title: 'Unsaved Changes Detected',
  message: 'Are you sure you want to leave this page? Your current information and progress have not been saved. Leaving now may cause you to lose your changes.',
  stayLabel: 'Stay on Page',
  leaveLabel: 'Leave Page',
  leaveDisabled: false,
  historyOnly: false,
  protectBeforeUnload: true
}

export function useNavigationProtection(enabled, protection = defaultProtection) {
  const registerProtection = useContext(NavigationProtectionContext)
  const id = useId()
  const title = protection.title || defaultProtection.title
  const message = protection.message || defaultProtection.message
  const stayLabel = protection.stayLabel || defaultProtection.stayLabel
  const leaveLabel = protection.leaveLabel || defaultProtection.leaveLabel
  const leaveDisabled = Boolean(protection.leaveDisabled)
  const confirmVariant = protection.confirmVariant || 'danger'
  const historyOnly = Boolean(protection.historyOnly)
  const protectBeforeUnload = protection.protectBeforeUnload !== false
  const normalizedProtection = useMemo(() => ({
    title,
    message,
    stayLabel,
    leaveLabel,
    leaveDisabled,
    confirmVariant,
    historyOnly,
    protectBeforeUnload
  }), [confirmVariant, historyOnly, leaveDisabled, leaveLabel, message, protectBeforeUnload, stayLabel, title])
  const clearProtection = useCallback(() => registerProtection(id, null), [id, registerProtection])

  if (!registerProtection) {
    throw new Error('useNavigationProtection must be used within NavigationProtectionProvider.')
  }

  useLayoutEffect(() => {
    registerProtection(id, enabled ? normalizedProtection : null)
    return () => registerProtection(id, null)
  }, [enabled, id, normalizedProtection, registerProtection])

  return clearProtection
}
