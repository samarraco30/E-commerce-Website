import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Download, Printer, X } from 'lucide-react'
import { useCart } from '../../context/useCart'
import { formatAddress } from '../../data/addressUtils'
import PageLoader from '../../components/common/PageLoader'
import '../../styles/buyer/buyer-checkout.css'

const formatPrice = amount => `₱${Number(amount).toLocaleString('en-PH')}`

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + width - radius, y)
  context.quadraticCurveTo(x + width, y, x + width, y + radius)
  context.lineTo(x + width, y + height - radius)
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  context.lineTo(x + radius, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - radius)
  context.lineTo(x, y + radius)
  context.quadraticCurveTo(x, y, x + radius, y)
  context.closePath()
  context.fill()
}

function wrapText(context, text, maxWidth) {
  const words = String(text || '').split(/\s+/)
  const lines = []
  let line = ''

  words.forEach(word => {
    const candidate = line ? `${line} ${word}` : word
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  })

  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

function downloadReceipt(order) {
  const width = 1000
  const padding = 76
  const contentWidth = width - padding * 2
  const leftColumn = padding
  const rightColumn = width - padding
  const lines = []
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Your browser could not prepare the receipt image. Please try another browser.')
  }

  const addText = (text, x, y, font, color, maxWidth = contentWidth, lineHeight = 32) => {
    context.font = font
    context.fillStyle = color
    const wrapped = wrapText(context, text, maxWidth)
    wrapped.forEach((line, index) => {
      lines.push({ text: line, x, y: y + index * lineHeight, font, color })
    })
    return y + wrapped.length * lineHeight
  }
  const addRule = y => {
    lines.push({ rule: true, x: padding, y, width: contentWidth })
    return y + 34
  }
  const addSection = (title, y) => {
    y = addText(title, leftColumn, y, '700 24px Arial, sans-serif', '#000871')
    return y + 12
  }
  const addDetail = (label, value, y) => {
    const labelWidth = 210
    context.font = '400 20px Arial, sans-serif'
    const wrappedValue = wrapText(context, value || '—', contentWidth - labelWidth)
    lines.push({ text: label, x: leftColumn, y, font: '400 20px Arial, sans-serif', color: '#758099' })
    wrappedValue.forEach((line, index) => {
      lines.push({
        text: line,
        x: leftColumn + labelWidth,
        y: y + index * 29,
        font: '600 20px Arial, sans-serif',
        color: '#202a44'
      })
    })
    return y + Math.max(34, wrappedValue.length * 29)
  }

  let y = 70
  y = addText('Tuklas', leftColumn, y, '700 22px Arial, sans-serif', '#000871')
  y += 14
  y = addText('ORDER RECEIPT', leftColumn, y, '700 38px Arial, sans-serif', '#202a44')
  y = addText(`Order ${order.id}`, leftColumn, y + 10, '600 22px Arial, sans-serif', '#5f6b83')
  y += 8
  y = addRule(y)

  y = addSection('ORDER DETAILS', y)
  y = addDetail('Order date', new Date(order.placedAt).toLocaleString(), y)
  y = addDetail('Payment', order.paymentMethod, y)
  if (order.paymentMethod === 'GCash') y = addDetail('Payment status', order.paymentStatus, y)
  y = addDetail('Status', order.status, y)
  y = addRule(y + 4)

  y = addSection('DELIVERY DETAILS', y)
  y = addText(order.customer.fullName, leftColumn, y, '600 20px Arial, sans-serif', '#202a44')
  y = addText(formatAddress(order.customer), leftColumn, y, '400 20px Arial, sans-serif', '#5f6b83')
  y = addText(`${order.customer.phone} · ${order.customer.email}`, leftColumn, y, '400 20px Arial, sans-serif', '#5f6b83')
  if (order.customer.deliveryNotes) {
    y = addText(`Instructions: ${order.customer.deliveryNotes}`, leftColumn, y, '400 20px Arial, sans-serif', '#5f6b83')
  }
  y = addRule(y + 4)

  y = addSection('ORDER SUMMARY', y)
  order.items.forEach(item => {
    const nameLines = wrapText(context, item.name, contentWidth - 210)
    nameLines.forEach((line, index) => {
      lines.push({
        text: line,
        x: leftColumn,
        y: y + index * 29,
        font: '600 20px Arial, sans-serif',
        color: '#202a44'
      })
    })
    lines.push({
      text: formatPrice(item.price * item.quantity),
      x: rightColumn,
      y,
      align: 'right',
      font: '700 20px Arial, sans-serif',
      color: '#202a44'
    })
    y += Math.max(32, nameLines.length * 29)
    y = addText(`${item.quantity} × ${formatPrice(item.price)}`, leftColumn, y, '400 18px Arial, sans-serif', '#758099')
    for (const variation of item.variations || []) {
      y = addText(`${variation.name}: ${variation.value}`, leftColumn + 20, y, '400 18px Arial, sans-serif', '#758099')
    }
    y += 10
  })
  y = addRule(y + 4)

  const addTotal = (label, value, emphasized = false) => {
    lines.push({
      text: label,
      x: leftColumn,
      y,
      font: `${emphasized ? '700' : '400'} 20px Arial, sans-serif`,
      color: emphasized ? '#202a44' : '#5f6b83'
    })
    lines.push({
      text: value,
      x: rightColumn,
      y,
      align: 'right',
      font: `${emphasized ? '700' : '600'} ${emphasized ? 24 : 20}px Arial, sans-serif`,
      color: emphasized ? '#000871' : '#202a44'
    })
    y += emphasized ? 42 : 34
  }

  addTotal('Subtotal', formatPrice(order.subtotal))
  if (order.discountAmount > 0) {
    addTotal(`Discount${order.discountCode ? ` (${order.discountCode})` : ''}`, `−${formatPrice(order.discountAmount)}`)
  }
  addTotal('Delivery fee', formatPrice(order.shippingFee))
  addTotal('Total due on delivery', formatPrice(order.subtotal + order.shippingFee - (order.discountAmount || 0)), true)
  y += 12
  y = addRule(y)
  addText('Thank you for supporting local.', leftColumn, y, '400 18px Arial, sans-serif', '#758099')

  canvas.width = width
  canvas.height = y + 60
  context.fillStyle = '#f4f6fb'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.shadowColor = 'rgba(24, 39, 75, 0.12)'
  context.shadowBlur = 24
  context.shadowOffsetY = 8
  context.fillStyle = '#ffffff'
  roundedRect(context, 32, 32, width - 64, canvas.height - 64, 18)
  context.shadowColor = 'transparent'
  context.shadowBlur = 0
  context.shadowOffsetY = 0

  lines.forEach(line => {
    if (line.rule) {
      context.beginPath()
      context.moveTo(line.x, line.y)
      context.lineTo(line.x + line.width, line.y)
      context.strokeStyle = '#e8ecf3'
      context.lineWidth = 1
      context.stroke()
      return
    }
    context.font = line.font
    context.fillStyle = line.color
    context.textAlign = line.align || 'left'
    if (line.align === 'right') {
      context.fillText(line.text, line.x, line.y, contentWidth / 2)
    } else {
      context.fillText(line.text, line.x, line.y)
    }
  })

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) {
        reject(new Error('The receipt image could not be created. Please try again.'))
        return
      }

      resolve(blob)
    }, 'image/jpeg', 0.94)
  }).then(blob => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `receipt-${String(order.id).replace(/[^a-zA-Z0-9_-]/g, '-')}.jpg`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
}

