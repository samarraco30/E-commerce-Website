import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, KeyRound, Mail } from 'lucide-react'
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
        const { data } = await api.post('/auth/reset-password', {
          token,
          email: email.trim(),
          password,
          password_confirmation: passwordConfirmation
        })
        setMessage(data.message)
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
      <section className="password-reset-card">
        <Link to="/" className="password-reset-brand">
          <img className="password-reset-logo" src="/images/tuklas_navy.png" alt="Tuklas" />
        </Link>

        <div className="password-reset-icon">
          {resetMode ? <KeyRound size={25} /> : <Mail size={25} />}
        </div>
        <h1>{resetMode ? 'Choose a new password' : 'Forgot your password?'}</h1>
        <p>
          {resetMode
            ? 'Enter a new password for your account.'
            : 'Enter the email address linked to your account and we will send you a reset link.'}
        </p>

        {error && <Alert type="error" className="password-reset-alert">{error}</Alert>}
        {message && (
          <Alert type="success" className="password-reset-alert">{message}</Alert>
        )}

        {!(resetMode && !token) && !(resetMode && message) && (
          <form onSubmit={handleSubmit} noValidate>
            <label>
              Email address
              <input
                id="reset-email"
                type="email"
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
                  <input
                    id="reset-password"
                    type="password"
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
                  {fieldErrors.password && (
                    <small className="password-reset-field-error" id="reset-password-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />{fieldErrors.password}
                    </small>
                  )}
                  <span>
                    {getPasswordRequirements(password).length
                      ? getPasswordRequirements(password).join(' ')
                      : 'Your password meets all requirements.'}
                  </span>
                </label>
                <label>
                  Confirm new password
                  <input
                    id="reset-password-confirmation"
                    type="password"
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
                  {fieldErrors.passwordConfirmation && (
                    <small className="password-reset-field-error" id="reset-confirmation-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />{fieldErrors.passwordConfirmation}
                    </small>
                  )}
                </label>
              </>
            )}

            <button type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? 'Please wait...'
                : resetMode
                  ? 'Reset password'
                  : 'Send reset link'}
            </button>
          </form>
        )}

        {resetMode && !token && (
          <div className="password-reset-alert error" role="alert">
            This reset link is missing its token. Request a new link to continue.
          </div>
        )}

        {resetMode && message ? (
          <button
            className="password-reset-secondary"
            type="button"
            onClick={() => navigate('/login')}
          >
            Go to sign in
          </button>
        ) : null}

        <Link to="/login" className="password-reset-back">
          <ArrowLeft size={16} /> Back to sign in
        </Link>
      </section>
    </main>
  )
}
