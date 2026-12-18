import { useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import api from '../../services/api'
import PageLoader from '../common/PageLoader'
import {
  clearAuthSession,
  getAuthSessionChangedEventName,
  getAuthUser,
  hasAuthToken,
  storeAuthSession
} from '../../utils/auth'

export default function RequireAuth({ children, adminOnly = false, sellerOnly = false }) {
  const location = useLocation()
  const [user, setUser] = useState(getAuthUser)
  const [checkingUser, setCheckingUser] = useState(hasAuthToken)
  const [sellerApproved, setSellerApproved] = useState(!sellerOnly)
  const [verificationError, setVerificationError] = useState('')
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    let requestId = 0

    const verifySession = () => {
      const currentRequestId = ++requestId
      if (!hasAuthToken()) return

      api.get('/user')
        .then(async ({ data }) => {
          let isApprovedSeller = true
          if (sellerOnly) {
            const { data: applicationResponse } = await api.get('/seller/application')
            isApprovedSeller = applicationResponse.data?.status === 'approved'
          }
          return { user: data, isApprovedSeller }
        })
        .then(result => {
          if (!active || currentRequestId !== requestId || !result) return
          setVerificationError('')
          setUser(result.user)
          setSellerApproved(result.isApprovedSeller)
          if (JSON.stringify(getAuthUser()) !== JSON.stringify(result.user)) {
            const storage = window.localStorage.getItem('altf4.auth.token')
              ? window.localStorage
              : window.sessionStorage
            storeAuthSession(storage, storage.getItem('altf4.auth.token'), result.user)
          }
        })
        .catch(requestError => {
          if (!active || currentRequestId !== requestId) return
          if (requestError.response?.status === 401) {
            clearAuthSession()
            return
          }
          setVerificationError(
            requestError.response?.data?.message ||
              'Unable to verify your account. Please try again.'
          )
        })
        .finally(() => {
          if (active && currentRequestId === requestId) setCheckingUser(false)
        })
    }

    if (hasAuthToken()) verifySession()

    const syncSession = event => {
      if (
        event?.type === 'storage' &&
        event.key &&
        event.key !== 'altf4.auth.token' &&
        event.key !== 'altf4.auth.user'
      ) return
      if (!hasAuthToken()) {
        requestId += 1
        setUser(null)
        setSellerApproved(false)
        setCheckingUser(false)
      } else if (event?.type === getAuthSessionChangedEventName()) {
        setUser(getAuthUser())
      } else {
        setCheckingUser(true)
        verifySession()
      }
    }

    const authEvent = getAuthSessionChangedEventName()
    window.addEventListener('focus', verifySession)
    window.addEventListener(authEvent, syncSession)
    window.addEventListener('storage', syncSession)
    return () => {
      active = false
      requestId += 1
      window.removeEventListener('focus', verifySession)
      window.removeEventListener(authEvent, syncSession)
      window.removeEventListener('storage', syncSession)
    }
  }, [retryCount, sellerOnly])

  if (!hasAuthToken()) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  if (checkingUser) {
    return <PageLoader label="Verifying your session" />
  }

  if (verificationError) {
    return (
      <div role="alert">
        <p>{verificationError}</p>
        <button
          type="button"
          onClick={() => {
            setCheckingUser(true)
            setVerificationError('')
            setRetryCount(count => count + 1)
          }}
        >
          Try again
        </button>
      </div>
    )
  }

  if (adminOnly && !user?.is_admin) {
    return <Navigate to="/buyer" replace />
  }

  if (sellerOnly && !sellerApproved) {
    return <Navigate to="/buyer" replace />
  }

  return children
}
