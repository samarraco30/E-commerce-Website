import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, AlertCircle, Check } from 'lucide-react'
import api from '../../../services/api'
import {
  getPasswordRequirements,
  getPasswordStrength,
  isValidName,
  normalizeName,
  passwordContainsName
} from '../../../utils/authValidation'
import { useToast } from '../../../context/ToastContext'
import Alert from '../../../components/common/Alert'
import './Register.css'

const PASSWORD_REQUIREMENTS = [
  {
    message: 'Password must contain at least 8 characters.',
    isSatisfied: password => [...password].length >= 8
  },
  {
    message: 'Password must contain at least 1 uppercase letter.',
    isSatisfied: password => /[A-Z]/.test(password)
  },
  {
    message: 'Password must contain at least 1 special character.',
    isSatisfied: password => /[^\p{L}\p{N}\s]/u.test(password)
  },
  {
    message: 'Add at least 1 lowercase letter for added strength.',
    isSatisfied: password => /\p{Ll}/u.test(password)
  },
  {
    message: 'Add at least 1 number for added strength.',
    isSatisfied: password => /\p{N}/u.test(password)
  }
]

const preventPasswordClipboard = event => event.preventDefault()

function Register() {
  const navigate = useNavigate()
  const { success: toastSuccess } = useToast()
  const formRef = useRef(null)
  const passwordFeedbackTimer = useRef(null)

  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [passwordSuccessIndex, setPasswordSuccessIndex] = useState(null)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formData, setFormData] = useState({
    email: '',
    firstName: '',
    lastName: '',
    middleName: '',
    password: '',
    confirmPassword: '',
    agreeTerms: false
  })

  useEffect(() => () => clearTimeout(passwordFeedbackTimer.current), [])

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target

    if (name === 'password') {
      const previousRequirements = PASSWORD_REQUIREMENTS.map(requirement =>
        requirement.isSatisfied(formData.password)
      )
      const nextRequirements = PASSWORD_REQUIREMENTS.map(requirement =>
        requirement.isSatisfied(value)
      )

      if (
        passwordSuccessIndex !== null &&
        nextRequirements[passwordSuccessIndex]
      ) {
        // Keep the brief success state visible while the user continues typing.
      } else {
        clearTimeout(passwordFeedbackTimer.current)
        setPasswordSuccessIndex(null)

        const firstIncomplete = previousRequirements.findIndex(
          isSatisfied => !isSatisfied
        )
        if (
          formData.password &&
          firstIncomplete >= 0 &&
          nextRequirements[firstIncomplete]
        ) {
          setPasswordSuccessIndex(firstIncomplete)
          passwordFeedbackTimer.current = setTimeout(
            () => setPasswordSuccessIndex(null),
            500
          )
        }
      }
    }

    setFormData(previous => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value
    }))
    setFieldErrors(previous => ({ ...previous, [name]: '' }))
    setError('')
  }

  const validateForm = () => {
    const nextErrors = {}
    const fields = [...(formRef.current?.querySelectorAll('input') || [])]

    fields.forEach(field => {
      if (field.checkValidity()) return
      nextErrors[field.name] = field.validity.valueMissing
        ? 'Please complete this required field.'
        : field.validity.typeMismatch
          ? 'Enter a valid email address.'
          : field.title || 'Enter a valid value.'
    })

    for (const name of ['firstName', 'middleName', 'lastName']) {
      const value = formData[name].trim()
      if (value && !isValidName(value)) {
        nextErrors[name] = 'Name must contain valid characters.'
      }
    }

    setFieldErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (!validateForm()) return

    const passwordRequirements = getPasswordRequirements(formData.password)
    if (passwordRequirements.length > 0) {
      setFieldErrors(previous => ({
        ...previous,
        password: passwordRequirements.join(' ')
      }))
      return
    }

    if (passwordContainsName(formData.password, [
      formData.firstName,
      formData.middleName,
      formData.lastName
    ])) {
      setFieldErrors(previous => ({
        ...previous,
        password: 'Password must not contain personal information such as your name.'
      }))
      return
    }

    const passwordStrength = getPasswordStrength(formData.password, [
      formData.firstName,
      formData.middleName,
      formData.lastName,
      formData.email
    ])
    if (passwordStrength.score < 3) {
      setFieldErrors(previous => ({
        ...previous,
        password: 'Choose a less predictable password.'
      }))
      return
    }

    if (formData.password !== formData.confirmPassword) {
      setFieldErrors(previous => ({
        ...previous,
        confirmPassword: 'Passwords do not match.'
      }))
      return
    }

    setIsSubmitting(true)

    try {
      await api.post('/auth/register', {
        name: [
          formData.firstName,
          formData.middleName,
          formData.lastName
        ]
          .filter(name => name.trim())
          .map(normalizeName)
          .join(' '),
        email: formData.email.trim(),
        password: formData.password
      })

      toastSuccess('Registration complete', 'Check your email to verify your account.')
      navigate('/verify-email', {
        replace: true,
        state: { email: formData.email.trim() }
      })
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      const firstValidationError = Object.entries(validationErrors || {})[0]
      const fieldNames = {
        name: 'firstName',
        first_name: 'firstName',
        middle_name: 'middleName',
        last_name: 'lastName',
        email: 'email',
        password: 'password'
      }
      const fieldName = firstValidationError && fieldNames[firstValidationError[0]]

      if (fieldName) {
        const messages = firstValidationError[1]
        setFieldErrors({
          [fieldName]: Array.isArray(messages) ? messages[0] : String(messages)
        })
      } else {
        setError('Unable to create your account. Please review your details and try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const passwordRequirements = PASSWORD_REQUIREMENTS.map(requirement =>
    requirement.isSatisfied(formData.password)
  )
  const currentPasswordRequirement = passwordRequirements.findIndex(
    isSatisfied => !isSatisfied
  )
  const passwordStrength = getPasswordStrength(
    formData.password,
    [formData.firstName, formData.middleName, formData.lastName, formData.email]
  )
  const isMandatoryPasswordValid = getPasswordRequirements(formData.password).length === 0
  const strengthLevel = isMandatoryPasswordValid
    ? passwordStrength?.level ?? 1
    : [...formData.password].length < 8
      ? 1
      : 2
  const strengthLabel = isMandatoryPasswordValid
    ? passwordStrength?.label
    : strengthLevel === 1
      ? 'Very Weak'
      : 'Weak'
  const visibleRequirementIndex =
    passwordSuccessIndex !== null &&
    passwordRequirements[passwordSuccessIndex]
      ? passwordSuccessIndex
      : currentPasswordRequirement

  return (
    <main className="register-page">
      <div className="register-layout">
        <section className="register-visual" aria-label="Tuklas Local Marketplace">
          <img
            className="register-illustration"
            src="/images/Tuklas Local Marketplace Illustrated.png"
            alt="Tuklas marketplace featuring local products and crafts"
          />
        </section>

        <section className="register-panel">
          <div className="register-panel-inner">
            <header className="register-heading">
              <h1>Create Account</h1>
              <p>Sign up to get started with Tuklas</p>
            </header>

            <form ref={formRef} onSubmit={handleSubmit} noValidate>
              {error && (
                <Alert type="error" className="register-alert">{error}</Alert>
              )}

              <div className="register-field">
                <label htmlFor="register-email">Email Address <span aria-hidden="true">*</span></label>
                <div className="register-input">
                  <input
                    id="register-email"
                    name="email"
                    type="email"
                    placeholder="example@gmail.com"
                    value={formData.email}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
                    onChange={handleChange}
                    autoComplete="email"
                    required
                    autoFocus
                  />
                </div>
                {fieldErrors.email && (
                  <p className="field-error" id="register-email-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="register-name-fields">
                <div className="register-field">
                  <label htmlFor="firstName">First Name <span aria-hidden="true">*</span></label>
                  <div className="register-input">
                    <input
                      id="firstName"
                      name="firstName"
                      type="text"
                      placeholder="Joyce"
                      value={formData.firstName}
                      aria-invalid={Boolean(fieldErrors.firstName)}
                      aria-describedby={fieldErrors.firstName ? 'firstName-error' : undefined}
                      onChange={handleChange}
                      autoComplete="given-name"
                      required
                    />
                  </div>
                  {fieldErrors.firstName && (
                    <p className="field-error" id="firstName-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.firstName}
                    </p>
                  )}
                </div>

                <div className="register-field">
                  <label htmlFor="lastName">Last Name <span aria-hidden="true">*</span></label>
                  <div className="register-input">
                    <input
                      id="lastName"
                      name="lastName"
                      type="text"
                      placeholder="Austria"
                      value={formData.lastName}
                      aria-invalid={Boolean(fieldErrors.lastName)}
                      aria-describedby={fieldErrors.lastName ? 'lastName-error' : undefined}
                      onChange={handleChange}
                      autoComplete="family-name"
                      required
                    />
                  </div>
                  {fieldErrors.lastName && (
                    <p className="field-error" id="lastName-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.lastName}
                    </p>
                  )}
                </div>
              </div>

              <div className="register-field">
                <label htmlFor="middleName">Middle Name <span className="optional-label">(Optional)</span></label>
                <div className="register-input">
                  <input
                    id="middleName"
                    name="middleName"
                    type="text"
                    placeholder="Balagtas"
                    value={formData.middleName}
                    aria-invalid={Boolean(fieldErrors.middleName)}
                    aria-describedby={fieldErrors.middleName ? 'middleName-error' : undefined}
                    onChange={handleChange}
                    autoComplete="additional-name"
                  />
                </div>
                {fieldErrors.middleName && (
                  <p className="field-error" id="middleName-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.middleName}
                  </p>
                )}
              </div>

              <div className="register-field">
                <label htmlFor="register-password">Password <span aria-hidden="true">*</span></label>
                <div className="register-input">
                  <input
                    id="register-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Create a password"
                    value={formData.password}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'register-password-error' : undefined}
                    onChange={handleChange}
                    onCopy={preventPasswordClipboard}
                    onCut={preventPasswordClipboard}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="register-password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="field-error" id="register-password-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.password}
                  </p>
                )}
                {formData.password && (
                  <div className="register-password-feedback" aria-live="polite">
                    <div className="register-password-strength">
                      <div
                        className="register-password-strength-track"
                        role="meter"
                        aria-label="Password strength"
                        aria-valuemin={0}
                        aria-valuemax={5}
                        aria-valuenow={strengthLevel}
                        aria-valuetext={strengthLabel}
                      >
                        <div
                          className={`register-password-strength-fill level-${strengthLevel}`}
                          style={{ width: `${strengthLevel * 20}%` }}
                        />
                      </div>
                      <span className={`register-password-strength-label level-${strengthLevel}`}>
                        {strengthLabel}
                      </span>
                    </div>
                    <div
                      key={visibleRequirementIndex}
                      className={`register-password-requirement ${
                        visibleRequirementIndex < 0 ||
                        visibleRequirementIndex === passwordSuccessIndex
                          ? 'satisfied'
                          : ''
                      }`}
                    >
                      {visibleRequirementIndex < 0 ||
                      visibleRequirementIndex === passwordSuccessIndex ? (
                        <>
                          <Check size={14} aria-hidden="true" />
                          {visibleRequirementIndex < 0
                            ? 'Your password meets all security requirements!'
                            : PASSWORD_REQUIREMENTS[visibleRequirementIndex].message}
                        </>
                      ) : (
                        PASSWORD_REQUIREMENTS[visibleRequirementIndex].message
                      )}
                    </div>
                    {isMandatoryPasswordValid && passwordStrength.score < 3 && (
                      <div className="register-password-warning">
                        {passwordStrength.warning
                          ? 'Your password follows a common pattern. Try using a less predictable combination.'
                          : 'Choose a longer, less predictable password.'}
                        {passwordStrength.suggestions.length > 0 && (
                          <span> {passwordStrength.suggestions[0]}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="register-field">
                <label htmlFor="confirmPassword">Confirm Password <span aria-hidden="true">*</span></label>
                <div className="register-input">
                  <input
                    id="confirmPassword"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    placeholder="Confirm your password"
                    value={formData.confirmPassword}
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    aria-describedby={`confirm-password-hint${fieldErrors.confirmPassword ? ' confirm-password-error' : ''}`}
                    onChange={handleChange}
                    onCopy={preventPasswordClipboard}
                    onCut={preventPasswordClipboard}
                    onPaste={preventPasswordClipboard}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="register-password-toggle"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                </div>
                <p className="register-password-hint" id="confirm-password-hint">
                  Type your password again; pasting is disabled.
                </p>
                {fieldErrors.confirmPassword && (
                  <p className="field-error" id="confirm-password-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>

              <div className="register-terms">
                <label htmlFor="agreeTerms">
                  <input
                    id="agreeTerms"
                    type="checkbox"
                    name="agreeTerms"
                    checked={formData.agreeTerms}
                    onChange={handleChange}
                    required
                  />
                  <span>
                    I have read and agree to the{' '}
                    <Link to="/privacy" target="_blank">Data Privacy Policy</Link>
                    {' '}and{' '}
                    <Link to="/terms" target="_blank">Terms of Service</Link>.
                  </span>
                </label>
                {fieldErrors.agreeTerms && (
                  <p className="field-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" /> {fieldErrors.agreeTerms}
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="register-submit-button"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Creating Account...' : 'Create Account'}
              </button>
            </form>

            <div className="register-bottom">
              <span>Already have an account?</span>
              <Link to="/login">Log In</Link>
            </div>
            <Link to="/" className="register-guest-link">Continue as Guest</Link>
          </div>
        </section>
      </div>
    </main>
  )
}

export default Register
