import '../../styles/design-system.css'

const variantMap = {
  pending: 'badge-warning',
  processing: 'badge-info',
  completed: 'badge-success',
  cancelled: 'badge-error',
  failed: 'badge-error',
  delivered: 'badge-success',
}

export default function Badge({ children, variant = 'neutral', className = '' }) {
  const variantClass =
    variantMap[variant] ||
    {
      primary: 'badge-primary',
      success: 'badge-success',
      warning: 'badge-warning',
      error: 'badge-error',
      info: 'badge-info',
      neutral: 'badge-neutral',
    }[variant]

  return (
    <span className={`badge ${variantClass} ${className}`}>{children}</span>
  )
}