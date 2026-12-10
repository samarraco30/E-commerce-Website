import '../../styles/design-system.css'

export default function Spinner({ size = 'md', className = '', label = 'Loading' }) {
  const sizeClass = size === 'sm' ? 'spinner-sm' : size === 'lg' ? 'spinner-lg' : ''

  return (
    <span className={`spinner ${sizeClass} ${className}`} role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
    </span>
  )
}