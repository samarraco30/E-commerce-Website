import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCart } from '../../context/useCart'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import Skeleton from '../../components/common/Skeleton'
import EmptyState from '../../components/common/EmptyState'
import Alert from '../../components/common/Alert'
import CancellationRequestModal from '../../components/buyer/CancellationRequestModal'
import '../../styles/buyer/buyer-checkout.css'

const orderTabs = [
  'All',
  'To Pay',
  'To Ship',
  'To Receive',
  'To Review',
  'Cancelled',
  'Returns'
]

export default function OrderHistory() {
  const { orders, ordersLoading, ordersError, refreshOrders, addItem } = useCart()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('All')
  const [reorderingId, setReorderingId] = useState('')
  const [reorderError, setReorderError] = useState('')
  const [reorderNotice, setReorderNotice] = useState('')
  const [returnError, setReturnError] = useState('')
  const [returnNotice, setReturnNotice] = useState('')
  const [returningId, setReturningId] = useState('')
  const [returnForms, setReturnForms] = useState({})
  const [cancellationOrder, setCancellationOrder] = useState(null)
  const [cancellationError, setCancellationError] = useState('')
  const [cancellationSubmitting, setCancellationSubmitting] = useState(false)
  const { success: toastSuccess, error: toastError } = useToast()

  useEffect(() => {
    refreshOrders()
  }, [refreshOrders])

  const reorder = async order => {
    setReorderingId(order.id)
    setReorderError('')
    setReorderNotice('')
    try {
      const { data } = await api.post(`/orders/${order.id}/reorder`)
      let addedCount = 0
      const cartErrors = []
      for (const item of data.data.items) {
        try {
          if (!addItem(item, item.quantity, { showNotice: false })) {
            cartErrors.push(item.name)
          } else {
            addedCount += 1
          }
        } catch (error) {
          cartErrors.push(`${item.name}: ${error.message}`)
        }
      }

      const unavailable = [...data.data.unavailable, ...cartErrors]
      if (addedCount) {
        setReorderNotice(unavailable.length
          ? `Available items were added to your cart. Some items are unavailable: ${[...new Set(unavailable)].join(', ')}.`
          : 'Items from your order were added to your cart.')
      } else {
        setReorderError(unavailable.length
          ? `No items could be reordered: ${[...new Set(unavailable)].join(', ')}.`
          : 'No available items could be added from this order.')
      }
    } catch (requestError) {
      setReorderError(requestError.response?.data?.message || 'We could not reorder this purchase.')
    } finally {
      setReorderingId('')
    }
  }

  const requestCancellation = async form => {
    if (!cancellationOrder) return
    const order = cancellationOrder
    setCancellationSubmitting(true)
    setCancellationError('')
    try {
      await api.post(`/orders/${order.id}/cancellations`, form)
      await refreshOrders()
      setCancellationOrder(null)
      setReturnNotice(order.paymentMethod === 'Cash on delivery'
        ? `Order ${order.id} was cancelled. No refund was issued because COD was unpaid.`
        : `Cancellation request for GCash order ${order.id} was sent for review.`)
    } catch (requestError) {
      setCancellationError(requestError.response?.data?.message || 'We could not submit this cancellation request.')
    } finally {
      setCancellationSubmitting(false)
    }
  }

  const requestReturn = async (event, order) => {
    event.preventDefault()
    const form = returnForms[order.id] || {}
    setReturningId(order.id)
    setReturnError('')
    setReturnNotice('')
    try {
      const body = new FormData()
      body.append('reason', form.reason || '')
      body.append('description', form.description || '')
      body.append('refundType', form.refundType || 'full')
      body.append('resolutionType', form.resolutionType || 'return_and_refund')
      if (form.refundType === 'partial') body.append('requestedAmount', form.requestedAmount || '')
      if (order.paymentMethod === 'Cash on delivery') body.append('refundDestination', form.refundDestination || '')
      Array.from(form.evidence || []).forEach(file => body.append('evidence[]', file))
      await api.post(`/orders/${order.id}/returns`, body)
      await refreshOrders()
      setReturnNotice(`Return/refund request for order ${order.id} was submitted for review.`)
    } catch (requestError) {
      setReturnError(requestError.response?.data?.message || Object.values(requestError.response?.data?.errors || {}).flat()[0] || 'We could not submit this return/refund request.')
    } finally {
      setReturningId('')
    }
  }

  const updateForm = (setter, orderId, field, value) => {
    setter(current => ({
      ...current,
      [orderId]: { ...current[orderId], [field]: value }
    }))
  }

  const canCancel = order => (
    ['Order placed', 'Preparing', 'Ready to ship'].includes(order.status)
    && !order.cancellationRequests?.some(item => ['pending', 'approved'].includes(item.status))
  )
  const canRequestReturn = order => (
    order.status === 'Delivered'
    && ['Cash on delivery', 'GCash'].includes(order.paymentMethod)
    && order.paymentStatus === 'paid'
    && !order.returnRequest
  )
  const filteredOrders = orders.filter(order => {
    switch (activeTab) {
      case 'To Pay':
        return order.paymentStatus === 'pending' && order.status !== 'Cancelled'
      case 'To Ship':
        return ['Order placed', 'Preparing', 'Ready to ship'].includes(order.status)
      case 'To Receive':
        return ['Shipped', 'Out for delivery'].includes(order.status)
      case 'To Review':
        return order.status === 'Delivered' &&
          order.items.some(item => !order.reviews?.includes(item.id))
      case 'Cancelled':
        return order.status === 'Cancelled'
      case 'Returns':
        return Boolean(order.returnRequest) ||
          ['Returned', 'Refunded'].includes(order.status)
      default:
        return true
    }
  })

  return (
    <section className="buyer-orders-page" aria-labelledby="buyer-orders-title">
      <header className="buyer-orders-heading">
        <h1 id="buyer-orders-title">My Orders</h1>
      </header>
      <nav className="buyer-order-tabs" aria-label="Order status filters" role="tablist">
        {orderTabs.map(tab => (
          <button
            key={tab}
            id={`buyer-order-tab-${tab.toLowerCase().replace(/\s+/g, '-')}`}
            className="buyer-order-tab"
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls="buyer-orders-panel"
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </nav>
      <div className="buyer-orders-feedback" aria-live="polite">
        {ordersError && <Alert type="error" title="Unable to load orders">{ordersError}</Alert>}
        {reorderError && <Alert type="error">{reorderError}</Alert>}
        {reorderNotice && <Alert type="success">{reorderNotice}</Alert>}
        {returnError && <Alert type="error">{returnError}</Alert>}
        {returnNotice && <Alert type="success">{returnNotice}</Alert>}
      </div>
      <div
        id="buyer-orders-panel"
        className="buyer-orders-panel"
        role="tabpanel"
        aria-labelledby={`buyer-order-tab-${activeTab.toLowerCase().replace(/\s+/g, '-')}`}
      >
        {ordersLoading ? (
          <div className="skeleton-grid" aria-label="Loading orders">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="skeleton-row">
                <div className="skeleton skeleton-avatar" />
                <div className="skeleton-text body" />
                <div className="skeleton-text body" style={{ width: '45%' }} />
                <div className="skeleton-text small" style={{ width: '30%' }} />
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            kind="orders"
            className="buyer-orders-empty"
            title="No orders match"
            message="There are no orders in this section yet."
            actionLabel="Browse products"
            action={() => navigate('/buyer/products')}
          />
        ) : (
          <div className="buyer-orders-list">
            {filteredOrders.map(order => (
              <article
                className="buyer-order-row"
                key={order.id}
                aria-labelledby={`buyer-order-title-${order.id}`}
              >
                <div className="buyer-order-row-details">
                  <h2 className="buyer-order-title" id={`buyer-order-title-${order.id}`}>
                    Order {order.id}
                  </h2>
                  <span>{new Date(order.placedAt).toLocaleString()}</span>
                  <small className="buyer-order-item-count">{order.items.length} {order.items.length === 1 ? 'product' : 'products'}</small>
                  <span className={`buyer-order-status buyer-order-status-${order.status.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                    {order.status}
                  </span>
                  <small className="buyer-order-payment">
                    {order.paymentMethod} payment
                    {order.paymentMethod === 'GCash' ? ` · ${order.paymentStatus}` : ''}
                  </small>
                  {order.cancellationRequests?.map(request => <small key={request.id}>Cancellation: {request.status}{request.reason ? ` · ${request.reason}` : ''}{request.sellerResponse ? ` · Seller: ${request.sellerResponse}` : ''}{request.adminNote ? ` · Admin: ${request.adminNote}` : ''}</small>)}
                  {order.returnRequest && <small>Return/refund: {order.returnRequest.status.replace('_', ' ')} · refund {order.returnRequest.refundStatus?.replace('_', ' ')}{order.returnRequest.sellerResponse ? ` · seller: ${order.returnRequest.sellerResponse}` : ''}{order.returnRequest.adminNote ? ` · ${order.returnRequest.adminNote}` : ''}</small>}
                  {order.refundTransactions?.map(refund => <small key={refund.id}>Refund: {refund.status.replace('_', ' ')} · {refund.paymentMethod} · ₱{refund.amount.toLocaleString('en-PH', { maximumFractionDigits: 2 })}{refund.confirmedAt ? ` · confirmed ${new Date(refund.confirmedAt).toLocaleDateString()}` : ''}</small>)}
                </div>
                <strong className="buyer-order-row-total">₱{(order.subtotal - (order.discountAmount || 0) + order.shippingFee).toLocaleString('en-PH')}</strong>
                <div className="buyer-order-row-actions">
                  <Link to={`/buyer/orders/${order.id}/tracking`}>Track order</Link>
                  <Link to={`/buyer/receipt/${order.id}`}>View receipt</Link>
                  <button type="button" onClick={() => reorder(order)} disabled={reorderingId === order.id}>
                    {reorderingId === order.id ? 'Adding...' : 'Reorder'}
                  </button>
                  {canCancel(order) && (
                    <button
                      type="button"
                      className="buyer-order-cancel-button"
                      onClick={() => {
                        setCancellationError('')
                        setCancellationOrder(order)
                      }}
                    >
                      Cancel order
                    </button>
                  )}
                  {canRequestReturn(order) && (
                    <details className="buyer-order-request">
                      <summary>Request return / refund</summary>
                      <form onSubmit={event => requestReturn(event, order)}>
                        <label>Reason
                          <select required value={returnForms[order.id]?.reason || ''} onChange={event => updateForm(setReturnForms, order.id, 'reason', event.target.value)}>
                            <option value="">Choose a reason</option>
                            {['Wrong item received', 'Damaged item received', 'Defective product', 'Missing items or accessories', 'Product not as described', 'Order not received', 'Other'].map(reason => <option key={reason}>{reason}</option>)}
                          </select>
                        </label>
                        <label>Explain the issue
                          <textarea required minLength={10} maxLength={3000} value={returnForms[order.id]?.description || ''} onChange={event => updateForm(setReturnForms, order.id, 'description', event.target.value)} />
                        </label>
                        <label>Refund amount
                          <select value={returnForms[order.id]?.refundType || 'full'} onChange={event => updateForm(setReturnForms, order.id, 'refundType', event.target.value)}>
                            <option value="full">Full refund</option>
                            <option value="partial">Partial refund</option>
                          </select>
                        </label>
                        {returnForms[order.id]?.refundType === 'partial' && (
                          <label>Requested amount (₱)
                            <input type="number" min="0.01" max={order.subtotal - (order.discountAmount || 0) + order.shippingFee} step="0.01" required value={returnForms[order.id]?.requestedAmount || ''} onChange={event => updateForm(setReturnForms, order.id, 'requestedAmount', event.target.value)} />
                          </label>
                        )}
                        <label>Resolution
                          <select value={returnForms[order.id]?.resolutionType || 'return_and_refund'} onChange={event => updateForm(setReturnForms, order.id, 'resolutionType', event.target.value)}>
                            <option value="return_and_refund">Return and refund</option>
                            <option value="refund_only">Refund only</option>
                          </select>
                        </label>
                        {order.paymentMethod === 'Cash on delivery' && (
                          <label>Refund destination for admin review (COD is refunded manually)
                            <input required maxLength={500} value={returnForms[order.id]?.refundDestination || ''} onChange={event => updateForm(setReturnForms, order.id, 'refundDestination', event.target.value)} />
                          </label>
                        )}
                        {order.paymentMethod === 'GCash' && <small>GCash refunds are not marked complete until the payment provider confirms them.</small>}
                        <label>Photo/video evidence (up to 5 files, 20 MB each)
                          <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple onChange={event => updateForm(setReturnForms, order.id, 'evidence', event.target.files)} />
                        </label>
                        <button type="submit" disabled={returningId === order.id}>{returningId === order.id ? 'Submitting...' : 'Submit refund request'}</button>
                      </form>
                    </details>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <CancellationRequestModal
        key={cancellationOrder?.id ?? 'closed'}
        isOpen={Boolean(cancellationOrder)}
        order={cancellationOrder}
        busy={cancellationSubmitting}
        error={cancellationError}
        onClose={() => {
          if (!cancellationSubmitting) setCancellationOrder(null)
        }}
        onSubmit={requestCancellation}
      />
    </section>
  )
}
