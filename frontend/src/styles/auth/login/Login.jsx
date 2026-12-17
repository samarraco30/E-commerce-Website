
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import api from '../../../services/api'
import {
  clearAuthSession,
  getAuthStorage,
  getAuthToken,
  storeAuthSession
} from '../../../utils/auth'
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  AlertCircle
} from 'lucide-react'
import { useToast } from '../../../context/ToastContext'
import './Login.css'

const REMEMBERED_EMAIL_KEY = 'altf4.auth.remembered-email'
const LOGIN_LOCKOUT_KEY = 'altf4.auth.login-lockout-until'
function getLoginLockoutRemaining() {
  const lockoutUntil = Number(window.sessionStorage.getItem(LOGIN_LOCKOUT_KEY))
  if (!Number.isFinite(lockoutUntil) || lockoutUntil <= Date.now()) {
    window.sessionStorage.removeItem(LOGIN_LOCKOUT_KEY)
    return 0
  }

  return Math.ceil((lockoutUntil - Date.now()) / 1000)
}

function getGoogleCallbackError(hash) {
  const callbackError = new URLSearchParams(hash.slice(1)).get('google_error')

  if (callbackError === 'cancelled') {
    return 'Google sign-in was cancelled. You can try again.'
  }
  if (callbackError === 'not_configured') {
    return 'Google sign-in is not configured. Please use email and password.'
  }
  if (callbackError) {
    return 'Google sign-in could not be completed. Please try again.'
  }

  return ''
}

function getDestination(user, returnTo) {
  const validReturnTo =
    typeof returnTo === 'string' &&
    returnTo.startsWith('/') &&
    !returnTo.startsWith('//')
      ? returnTo
      : null

  if (user.is_admin) {
    return validReturnTo?.startsWith('/admin/')
      ? validReturnTo
      : '/admin'
  }

  return validReturnTo && !validReturnTo.startsWith('/admin/')
    ? validReturnTo
    : '/buyer'
}