export default function OrderReceipt({ orderId: routeOrderId }) {
  const { orderId: paramOrderId } = useParams()
  const orderId = routeOrderId ?? paramOrderId
  const { orders, ordersLoading, ordersError, refreshOrders } = useCart()
  const order = orders.find(item => item.id === orderId)
  const [downloadDialogOpen, setDownloadDialogOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const downloadButtonRef = useRef(null)

  useEffect(() => {
    refreshOrders()
  }, [refreshOrders])

  useEffect(() => {
    if (!downloadDialogOpen) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    downloadButtonRef.current?.focus()

    const closeOnEscape = event => {
      if (event.key === 'Escape' && !downloading) setDownloadDialogOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [downloadDialogOpen, downloading])

  const confirmDownload = async () => {
    if (!order) return

    setDownloading(true)
    setDownloadError('')
    try {
      await downloadReceipt(order)
      setDownloadDialogOpen(false)
    } catch (error) {
      setDownloadError(error.message || 'The receipt image could not be downloaded. Please try again.')
    } finally {
      setDownloading(false)
    }
  }

  if (!order) {
    if (ordersLoading) return <PageLoader label="Loading your order receipt" />

    return (
      <section className="buyer-receipt-page">
        <div className="buyer-receipt-card buyer-receipt-not-found">
          <h1>Receipt not found</h1>
          <p>{ordersError || 'This order may not belong to your account.'}</p>
          <Link to="/buyer/orders">View your orders</Link>
        </div>
      </section>
    )
  }

  const total = order.subtotal + order.shippingFee

  return (
    <section className="buyer-receipt-page">
      <article className="buyer-receipt-card">
        <div className="buyer-receipt-success">
          <CheckCircle2 size={42} />
          <span>ORDER PLACED</span>
          <h1>Thank you, {order.customer.fullName}!</h1>
          <p>
            {order.paymentMethod === 'GCash' && order.paymentStatus !== 'paid'
              ? 'Your order is reserved. Complete GCash payment to let the seller process it.'
              : 'Your order has been received. Keep this receipt for your records.'}
          </p>
        </div>

        <div className="buyer-receipt-meta">
          <div><span>Order number</span><strong>{order.id}</strong></div>
          <div><span>Order date</span><strong>{new Date(order.placedAt).toLocaleString()}</strong></div>
          <div><span>Payment</span><strong>{order.paymentMethod}</strong></div>
          {order.paymentMethod === 'GCash' && <div><span>Payment status</span><strong>{order.paymentStatus}</strong></div>}
          <div><span>Status</span><strong>{order.status}</strong></div>
        </div>

        <section className="buyer-receipt-section">
          <h2>Delivery details</h2>
          <p>{order.customer.fullName}</p>
          <p>{formatAddress(order.customer)}</p>
          <p>{order.customer.phone} · {order.customer.email}</p>
          {order.customer.deliveryNotes && <p>Instructions: {order.customer.deliveryNotes}</p>}
        </section>

        <section className="buyer-receipt-section">
          <h2>Order summary</h2>
          {order.items.map(item => (
            <div className="buyer-receipt-item" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <small>{item.quantity} × {formatPrice(item.price)}</small>
                {item.variations?.map(variation => <small key={variation.name}>{variation.name}: {variation.value}</small>)}
              </div>
              <b>{formatPrice(item.price * item.quantity)}</b>
            </div>
          ))}
          <div className="buyer-checkout-total-row">
            <span>Subtotal</span><strong>{formatPrice(order.subtotal)}</strong>
          </div>
          {order.discountAmount > 0 && <div className="buyer-checkout-total-row">
            <span>Discount{order.discountCode ? ` (${order.discountName ? `${order.discountName} · ` : ''}${order.discountCode})` : ''}</span><strong>−{formatPrice(order.discountAmount)}</strong>
          </div>}
          <div className="buyer-checkout-total-row">
            <span>Delivery fee</span><strong>{formatPrice(order.shippingFee)}</strong>
          </div>
          <div className="buyer-checkout-grand-total">
            <span>{order.paymentMethod === 'GCash' ? 'GCash order total' : 'Total due on delivery'}</span><strong>{formatPrice(total - (order.discountAmount || 0))}</strong>
          </div>
        </section>

        <div className="buyer-receipt-actions">
          {order.paymentMethod === 'GCash' && order.paymentStatus !== 'paid' && order.paymentUrl && (
            <a href={order.paymentUrl}>Continue GCash payment</a>
          )}
          <Link to={`/buyer/orders/${order.id}/tracking`}>Track order</Link>
          <button type="button" onClick={() => {
            setDownloadError('')
            setDownloadDialogOpen(true)
          }}>
            <Download size={16} /> Download receipt
          </button>
          <button type="button" onClick={() => window.print()}>
            <Printer size={16} /> Print receipt
          </button>
          <Link to="/buyer/orders">Order history</Link>
          <Link to="/buyer">Continue shopping</Link>
        </div>
      </article>
      {downloadDialogOpen && (
        <div
          className="buyer-address-modal-overlay"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !downloading) setDownloadDialogOpen(false)
          }}
        >
          <section
            className="buyer-checkout-card buyer-address-modal buyer-receipt-download-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="receipt-download-title"
            aria-describedby="receipt-download-description"
            tabIndex={-1}
          >
            <button
              type="button"
              className="buyer-address-modal-close"
              onClick={() => setDownloadDialogOpen(false)}
              disabled={downloading}
              aria-label="Close download confirmation"
            >
              <X size={20} />
            </button>
            <div className="buyer-checkout-section-heading">
              <span><Download size={17} /></span>
              <div>
                <h2 id="receipt-download-title">Download receipt image?</h2>
                <p id="receipt-download-description">
                  A JPG copy of receipt {order.id} will be saved to your device. It includes your delivery address and contact details.
                </p>
              </div>
            </div>
            {downloadError && <p className="buyer-checkout-error" role="alert">{downloadError}</p>}
            <div className="buyer-address-form-actions">
              <button
                ref={downloadButtonRef}
                type="button"
                className="buyer-address-add"
                onClick={confirmDownload}
                disabled={downloading}
              >
                <Download size={16} /> {downloading ? 'Preparing JPG...' : 'Download JPG'}
              </button>
              <button
                type="button"
                className="buyer-address-cancel"
                onClick={() => setDownloadDialogOpen(false)}
                disabled={downloading}
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
