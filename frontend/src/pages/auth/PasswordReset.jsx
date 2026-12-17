import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck
} from 'lucide-react'
import api from '../../services/api'
import { getPasswordRequirements } from '../../utils/authValidation'
import { useToast } from '../../context/ToastContext'
import Alert from '../../components/common/Alert'
import './PasswordReset.css'

export default function PasswordReset() {
  const { success: toastSuccess } = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const resetMode = location.pathname === '/reset-password'
  const query = new URLSearchParams(location.search)
  const token = query.get('token') || ''
  const [email, setEmail] = useState(query.get('email') || '')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showPasswordConfirmation, setShowPasswordConfirmation] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async event => {
    event.preventDefault()
    setError('')
    setMessage('')

    const nextFieldErrors = {}
    if (!email.trim()) {
      nextFieldErrors.email = 'Enter your email address.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextFieldErrors.email = 'Enter a valid email address.'
    }

    if (resetMode) {
      const passwordRequirements = getPasswordRequirements(password)
      if (passwordRequirements.length > 0) {
        nextFieldErrors.password = passwordRequirements.join(' ')
      }

      if (!passwordRequirements.length && password !== passwordConfirmation) {
        nextFieldErrors.passwordConfirmation = 'Passwords do not match.'
      }
    }

    setFieldErrors(nextFieldErrors)
    if (Object.keys(nextFieldErrors).length > 0) {
      return
    }

    setIsSubmitting(true)

    try {
      if (resetMode) {
        await api.post('/auth/reset-password', {
          token,
          email: email.trim(),
          password,
          password_confirmation: passwordConfirmation
        })
        toastSuccess('Password Reset Successful', 'Log in with your new password.')
        navigate('/login', {
          replace: true,
          state: { email: email.trim() }
        })
      } else {
        const { data } = await api.post('/auth/forgot-password', {
          email: email.trim()
        })
        setMessage(data.message)
        toastSuccess('Reset link requested', data.message)
      }
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      setError(
        validationErrors
          ? Object.values(validationErrors).flat().join(' ')
          : requestError.response?.data?.message || 'Something went wrong. Please try again.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="password-reset-page">
      <section
        className={`password-reset-card${!resetMode && message ? ' password-reset-card--sent' : ''}`}
      >
        <Link to="/" className="password-reset-brand">
          <img className="password-reset-logo" src="/images/tuklas_navy.png" alt="Tuklas" />
        </Link>

        <div className="password-reset-icon">
          {resetMode ? <ShieldCheck size={22} /> : <Lock size={22} />}
        </div>
        <h1>{resetMode ? 'Reset Password?' : 'Forgot your password?'}</h1>
        <p>
          {resetMode
            ? "Create a new password for your account. Use one you haven't used before."
            : 'Enter the email address linked to your account and we will send you a reset link.'}
        </p>

        {!resetMode && message && (
          <div
            className="password-reset-mobile-confirmation"
            role="status"
            aria-live="polite"
          >
            <div className="password-reset-confirmation-icon">
              <Mail size={20} aria-hidden="true" />
            </div>
            <h2>Check your email</h2>
            <p>
              If an account exists for <strong>{email}</strong>, a password reset link
              will be sent. Check your inbox and spam folder.
            </p>
            <a
              className="password-reset-open-email"
              href={`mailto:${encodeURIComponent(email.trim())}`}
            >
              Open email app
            </a>
            <button
              className="password-reset-different-email"
              type="button"
              onClick={() => setMessage('')}
            >
              Use a different email
            </button>
            <Link to="/login" className="password-reset-confirmation-back">
              <ArrowLeft size={13} aria-hidden="true" /> Go back to login
            </Link>
          </div>
        )}

        {error && <Alert type="error" className="password-reset-alert">{error}</Alert>}
        {message && (
          <Alert type="success" className="password-reset-alert">{message}</Alert>
        )}

        {!(resetMode && !token) && (
          <form onSubmit={handleSubmit} noValidate>
            <label
              className={
                resetMode && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
                  ? 'password-reset-email-field'
                  : ''
              }
            >
              Email address
              <div className="password-reset-input">
                <Mail size={15} aria-hidden="true" />
                <input
                  id="reset-email"
                  type="email"
                  placeholder="Enter your email address"
                  value={email}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'reset-email-error' : undefined}
                  onChange={event => {
                    setEmail(event.target.value)
                    setError('')
                    setFieldErrors(current => ({ ...current, email: '' }))
                  }}
                  autoComplete="email"
                  required
                />
              </div>
              {fieldErrors.email && (
                <small className="password-reset-field-error" id="reset-email-error" role="alert">
                  <AlertCircle size={14} aria-hidden="true" />{fieldErrors.email}
                </small>
              )}
            </label>

            {resetMode && (
              <>
                <label>
                  New password
                  <div className="password-reset-input">
                    <Lock size={15} aria-hidden="true" />
                    <input
                      id="reset-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter new password"
                      value={password}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={fieldErrors.password ? 'reset-password-error' : undefined}
                      onChange={event => {
                        setPassword(event.target.value)
                        setError('')
                        setFieldErrors(current => ({ ...current, password: '' }))
                      }}
                      autoComplete="new-password"
                      required
                    />
                    <button
                      className="password-reset-visibility"
                      type="button"
                      onClick={() => setShowPassword(current => !current)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <small className="password-reset-field-error" id="reset-password-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />{fieldErrors.password}
                    </small>
                  )}
                  {password && (
                    <span className="password-reset-requirements">
                      {getPasswordRequirements(password).length
                        ? getPasswordRequirements(password).join(' ')
                        : 'Your password meets all requirements.'}
                    </span>
                  )}
                </label>
                <label>
                  Confirm new password
                  <div className="password-reset-input">
                    <Lock size={15} aria-hidden="true" />
                    <input
                      id="reset-password-confirmation"
                      type={showPasswordConfirmation ? 'text' : 'password'}
                      placeholder="Confirm new password"
                      value={passwordConfirmation}
                      aria-invalid={Boolean(fieldErrors.passwordConfirmation)}
                      aria-describedby={fieldErrors.passwordConfirmation ? 'reset-confirmation-error' : undefined}
                      onChange={event => {
                        setPasswordConfirmation(event.target.value)
                        setError('')
                        setFieldErrors(current => ({ ...current, passwordConfirmation: '' }))
                      }}
                      autoComplete="new-password"
                      required
                    />
                    <button
                      className="password-reset-visibility"
                      type="button"
                      onClick={() => setShowPasswordConfirmation(current => !current)}
                      aria-label={showPasswordConfirmation ? 'Hide password' : 'Show password'}
                    >
                      {showPasswordConfirmation ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                  </div>
                  {fieldErrors.passwordConfirmation && (
                    <small className="password-reset-field-error" id="reset-confirmation-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />{fieldErrors.passwordConfirmation}
                    </small>
                  )}
                </label>
              </>
            )}

            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                'Please wait...'
              ) : (
                <>
                  <span className="password-reset-submit-desktop">
                    {resetMode ? 'Reset password' : 'Send reset link'}
                  </span>
                  <span className="password-reset-submit-mobile">Reset password</span>
                </>
              )}
            </button>
          </form>
        )}

        {resetMode && !token && (
          <div className="password-reset-alert error" role="alert">
            This reset link is missing its token. Request a new link to continue.
          </div>
        )}

        <Link to="/login" className="password-reset-back">
          <ArrowLeft size={16} /> Back to sign in
        </Link>
      </section>
    </main>
  )
}
