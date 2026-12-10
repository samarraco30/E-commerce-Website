import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Clock3, XCircle } from 'lucide-react'
import api from '../../services/api'
import '../../styles/buyer/buyer-checkout.css'

const formatPrice = amount => `₱${Number(amount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`

export default function PaymentReturn() {
  const location = useLocation()
  const referenceNumber = new URLSearchParams(location.search).get('reference_number')
  const [payment, setPayment] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!referenceNumber) return undefined

    let active = true
    let attempts = 0
    let timer
    const checkPayment = async () => {
      try {
        const { data } = await api.get(`/payments/${encodeURIComponent(referenceNumber)}`)
        if (!active) return
        setPayment(data.data)
        setError('')
        if (data.data.status === 'pending' && attempts < 60) {
          attempts += 1
          timer = window.setTimeout(checkPayment, 3000)
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.message || 'We could not confirm the payment status. Please refresh to try again.')
        }
      }
    }

    checkPayment()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [referenceNumber])

  const isPaid = payment?.status === 'paid'
  const isFailed = payment?.status === 'failed'
  const isCancelled = payment?.status === 'cancelled'
  const displayError = !referenceNumber
    ? 'The payment reference is missing. Check your order history or contact support.'
    : error

  return (
    <section className="buyer-payment-return">
      <article className="buyer-payment-return-card">
        {isPaid ? <CheckCircle2 size={44} /> : isFailed || isCancelled ? <XCircle size={44} /> : <Clock3 size={44} />}
        <span className="buyer-eyebrow">GCASH PAYMENT</span>
        <h1>{isPaid ? 'Payment confirmed' : isCancelled ? 'Order cancelled' : isFailed ? 'Payment was not completed' : 'Confirming your payment'}</h1>
        <p>
          {isPaid
            ? payment?.orders.some(order => order.status === 'Cancelled')
              ? 'HitPay confirmed the payment after the order was cancelled. Contact support promptly for assistance.'
              : 'HitPay confirmed your payment. Your order is now ready for the seller to process.'
            : isFailed
              ? 'HitPay could not confirm this payment. Your order has not been paid.'
              : isCancelled
                ? 'Your unpaid GCash order was cancelled and its reserved stock was released.'
                : 'Please wait while we receive confirmation from HitPay. This page checks securely with our server.'}
        </p>
        {payment && (
          <dl>
            <div><dt>Reference</dt><dd>{payment.referenceNumber}</dd></div>
            <div><dt>Amount</dt><dd>{formatPrice(payment.amount)}</dd></div>
            <div><dt>Status</dt><dd>{payment.status}</dd></div>
          </dl>
        )}
        {displayError && <p className="buyer-checkout-error" role="alert">{displayError}</p>}
        {payment?.status === 'pending' && payment.checkoutUrl && (
          <a className="buyer-payment-return-primary" href={payment.checkoutUrl}>Return to HitPay checkout</a>
        )}
        {payment?.status === 'failed' && payment.checkoutUrl && (
          <a className="buyer-payment-return-primary" href={payment.checkoutUrl}>Open HitPay checkout</a>
        )}
        {(isPaid || isFailed || isCancelled) && payment.orders.map(order => (
          <Link className="buyer-payment-return-order" key={order.id} to={`/buyer/receipt/${encodeURIComponent(order.id)}`}>
            View order {order.id}
          </Link>
        ))}
        <Link className="buyer-payment-return-secondary" to="/buyer/orders">Go to my orders</Link>
      </article>
    </section>
  )
}
