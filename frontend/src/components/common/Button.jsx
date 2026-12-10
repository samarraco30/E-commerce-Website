import { Spinner } from './Spinner'
import '../../styles/design-system.css'

export default function Button({
  children,
  type = 'button',
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  loadingLabel = 'Processing…',
  full = false,
  className = '',
  onClick,
  ...props
}) {
  const variantClass = {
    primary: 'btn-primary',
    outline: 'btn-outline',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
  }[variant]

  const sizeClass = size === 'sm' ? 'btn-sm' : size === 'lg' ? 'btn-lg' : ''

  return (
    <button
      type={type}
      className={`btn ${variantClass} ${sizeClass} ${full ? 'btn-full' : ''} ${className}`}
      disabled={disabled || loading}
      onClick={onClick}
      aria-busy={loading}
      {...props}
    >
      {loading && <Spinner size="sm" className="btn-spinner" label={loadingLabel} />}
      <span className="btn-label">{loading ? loadingLabel : children}</span>
    </button>
  )
}