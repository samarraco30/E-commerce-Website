import '../../styles/design-system.css'

export default function Card({
  children,
  className = '',
  clickable = false,
  onClick,
  header,
  footer,
  ...props
}) {
  return (
    <div
      className={`card ${clickable ? 'clickable' : ''} ${className}`}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      {...props}
    >
      {header && <div className="card-header">{header}</div>}
      <div className="card-body">{children}</div>
      {footer && <div className="card-footer">{footer}</div>}
    </div>
  )
}