import zxcvbn from 'zxcvbn'

const NAME_PATTERN = /^(?=.*\p{L})[\p{L}\p{M}\p{N}\p{Zs}\p{P}]+$/u

export function normalizeName(value) {
  return value.normalize('NFC').trim()
}

export function isValidName(value) {
  return NAME_PATTERN.test(normalizeName(value))
}

export function getPasswordRequirements(password) {
  const errors = []

  if ([...password].length < 8) {
    errors.push('Password must contain at least 8 characters.')
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter.')
  }
  if (!/[^\p{L}\p{N}\s]/u.test(password)) {
    errors.push('Password must contain at least one special character.')
  }

  return errors
}

export function passwordContainsName(password, names = []) {
  const normalizedPassword = password.normalize('NFC').toLowerCase()
  const nameParts = names.flatMap(name =>
    normalizeName(name).split(/[^\p{L}\p{M}\p{N}]+/u)
  )

  return nameParts.some(name =>
    [...name].length >= 3 &&
    normalizedPassword.includes(name.toLowerCase())
  )
}

export function getPasswordStrength(password, userInputs = []) {
  if (!password) return null

  const result = zxcvbn(password, userInputs.filter(Boolean))
  const labels = ['Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong']

  return {
    score: result.score,
    level: result.score + 1,
    label: labels[result.score],
    warning: result.feedback.warning,
    suggestions: result.feedback.suggestions
  }
}
