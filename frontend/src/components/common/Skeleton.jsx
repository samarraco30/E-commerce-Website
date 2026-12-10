import { useEffect, useState } from 'react'
import '../../styles/design-system.css'

export default function Skeleton({
  type = 'text',
  className = '',
  count = 3,
  loading = true,
  children,
}) {
  if (!loading) {
    return children
  }

  const rows = []
  for (let i = 0; i < count; i += 1) {
    let width = '100%'
    if (type === 'title') width = '60%'
    if (type === 'short') width = '40%'
    rows.push(
      <div key={i} className={`skeleton-text ${type === 'body' ? 'body' : ''}`} style={{ width }} />
    )
  }

  const variants = {
    image: <div className={`skeleton skeleton-image ${className}`} />,
    avatar: <div className={`skeleton skeleton-avatar ${className}`} />,
    button: <div className={`skeleton skeleton-button ${className}`} />,
    circle: <div className={`skeleton skeleton-circle ${className}`} />,
    card: (
      <div className={`skeleton-card ${className}`}>
        <div className="skeleton-image" />
        <div className="skeleton-text title" />
        <div className="skeleton-text body" />
        <div className="skeleton-text body" style={{ width: '55%' }} />
      </div>
    ),
    row: (
      <div className={`skeleton-row ${className}`}>
        <div className="skeleton skeleton-avatar" />
        <div className="skeleton-text body" />
        <div className="skeleton-text body" style={{ width: '45%' }} />
        <div className="skeleton-text small" style={{ width: '30%' }} />
      </div>
    ),
    grid: (
      <div className={`skeleton-grid ${className}`}>
        {[...Array(count)].map((_, i) => (
          <div key={i} className="skeleton-card">
            <div className="skeleton-image" />
            <div className="skeleton-text title" />
            <div className="skeleton-text body" />
            <div className="skeleton-text body" style={{ width: '55%' }} />
          </div>
        ))}
      </div>
    ),
  }

  if (type !== 'text') {
    return variants[type]
  }

  return (
    <div className={`skeleton-placeholder ${className}`}>
      {rows}
    </div>
  )
}