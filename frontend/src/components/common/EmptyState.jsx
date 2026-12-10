import { ShoppingCart, Search, Inbox, Users, WifiOff, AlertCircle } from 'lucide-react'
import '../../styles/design-system.css'

const iconMap = {
  products: Search,
  orders: Inbox,
  cart: ShoppingCart,
  customers: Users,
  notifications: AlertCircle,
  search: Search,
  connection: WifiOff,
  general: AlertCircle,
}

export default function EmptyState({
  kind = 'general',
  title,
  message,
  action,
  actionLabel,
  icon: customIcon,
  className = '',
}) {
  const Icon = customIcon || iconMap[kind] || AlertCircle

  return (
    <div className={`empty-state ${className}`} role="status" aria-label={title || 'No items found'}>
      <Icon size={64} aria-hidden="true" />
      <h2>{title || 'No items found'}</h2>
      {message && <p>{message}</p>}
      {action && actionLabel && (
        <button className="btn btn-primary" type="button" onClick={action}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}