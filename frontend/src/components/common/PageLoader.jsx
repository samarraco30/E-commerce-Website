export default function PageLoader({ label = 'Loading' }) {
  return (
    <div className="app-page-loader" role="status" aria-label={label} aria-live="polite">
      <img className="app-page-loader-logo" src="/images/tuklas_navy.png" alt="" />
      <span className="app-page-loader-spinner" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => <span key={index} />)}
      </span>
    </div>
  )
}
