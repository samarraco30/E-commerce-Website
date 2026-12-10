import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, Mail } from 'lucide-react'
import api from '../../services/api'
import './PasswordReset.css'

export default function EmailVerification() {
  const location = useLocation()
  const status = new URLSearchParams(location.search).get('status')
  const [email, setEmail] = useState(location.state?.email || '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isComplete = status === 'verified' || status === 'already-verified'

  const statusMessage = {
    verified: 'Your email has been verified. You can now sign in.',
    'already-verified': 'Your email is already verified. You can sign in.',
    expired: 'This verification link has expired. Request a new one below.',
    invalid: 'This verification link is invalid. Request a new one below.'
  }[status]

  const handleSubmit = async event => {
    event.preventDefault()
    setError('')
    setMessage('')
    setIsSubmitting(true)

    try {
      const { data } = await api.post('/auth/email/verification-notification', {
        email: email.trim()
      })
      setMessage(data.message)
    } catch (requestError) {
      setError(
        requestError.response?.status === 429
          ? 'Too many requests. Please wait a minute before trying again.'
          : requestError.response?.status === 422
            ? 'Please enter a valid email address.'
            : 'Unable to send a verification email. Please try again.'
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
          <Mail size={25} />
        </div>
        <h1>Verify your email</h1>
        <p>
          {isComplete
            ? 'Your account is ready to use.'
            : 'Check your inbox for a verification link. You must verify your email before signing in.'}
        </p>

        {statusMessage && (
          <div
            className={`password-reset-alert ${isComplete ? 'success' : 'error'}`}
            role={isComplete ? 'status' : 'alert'}
          >
            {statusMessage}
          </div>
        )}
        {error && <div className="password-reset-alert error" role="alert">{error}</div>}
        {message && (
          <div className="password-reset-alert success" role="status">
            {message}
          </div>
        )}

        {!isComplete && (
          <form onSubmit={handleSubmit}>
            <label>
              Email address
              <input
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </label>

            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Please wait...' : 'Resend verification email'}
            </button>
          </form>
        )}

        <Link to="/login" className="password-reset-back">
          <ArrowLeft size={16} /> Back to sign in
        </Link>
      </section>
    </main>
  )
}
