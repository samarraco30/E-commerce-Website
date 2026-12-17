import { useCallback, useEffect, useRef, useState } from 'react'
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
  const shouldBlock = useCallback(({ currentLocation, nextLocation }) => {
    if (
      currentLocation.pathname === nextLocation.pathname
      && currentLocation.search === nextLocation.search
      && currentLocation.hash === nextLocation.hash
    ) return false
    return protectionsRef.current.size > 0
  }, [])
  const blocker = useBlocker(shouldBlock)
  useEffect(() => {
    if (!activeProtection) return undefined

    const handleBeforeUnload = event => {
      if (!protectionsRef.current.size) return
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [activeProtection])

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
