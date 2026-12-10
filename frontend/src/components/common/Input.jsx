import '../../styles/design-system.css'
import { AlertCircle } from 'lucide-react'

export default function Input({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  required = false,
  disabled = false,
  error,
  helper,
  multiline = false,
  ...props
}) {
  return (
    <div className="input-field">
      <label htmlFor={id}>
        {label}
        {required && <span className="optional"> (required)</span>}
      </label>
      {multiline ? (
        <textarea
          id={id}
          type={type}
          value={value || ''}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${id}-error` : undefined}
          rows={3}
          {...props}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value || ''}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${id}-error` : undefined}
          {...props}
        />
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          <AlertCircle size={14} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {helper && !error && <p className="field-note">{helper}</p>}
    </div>
  )
}