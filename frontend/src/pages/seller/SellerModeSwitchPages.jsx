import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Store } from 'lucide-react'
import api from '../../services/api'
import './seller-mode-switch.css'

let sellerSwitchRequest = null

function requestSellerModeSwitch() {
  if (!sellerSwitchRequest) {
    sellerSwitchRequest = api.get('/seller/application')
      .finally(() => {
        sellerSwitchRequest = null
      })
  }

  return sellerSwitchRequest
}

export function SellerModeSwitchingPage() {
  const navigate = useNavigate()

  useEffect(() => {
    let active = true

    requestSellerModeSwitch()
      .then(() => {
        if (active) navigate('/seller', { replace: true, state: { sellerModeSwitch: true } })
      })
      .catch(error => {
        if (active) {
          console.error('Could not switch to seller mode.', error)
          navigate('/seller/switch-error', { replace: true })
        }
      })

    return () => {
      active = false
    }
  }, [navigate])

  return <SellerModeSwitchLoadingScreen />
}

export function SellerModeSwitchLoadingScreen() {
  return (
    <main className="seller-mode-switch-loading" aria-busy="true" aria-live="polite">
      <div className="seller-mode-switch-loading-content">
        <img className="seller-mode-switch-logo" src="/images/tuklas_navy.png" alt="Tuklas" />
        <span className="seller-mode-switch-spinner" aria-hidden="true" />
        <h1>Switching to Seller Mode...</h1>
        <p>Please wait while we prepare your seller dashboard.</p>
      </div>
    </main>
  )
}

export function SellerModeSwitchErrorPage() {
  const navigate = useNavigate()

  return (
    <main className="seller-mode-switch-error">
      <section className="seller-mode-switch-error-card" aria-labelledby="seller-switch-error-title">
        <div className="seller-mode-switch-error-icon" aria-hidden="true">
          <AlertTriangle size={32} />
        </div>
        <p className="seller-mode-switch-error-code">SELLER_SWITCH_FAILED</p>
        <h1 id="seller-switch-error-title">Oops! Something went wrong.</h1>
        <h2>Unable to Switch Modes</h2>
        <p className="seller-mode-switch-error-description">
          We couldn't switch your account to Seller Mode. This might be a temporary issue. Please try again.
        </p>
        <div className="seller-mode-switch-error-actions">
          <button type="button" className="seller-mode-switch-retry" onClick={() => navigate('/seller/switching', { replace: true })}>
            <Store size={16} aria-hidden="true" />
            Try Again
          </button>
          <button type="button" className="seller-mode-switch-back" onClick={() => navigate('/buyer', { replace: true })}>
            Back to Buyer Dashboard
          </button>
        </div>
      </section>
    </main>
  )
}