function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { success: toastSuccess } = useToast()
  const googleHandoffRef = useRef({ code: null, request: null })
  const verificationStatus = new URLSearchParams(location.search).get('verified')

  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail] = useState(
    () => typeof location.state?.email === 'string' && location.state.email
      ? location.state.email
      : window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || ''
  )
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(
    () => Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY))
  )
  const [error, setError] = useState(() => getGoogleCallbackError(window.location.hash))
  const [fieldErrors, setFieldErrors] = useState({})
  const [needsVerification, setNeedsVerification] = useState(false)
  const [lockoutRemaining, setLockoutRemaining] = useState(getLoginLockoutRemaining)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isRestoringSession, setIsRestoringSession] = useState(
    () => Boolean(getAuthToken())
  )
  const hasActiveLockout = lockoutRemaining > 0

  useEffect(() => {
    if (!hasActiveLockout) return undefined

    const timer = window.setInterval(() => {
      const remaining = getLoginLockoutRemaining()
      setLockoutRemaining(remaining)
      if (remaining === 0) {
        window.clearInterval(timer)
      }
    }, 250)

    return () => window.clearInterval(timer)
  }, [hasActiveLockout])

  useEffect(() => {
    if (!getAuthToken()) return

    let active = true
    api.get('/user')
      .then(({ data }) => {
        if (!active) return
        const storage = getAuthStorage()
        const token = storage?.getItem('altf4.auth.token')
        if (!storage || !token) return
        storeAuthSession(storage, token, data)
        navigate(getDestination(data, location.state?.from), { replace: true })
      })
      .catch(requestError => {
        if (!active) return
        if (requestError.response?.status === 401) {
          clearAuthSession()
        } else if (
          requestError.response?.status === 403 &&
          requestError.response?.data?.message === 'Your email address is not verified.'
        ) {
          clearAuthSession()
          setNeedsVerification(true)
          setError('Please verify your email address before signing in.')
        } else {
          setError('Unable to restore your saved sign-in. Please try again.')
        }
      })
      .finally(() => {
        if (active) setIsRestoringSession(false)
      })

    return () => {
      active = false
    }
  }, [location.state?.from, navigate])

  useEffect(() => {
    const callbackParams = new URLSearchParams(location.hash.slice(1))
    const handoffCode = callbackParams.get('google_code')
    const callbackError = callbackParams.get('google_error')

    if (!handoffCode && !callbackError) return

    window.history.replaceState(
      window.history.state,
      '',
      `${location.pathname}${location.search}`
    )

    if (callbackError) {
      return
    }

    if (googleHandoffRef.current.code !== handoffCode) {
      googleHandoffRef.current = {
        code: handoffCode,
        request: api.post('/auth/google/exchange', { code: handoffCode })
      }
    }

    let active = true
    setIsSubmitting(true)

    googleHandoffRef.current.request
      .then(({ data }) => {
        if (!active) return

        const storage = rememberMe ? window.localStorage : window.sessionStorage
        storeAuthSession(storage, data.token, data.user)
        if (rememberMe) {
          window.localStorage.setItem(REMEMBERED_EMAIL_KEY, data.user.email)
        } else {
          window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
        }

        toastSuccess('Signed in successfully', 'Welcome back.')
        navigate(getDestination(data.user, location.state?.from), { replace: true })
      })
      .catch(() => {
        if (active) {
          setError('Google sign-in expired or failed. Please try again.')
        }
      })
      .finally(() => {
        if (active) setIsSubmitting(false)
      })

    return () => {
      active = false
    }
  }, [location.hash, location.pathname, location.search, location.state?.from, navigate, rememberMe, toastSuccess])

  const handleGoogleSignIn = () => {
    const apiBase = new URL(api.defaults.baseURL || '/api', window.location.origin)
    const basePath = apiBase.pathname.replace(/\/api\/?$/, '').replace(/\/$/, '')
    window.location.assign(`${apiBase.origin}${basePath}/auth/google/redirect`)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setNeedsVerification(false)

    const nextFieldErrors = {}
    const normalizedEmail = email.trim()
    if (!normalizedEmail) {
      nextFieldErrors.email = 'Enter your email address.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextFieldErrors.email = 'Enter a valid email address.'
    }
    if (!password) {
      nextFieldErrors.password = 'Enter your password.'
    }
    setFieldErrors(nextFieldErrors)
    if (Object.keys(nextFieldErrors).length > 0) return

    setIsSubmitting(true)

    try {
      const { data } = await api.post('/auth/login', {
        email: normalizedEmail,
        password
      })

      const storage = rememberMe ? window.localStorage : window.sessionStorage
      storeAuthSession(storage, data.token, data.user)
      window.sessionStorage.removeItem(LOGIN_LOCKOUT_KEY)
      setLockoutRemaining(0)
      if (rememberMe) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim())
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
      }

      navigate(getDestination(data.user, location.state?.from), { replace: true })

    } catch (requestError) {
      const status = requestError.response?.status
      if (status === 429) {
        const retryAfter = Number(
          requestError.response?.data?.retry_after ||
          requestError.response?.headers?.['retry-after']
        )
        if (Number.isFinite(retryAfter) && retryAfter > 0) {
          window.sessionStorage.setItem(
            LOGIN_LOCKOUT_KEY,
            String(Date.now() + retryAfter * 1000)
          )
          setLockoutRemaining(retryAfter)
        }
      }
      if (status === 403) {
        setNeedsVerification(true)
      }
      setError(
        status === 429
          ? ''
          : status === 403
            ? 'Please verify your email address before signing in.'
            : status === 401 || status === 422
              ? 'Invalid login credentials. Please try again.'
              : 'Unable to sign in. Please try again.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="login-page">

      <div className="login-layout">

        {/* LEFT BRANDING PANEL */}
        <section className="login-visual" aria-label="Tuklas Local Marketplace">
          <img
            className="login-illustration"
            src="/images/Tuklas Local Marketplace Illustrated.png"
            alt="Tuklas marketplace featuring local products and crafts"
          />
        </section>

        {/* RIGHT LOGIN PANEL */}
        <section className="login-panel">

          <div className="login-panel-inner">
            {/* LOGIN CONTENT */}
            <div className="login-content">

              <div className="login-heading">
                <h1>Welcome to TUKLAS!</h1>
                <p>Please enter your account details</p>
              </div>

              <form onSubmit={handleSubmit} noValidate>

                {isRestoringSession && (
                  <div className="login-alert" role="status">
                    Restoring your saved sign-in...
                  </div>
                )}

                {location.state?.registered && (
                  <div className="login-alert success" role="status">
                    Your account has been created. Check your email and verify it before signing in.
                  </div>
                )}

                {(verificationStatus === 'verified' || verificationStatus === 'already-verified') && (
                  <div className="login-alert success" role="status">
                    Your email is verified. You can now sign in.
                  </div>
                )}

                {verificationStatus === 'expired' && (
                  <div className="login-alert error" role="alert">
                    This verification link has expired. Request a new one below.
                  </div>
                )}

                {verificationStatus === 'invalid' && (
                  <div className="login-alert error" role="alert">
                    This verification link is invalid. Request a new one below.
                  </div>
                )}

                <div className="login-field">
                  <label htmlFor="login-email">
                    Email address <span aria-hidden="true">*</span>
                  </label>
                  <div className="login-input">
                    <Mail size={17} />

                    <input
                      id="login-email"
                      type="email"
                      placeholder="Email address"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                      value={email}
                      onChange={(e) => {
                        const nextEmail = e.target.value
                        setEmail(nextEmail)
                        setNeedsVerification(false)
                        setError('')
                        setFieldErrors(current => ({
                          ...current,
                          email: current.email
                            ? !nextEmail.trim()
                              ? 'Enter your email address.'
                              : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail.trim())
                                ? ''
                                : 'Enter a valid email address.'
                            : ''
                        }))
                      }}
                      autoComplete="email"
                      required
                    />
                  </div>
                  {fieldErrors.email && (
                    <p className="login-inline-error" id="login-email-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{fieldErrors.email}</span>
                    </p>
                  )}
                </div>

                <div className="login-field">
                  <label htmlFor="login-password">
                    Password <span aria-hidden="true">*</span>
                  </label>
                  <div className="login-input password-input">
                    <Lock size={17} />

                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Password"
                      aria-invalid={Boolean(fieldErrors.password || error)}
                      aria-describedby={
                        fieldErrors.password
                          ? 'login-password-error'
                          : error
                            ? 'login-auth-error'
                            : undefined
                      }
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        setNeedsVerification(false)
                        setError('')
                        setFieldErrors(current => ({
                          ...current,
                          password: e.target.value ? '' : current.password
                        }))
                      }}
                      autoComplete="current-password"
                      required
                    />

                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-pressed={showPassword}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                    >
                      {showPassword
                        ? <Eye size={17} />
                        : <EyeOff size={17} />
                      }
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="login-inline-error" id="login-password-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{fieldErrors.password}</span>
                    </p>
                  )}
                  {error && (
                    <p className="login-inline-error" id="login-auth-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{error}</span>
                    </p>
                  )}
                  {lockoutRemaining > 0 && (
                    <p className="login-inline-error" role="alert" aria-live="polite">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>Too many attempts. Try again in {lockoutRemaining} seconds.</span>
                    </p>
                  )}
                  {needsVerification && (
                    <p className="login-verification-link">
                      <Link to="/verify-email" state={{ email }}>
                        Resend verification email
                      </Link>
                    </p>
                  )}
                </div>

                {/* LOGIN OPTIONS */}
                <div className="login-options">

                  <label className="remember-me">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setRememberMe(checked)
                        if (!checked) {
                          window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
                        }
                      }}
                    />
                    <span>Remember me</span>
                  </label>

                  <Link to="/forgot-password">
                    Forgot password?
                  </Link>

                </div>

                {/* SUBMIT */}
                <button
                  type="submit"
                  className="login-submit"
                  disabled={isSubmitting || isRestoringSession || lockoutRemaining > 0}
                >
                  {isSubmitting ? 'Logging in...' : 'Log In'}
                </button>

              </form>

              {/* SOCIAL LOGIN */}
              <div className="social-section">

                <div className="social-divider">
                  <span>or</span>
                </div>

                <div className="social-buttons">

                  <button
                    type="button"
                    className="social-button google"
                    onClick={handleGoogleSignIn}
                    disabled={isSubmitting || isRestoringSession}
                  >
                    <svg viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.61l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.72 5.99c4.5-4.17 7.08-10.32 7.08-17.64Z"/>
                      <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19Z"/>
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.81l-7.72-5.99c-2.14 1.45-4.89 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                </div>

              </div>

            </div>

            {/* BOTTOM REGISTER */}
            <div className="login-bottom">
              <span>Don't have an account?</span>

              <Link to="/register" state={location.state}>
                Register Now
              </Link>
              <Link className="login-guest" to="/">
                Continue as Guest
              </Link>
            </div>

          </div>

        </section>

      </div>

    </main>
  )
}

export default Login
