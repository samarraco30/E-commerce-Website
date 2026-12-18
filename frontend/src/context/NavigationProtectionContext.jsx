import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import Modal from '../components/common/Modal'
import { NavigationProtectionContext } from './NavigationProtectionStore'

const defaultProtection = {
  title: 'Unsaved Changes Detected',
  message: 'Are you sure you want to leave this page? Your current information and progress have not been saved. Leaving now may cause you to lose your changes.',
  stayLabel: 'Stay on Page',
  leaveLabel: 'Leave Page',
  leaveDisabled: false
}

export function NavigationProtectionProvider({ children }) {
  const protectionsRef = useRef(new Map())
  const [activeProtection, setActiveProtection] = useState(null)
  const registerProtection = useCallback((id, protection) => {
    const previous = protectionsRef.current.get(id)
    if (protection) {
      if (previous && Object.keys(protection).every(key => previous[key] === protection[key])) return
      protectionsRef.current.set(id, protection)
    } else {
      if (!protectionsRef.current.delete(id)) return
    }
    setActiveProtection([...protectionsRef.current.values()].at(-1) || null)
  }, [])
  const shouldBlock = useCallback(({ currentLocation, nextLocation, historyAction }) => {
    if (
      currentLocation.pathname === nextLocation.pathname
      && currentLocation.search === nextLocation.search
      && currentLocation.hash === nextLocation.hash
    ) return false
    const protections = [...protectionsRef.current.values()]
    return protections.some(protection => (
      !protection.historyOnly || historyAction === 'POP'
    ))
  }, [])
  const blocker = useBlocker(shouldBlock)
  const blockerRef = useRef(blocker)
  useLayoutEffect(() => {
    blockerRef.current = blocker
  }, [blocker])
  useLayoutEffect(() => {
    const handleBeforeUnload = event => {
      const shouldProtect = [...protectionsRef.current.values()].some(
        protection => protection.protectBeforeUnload !== false
      )
      if (!shouldProtect) return
      event.preventDefault()
      event.returnValue = 'You have unsaved changes.'
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  useEffect(() => {
    const clearProtections = () => {
      protectionsRef.current.clear()
      setActiveProtection(null)
      blockerRef.current.reset?.()
    }

    window.addEventListener('altf4:auth-session-ended', clearProtections)
    return () => window.removeEventListener('altf4:auth-session-ended', clearProtections)
  }, [])

  const displayedProtection = activeProtection || defaultProtection

  return (
    <NavigationProtectionContext.Provider value={registerProtection}>
      {children}
      <Modal
        isOpen={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
        title={displayedProtection.title}
        confirmLabel={displayedProtection.leaveLabel}
        cancelLabel={displayedProtection.stayLabel}
        confirmVariant={displayedProtection.confirmVariant || 'danger'}
        confirmDisabled={displayedProtection.leaveDisabled}
        className="navigation-protection-modal"
        aria-describedby="navigation-protection-message"
      >
        <p id="navigation-protection-message" className="confirmation-description">
          {displayedProtection.message}
        </p>
      </Modal>
    </NavigationProtectionContext.Provider>
  )
}
