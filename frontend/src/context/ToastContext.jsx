import { createContext, useContext, useCallback, useEffect, useState, useRef } from 'react'

const DEFAULT_DURATION = 4000

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(1)
  const timers = useRef(new Map())

  useEffect(() => () => {
    timers.current.forEach(timer => window.clearTimeout(timer))
    timers.current.clear()
  }, [])

  const add = useCallback(
    ({ type = 'info', title, message, duration = DEFAULT_DURATION, action }) => {
      const id = nextId.current++
      const toast = { id, type, title, message, action }

      setToasts(current => [...current, toast])

      if (duration > 0) {
        const timer = window.setTimeout(() => {
          timers.current.delete(id)
          setToasts(current => current.filter(item => item.id !== id))
        }, duration)
        timers.current.set(id, timer)
      }

      return id
    },
    []
  )

  const remove = useCallback(id => {
    const timer = timers.current.get(id)
    if (timer) {
      window.clearTimeout(timer)
      timers.current.delete(id)
    }
    setToasts(current => current.filter(item => item.id !== id))
  }, [])

  const success = useCallback((title, message, duration, action) =>
    add({ type: 'success', title, message, duration, action }), [add])

  const error = useCallback((title, message, duration, action) =>
    add({ type: 'error', title, message, duration, action }), [add])

  const warning = useCallback((title, message, duration, action) =>
    add({ type: 'warning', title, message, duration, action }), [add])

  const info = useCallback((title, message, duration, action) =>
    add({ type: 'info', title, message, duration, action }), [add])

  const value = {
    toasts,
    add,
    remove,
    success,
    error,
    warning,
    info,
  }

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastList toasts={toasts} onRemove={remove} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider')
  }
  return context
}

function ToastList({ toasts, onRemove }) {
  return (
    <div className="toast-container" aria-live="off">
      {toasts.map(toast => (
        <div
          key={toast.id}
          className="toast"
          data-type={toast.type}
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {toast.type === 'success' && (
              <>
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </>
            )}
            {toast.type === 'error' && (
              <>
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </>
            )}
            {toast.type === 'warning' && (
              <>
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h13.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </>
            )}
            {toast.type === 'info' && (
              <>
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="8" />
                <line x1="12" y1="3" x2="12.01" y2="3" />
              </>
            )}
          </svg>
          <div className="toast-body">
            {toast.title && <span className="toast-title">{toast.title}</span>}
            {toast.message && <span className="toast-message">{toast.message}</span>}
          </div>
          {toast.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toast.action.onClick()
                onRemove(toast.id)
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            className="toast-dismiss"
            onClick={() => onRemove(toast.id)}
            aria-label="Dismiss notification"
          >
            <span aria-hidden="true">&times;</span>
          </button>
        </div>
      ))}
    </div>
  )
}