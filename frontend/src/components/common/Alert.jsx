import '../../styles/design-system.css'
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react'

const alertIcons = {
  error: AlertCircle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info
}

export default function Alert({
  children,
  type = 'info',
  title,
  className = '',
  ...props
}) {
  const role = type === 'error' ? 'alert' : 'status'
  const Icon = alertIcons[type] || alertIcons.info
  return (
    <div
      className={`alert ${type} ${className}`}
      role={role}
      aria-label={title}
      {...props}
    >
      <Icon aria-hidden="true" />
      <span className="alert-content">
        {title && <strong>{title}</strong>}
        {children}
      </span>
    </div>
  )
}