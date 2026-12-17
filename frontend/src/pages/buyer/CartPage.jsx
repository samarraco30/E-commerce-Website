import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Banknote, CreditCard, Minus, Plus, ShoppingBag, Store, Ticket } from 'lucide-react'
import ProductCard from '../../components/buyer/ProductCard'
import Alert from '../../components/common/Alert'
import { useCart } from '../../context/useCart'
import { useWishlist } from '../../context/useWishlist'
import CheckoutPage from './CheckoutPage'
import api from '../../services/api'
import { formatAddress } from '../../data/addressUtils'
import { normalizeMarketplaceProduct } from '../../utils/productImages'
import { getShippingBySeller } from '../../utils/checkoutItems'
import '../../styles/buyer/buyer-dashboard.css'
import '../../styles/buyer/buyer-cart.css'
import '../../styles/buyer/buyer-products.css'

const getCartItemKey = item => item.cartKey || `${item.id}:[]`
const formatPrice = amount => `₱${Number(amount).toLocaleString('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`
const formatVoucherAmount = amount => `₱${Number(amount).toLocaleString('en-PH', {
  maximumFractionDigits: 2
})}`
const voucherExpiry = endsAt => {
  if (!endsAt) return ''
  const date = new Date(endsAt)
  if (Number.isNaN(date.getTime())) return ''
  return `Valid until ${date.toLocaleDateString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })}`
}

export default function CartPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { items, updateQuantity, removeItems, clearCart } = useCart()
  const { productIds: wishlist, toggleProduct } = useWishlist()
  const [paymentMethod, setPaymentMethod] = useState('Cash on delivery')
  const [checkoutDetailsOpen, setCheckoutDetailsOpen] = useState(
    () => location.state?.checkoutDetailsOpen === true
  )
  const [checkoutFormOpen, setCheckoutFormOpen] = useState(
    () => location.state?.openCheckoutForm === true
  )
  const [addresses, setAddresses] = useState([])
  const [addressesLoading, setAddressesLoading] = useState(true)
  const [addressesError, setAddressesError] = useState('')
  const [selectedAddressId, setSelectedAddressId] = useState('')
  const [vouchers, setVouchers] = useState([])
  const [vouchersLoading, setVouchersLoading] = useState(true)
  const [vouchersError, setVouchersError] = useState('')
  const [voucherActionError, setVoucherActionError] = useState('')
  const [voucherActionMessage, setVoucherActionMessage] = useState('')
  const [claimingVoucherId, setClaimingVoucherId] = useState(null)
  const [voucherCodeInput, setVoucherCodeInput] = useState('')
  const [voucherApplyAttempt, setVoucherApplyAttempt] = useState(0)
  const [selectedVoucherCode, setSelectedVoucherCode] = useState('')
  const [discountValidation, setDiscountValidation] = useState(null)
  const [selectedCartKeys, setSelectedCartKeys] = useState(() => (
    Array.isArray(location.state?.selectedCartKeys)
      ? location.state.selectedCartKeys
      : items.map(getCartItemKey)
  ))
  const [recommendedProducts, setRecommendedProducts] = useState([])
  const [recommendationsLoading, setRecommendationsLoading] = useState(true)
  const [recommendationsError, setRecommendationsError] = useState('')
  const knownCartKeys = useRef(new Set(items.map(getCartItemKey)))
  const selectedKeySet = useMemo(() => new Set(selectedCartKeys), [selectedCartKeys])
  const selectedItems = useMemo(
    () => items.filter(item => selectedKeySet.has(getCartItemKey(item))),
    [items, selectedKeySet]
  )
  const selectedSubtotal = selectedItems.reduce(
    (total, item) => total + item.price * item.quantity,
    0
  )
  const discountItems = useMemo(() => selectedItems.map(item => ({
    id: item.id,
    quantity: item.quantity,
    variations: item.selectedVariations || []
  })), [selectedItems])
  const claimedVouchers = vouchers.filter(voucher => voucher.claimed)
  const discountValidationKey = JSON.stringify([
    selectedVoucherCode,
    discountItems,
    claimedVouchers.map(voucher => voucher.id),
    voucherApplyAttempt
  ])
  const currentDiscountValidation = discountValidation?.key === discountValidationKey
    ? discountValidation
    : null
  const appliedDiscount = currentDiscountValidation?.discount ?? null
  const discountError = currentDiscountValidation?.error ?? ''
  const checkingDiscount = selectedItems.length > 0 && !currentDiscountValidation
  const discountAmount = Number(appliedDiscount?.discountAmount || 0)
  const shippingFee = [...getShippingBySeller(selectedItems).values()]
    .reduce((total, fee) => total + fee, 0)
  const shopGroups = [...items.reduce((groups, item) => {
    const shopKey = item.sellerId == null
      ? `seller:${item.seller || 'local-seller'}`
      : `seller:${item.sellerId}`
    const group = groups.get(shopKey) || {
      id: shopKey,
      name: item.seller || 'Local seller',
      items: []
    }
    group.items.push(item)
    groups.set(shopKey, group)
    return groups
  }, new Map()).values()]
  const allItemsSelected = items.length > 0 && selectedItems.length === items.length
  const anyItemsSelected = selectedItems.length > 0
  const availableRecommendations = recommendedProducts
    .filter(product => !items.some(item => String(item.id) === String(product.id)))
    .slice(0, 5)

  useEffect(() => {
    const currentKeys = items.map(getCartItemKey)
    const currentKeySet = new Set(currentKeys)
    const newKeys = currentKeys.filter(key => !knownCartKeys.current.has(key))
    knownCartKeys.current = currentKeySet
    setSelectedCartKeys(selected => {
      const next = selected.filter(key => currentKeySet.has(key))
      return [...new Set([...next, ...newKeys])]
    })
  }, [items])

  useEffect(() => {
    let active = true
    api.get('/addresses')
      .then(({ data }) => {
        if (!active) return
        const validAddresses = data.data.filter(address => (
          address.country === 'Philippines' &&
          address.regionCode &&
          address.cityMunicipalityCode &&
          address.barangayCode
        ))
        setAddresses(validAddresses)
        const defaultAddress = validAddresses.find(address => address.isDefault)
        setSelectedAddressId(defaultAddress ? String(defaultAddress.id) : '')
      })
      .catch(requestError => {
        if (active) {
          setAddressesError(
            requestError.response?.data?.message ||
            'Saved delivery addresses could not be loaded.'
          )
        }
      })
      .finally(() => {
        if (active) setAddressesLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    api.get('/buyer/vouchers')
      .then(({ data }) => {
        if (active) setVouchers(data.data)
      })
      .catch(requestError => {
        if (active) {
          setVouchersError(
            requestError.response?.data?.message ||
            'Available vouchers could not be loaded.'
          )
        }
      })
      .finally(() => {
        if (active) setVouchersLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    if (selectedItems.length === 0) return undefined

    api.post('/orders/discount', {
      ...(selectedVoucherCode ? { code: selectedVoucherCode } : {}),
      items: discountItems
    })
      .then(({ data }) => {
        if (!active) return
        setDiscountValidation({
          key: discountValidationKey,
          discount: data.data,
          error: selectedVoucherCode && !data.data
            ? 'This voucher cannot be applied to the selected products.'
            : ''
        })
      })
      .catch(requestError => {
        if (active) {
          setDiscountValidation({
            key: discountValidationKey,
            discount: null,
            error: requestError.response?.data?.message ||
              'Discounts could not be checked. They will be checked again at checkout.'
          })
        }
      })

    return () => {
      active = false
    }
  }, [discountItems, discountValidationKey, selectedItems.length, selectedVoucherCode])

  useEffect(() => {
    let active = true
    api.get('/marketplace/products')
      .then(({ data }) => {
        if (active) setRecommendedProducts(data.data.map(normalizeMarketplaceProduct))
      })
      .catch(requestError => {
        if (active) {
          setRecommendationsError(
            requestError.response?.data?.message ||
            'Recommended products could not be loaded. Please try again later.'
          )
        }
      })
      .finally(() => {
        if (active) setRecommendationsLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  const toggleProductSelection = cartKey => {
    setSelectedCartKeys(current => current.includes(cartKey)
      ? current.filter(key => key !== cartKey)
      : [...current, cartKey])
  }

  const toggleShopSelection = shop => {
    const shopKeys = shop.items.map(getCartItemKey)
    const isShopSelected = shopKeys.every(key => selectedKeySet.has(key))
    setSelectedCartKeys(current => {
      const next = new Set(current)
      shopKeys.forEach(key => {
        if (isShopSelected) next.delete(key)
        else next.add(key)
      })
      return [...next]
    })
  }

  const removeSelectedItems = () => {
    const keysToRemove = selectedItems.map(getCartItemKey)
    removeItems(keysToRemove)
    setSelectedCartKeys(current => current.filter(key => !keysToRemove.includes(key)))
    if (keysToRemove.length === items.length) {
      setCheckoutDetailsOpen(false)
      setCheckoutFormOpen(false)
    }
  }

  const handleClearCart = () => {
    clearCart()
    setCheckoutDetailsOpen(false)
    setCheckoutFormOpen(false)
  }

  const toggleAllSelection = () => {
    setSelectedCartKeys(allItemsSelected ? [] : items.map(getCartItemKey))
  }

  const applyVoucherCode = event => {
    event.preventDefault()
    const code = voucherCodeInput.trim().toUpperCase()
    setVoucherActionError('')
    setVoucherActionMessage('')
    setVoucherCodeInput(code)
    setSelectedVoucherCode(code)
    setVoucherApplyAttempt(current => current + 1)
  }

  const claimVoucher = async voucher => {
    if (voucher.claimed || claimingVoucherId != null) return
    setClaimingVoucherId(voucher.id)
    setVoucherActionError('')
    setVoucherActionMessage('')
    try {
      await api.post(`/buyer/vouchers/${voucher.id}/claim`)
      setVouchers(current => current.map(item => (
        item.id === voucher.id ? { ...item, claimed: true } : item
      )))
      setVoucherActionMessage(`${voucher.name || voucher.code} claimed.`)
    } catch (requestError) {
      setVoucherActionError(
        requestError.response?.data?.message || 'This voucher could not be claimed. Please try again.'
      )
    } finally {
      setClaimingVoucherId(null)
    }
  }

  const handleAddressChange = event => {
    if (event.target.value === 'add-new-address') {
      navigate('/buyer/addresses', { state: { returnToCartCheckout: true } })
      return
    }

    setSelectedAddressId(event.target.value)
  }

  return (
    <section className={`buyer-cart-page${checkoutDetailsOpen ? ' is-checkout-details' : ''}`}>
      <header className="buyer-cart-heading">
        <div>
          <h1>{checkoutDetailsOpen ? 'Checkout' : 'Your Shopping Cart'}</h1>
          <p>
            {checkoutDetailsOpen
              ? 'Review your selected items, delivery location, vouchers, payment, and order details.'
              : 'Select the products you want to purchase.'}
          </p>
        </div>
        <span className="buyer-cart-item-count">
          {items.length} {items.length === 1 ? 'item' : 'items'}
        </span>
      </header>

      <div className={`buyer-cart-layout${items.length === 0 ? ' is-empty' : ''}${items.length > 0 && !checkoutDetailsOpen ? ' is-selection-only' : ''}`}>
        {items.length === 0 ? (
          <div className="buyer-cart-empty">
            <span className="buyer-cart-empty-icon"><ShoppingBag size={30} /></span>
            <h2>Your cart is empty</h2>
            <p>You haven’t added any products yet. Explore the marketplace and find something you love.</p>
            <Link to="/buyer/products" className="buyer-cart-primary">
              Browse products
            </Link>
          </div>
        ) : (
          <div className="buyer-cart-items">
            {checkoutDetailsOpen && (
              <button
                type="button"
                className="buyer-cart-step-back"
                onClick={() => setCheckoutDetailsOpen(false)}
              >
                Back to cart
              </button>
            )}
            <div className="buyer-cart-list-heading">
              <label className="buyer-cart-select-all">
                <input
                  type="checkbox"
                  checked={allItemsSelected}
                  ref={checkbox => {
                    if (checkbox) checkbox.indeterminate = anyItemsSelected && !allItemsSelected
                  }}
                  onChange={toggleAllSelection}
                  aria-label="Select all products in your cart"
                />
                <strong>{selectedItems.length} of {items.length} selected</strong>
              </label>
              <div className="buyer-cart-list-actions">
                <button
                  type="button"
                  onClick={removeSelectedItems}
                  disabled={!anyItemsSelected}
                >
                  Remove selected
                </button>
                <button type="button" onClick={handleClearCart}>Clear cart</button>
              </div>
            </div>

            {shopGroups.map(shop => {
              const shopSelectedCount = shop.items.filter(item => (
                selectedKeySet.has(getCartItemKey(item))
              )).length
              const allShopItemsSelected = shopSelectedCount === shop.items.length
              const someShopItemsSelected = shopSelectedCount > 0 && !allShopItemsSelected

              return (
                <section className="buyer-cart-shop" key={shop.id}>
                  <header className="buyer-cart-shop-heading">
                    <label>
                      <input
                        type="checkbox"
                        checked={allShopItemsSelected}
                        ref={checkbox => {
                          if (checkbox) checkbox.indeterminate = someShopItemsSelected
                        }}
                        onChange={() => toggleShopSelection(shop)}
                        aria-label={`Select all products from ${shop.name}`}
                      />
                      <Store size={17} aria-hidden="true" />
                      <strong>{shop.name}</strong>
                    </label>
                  </header>

                  {shop.items.map(item => {
                    const cartKey = getCartItemKey(item)
                    const isSelected = selectedKeySet.has(cartKey)

                    return (
                      <article
                        className={`buyer-cart-item${isSelected ? '' : ' is-unselected'}`}
                        key={cartKey}
                      >
                        <label className="buyer-cart-item-select">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleProductSelection(cartKey)}
                            aria-label={`Select ${item.name}`}
                          />
                        </label>
                        <img src={item.image} alt={item.name} />

                        <div className="buyer-cart-item-details">
                          <span>{item.category}</span>
                          <h2>{item.name}</h2>
                          {item.selectedVariations?.map(variation => <small key={variation.name}>{variation.name}: {variation.value}</small>)}
                          <strong>₱{item.price.toLocaleString('en-PH')}</strong>
                        </div>

                        <div className="buyer-cart-item-actions">
                          <div className="buyer-cart-quantity" aria-label={`Quantity for ${item.name}`}>
                            <button
                              type="button"
                              onClick={() => updateQuantity(cartKey, item.quantity - 1)}
                              disabled={item.quantity <= (item.minOrder || 1)}
                              aria-label="Decrease quantity"
                            >
                              <Minus size={15} />
                            </button>
                            <span>{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(cartKey, item.quantity + 1)}
                              disabled={item.quantity >= Math.min(item.stock, item.maxOrder || item.stock)}
                              aria-label="Increase quantity"
                            >
                              <Plus size={15} />
                            </button>
                          </div>
                          <strong className="buyer-cart-line-total">
                            ₱{(item.price * item.quantity).toLocaleString('en-PH')}
                          </strong>
                        </div>
                      </article>
                    )
                  })}
                </section>
              )
            })}

            <Link to="/buyer/products" className="buyer-cart-continue">
              Continue shopping
            </Link>

            {checkoutDetailsOpen && (
              <section className="buyer-cart-payment" aria-labelledby="buyer-cart-payment-title">
                <h2 id="buyer-cart-payment-title">Payment method</h2>
                <p>This payment method will be included in your order review.</p>
                <label className={`buyer-cart-payment-option${paymentMethod === 'Cash on delivery' ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="cart-payment-method"
                    value="Cash on delivery"
                    checked={paymentMethod === 'Cash on delivery'}
                    onChange={() => setPaymentMethod('Cash on delivery')}
                  />
                  <Banknote size={17} aria-hidden="true" />
                  <span>
                    <strong>Cash on delivery</strong>
                    <small>Pay when your order arrives.</small>
                  </span>
                </label>
                <label className={`buyer-cart-payment-option${paymentMethod === 'GCash' ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="cart-payment-method"
                    value="GCash"
                    checked={paymentMethod === 'GCash'}
                    onChange={() => setPaymentMethod('GCash')}
                  />
                  <CreditCard size={17} aria-hidden="true" />
                  <span>
                    <strong>GCash</strong>
                    <small>Continue to secure online payment.</small>
                  </span>
                </label>
              </section>
            )}
            {!checkoutDetailsOpen && (
              <button
                type="button"
                className="buyer-cart-checkout"
                onClick={() => {
                  setCheckoutDetailsOpen(true)
                  setCheckoutFormOpen(true)
                }}
                disabled={!anyItemsSelected}
              >
                Proceed to Checkout <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {items.length > 0 && checkoutDetailsOpen && (
          <aside className="buyer-cart-summary" aria-label="Order summary">
            <h2>Order Summary</h2>
            <div className="buyer-cart-summary-control">
              <label htmlFor="buyer-cart-address">Location</label>
              <select
                id="buyer-cart-address"
                value={selectedAddressId}
                onChange={handleAddressChange}
                disabled={addressesLoading}
              >
                <option value="">
                  {addressesLoading ? 'Loading addresses...' : 'Add your delivery address'}
                </option>
                {addresses.map(address => (
                  <option key={address.id} value={String(address.id)}>
                    {address.label || 'Delivery address'} · {formatAddress(address)}
                  </option>
                ))}
                <option value="add-new-address">Add a new address</option>
              </select>
              {addressesError && <small className="buyer-cart-summary-error" role="alert">{addressesError}</small>}
              {!addressesLoading && !addressesError && addresses.length === 0 && (
                <Link to="/buyer/addresses" className="buyer-cart-summary-link">
                  Add a delivery address
                </Link>
              )}
            </div>
            <section className="buyer-cart-voucher-section" aria-labelledby="buyer-cart-voucher-title">
              <h3 id="buyer-cart-voucher-title">Vouchers &amp; discounts</h3>
              <form className="buyer-cart-voucher-entry" onSubmit={applyVoucherCode}>
                <label className="buyer-cart-voucher-code">
                  <Ticket size={17} aria-hidden="true" />
                  <input
                    type="text"
                    value={voucherCodeInput}
                    onChange={event => {
                      setVoucherCodeInput(event.target.value)
                      setVoucherActionError('')
                      setVoucherActionMessage('')
                    }}
                    placeholder="Enter voucher code"
                    aria-label="Enter voucher code"
                  />
                </label>
                <button type="submit">Apply</button>
              </form>

              <h4>Available Vouchers</h4>
              {vouchersError && <small className="buyer-cart-summary-error" role="alert">{vouchersError}</small>}
              {voucherActionError && <small className="buyer-cart-summary-error" role="alert">{voucherActionError}</small>}
              {voucherActionMessage && <small className="buyer-cart-summary-note" role="status">{voucherActionMessage}</small>}
              {vouchersLoading ? (
                <small className="buyer-cart-summary-note">Loading vouchers...</small>
              ) : vouchers.length ? (
                <div className="buyer-cart-voucher-list">
                  {vouchers.map(voucher => {
                    const offer = voucher.type === 'percentage'
                      ? `${Number(voucher.percentage)}%`
                      : formatVoucherAmount(voucher.amount)
                    const minimumSpend = Number(voucher.minimumSpend || 0)
                    const expiry = voucherExpiry(voucher.endsAt)

                    return (
                      <article className="buyer-cart-voucher-card" key={voucher.id}>
                        <div className="buyer-cart-voucher-offer">
                          <strong>{offer}</strong>
                          <span>OFF</span>
                        </div>
                        <div className="buyer-cart-voucher-details">
                          <strong>{voucher.name || voucher.code}</strong>
                          <span>
                            {minimumSpend > 0
                              ? `Min. spend ${formatVoucherAmount(minimumSpend)}`
                              : voucher.shop}
                          </span>
                          <small>{voucher.code}{expiry ? ` · ${expiry}` : ''}</small>
                        </div>
                        <button
                          type="button"
                          onClick={() => claimVoucher(voucher)}
                          disabled={voucher.claimed || claimingVoucherId != null}
                        >
                          {claimingVoucherId === voucher.id ? '...' : voucher.claimed ? 'Claimed' : 'Claim'}
                        </button>
                      </article>
                    )
                  })}
                </div>
              ) : (
                !vouchersError && <small className="buyer-cart-summary-note">No vouchers are available right now.</small>
              )}
              {checkingDiscount && <small className="buyer-cart-summary-note">Checking discounts...</small>}
              {discountError && <small className="buyer-cart-summary-error" role="alert">{discountError}</small>}
              {appliedDiscount && (
                <small className="buyer-cart-summary-note">
                  Applied: {appliedDiscount.name || appliedDiscount.code}
                </small>
              )}
            </section>
            <div className="buyer-cart-summary-row">
              <span>Subtotal ({selectedItems.length} {selectedItems.length === 1 ? 'item' : 'items'})</span>
              <strong>{formatPrice(selectedSubtotal)}</strong>
            </div>
            <div className="buyer-cart-summary-row">
              <span>Shipping fee</span>
              <strong>{formatPrice(shippingFee)}</strong>
            </div>
            <div className="buyer-cart-summary-row buyer-cart-discount-row">
              <span>Discount</span>
              <strong>−{formatPrice(discountAmount)}</strong>
            </div>
            <div className="buyer-cart-grand-total buyer-cart-summary-row">
              <span>Total</span>
              <strong>{formatPrice(Math.max(0, selectedSubtotal + shippingFee - discountAmount))}</strong>
            </div>
            {!checkoutFormOpen && (
              <button
                type="button"
                onClick={() => setCheckoutFormOpen(true)}
                disabled={!anyItemsSelected}
                className="buyer-cart-checkout"
              >
                Continue to Order Details <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </aside>
        )}
      </div>

      {checkoutFormOpen && selectedItems.length > 0 && (
        <div className="buyer-cart-checkout-form">
          <CheckoutPage
            checkoutItems={selectedItems}
            selectedAddressId={selectedAddressId}
            paymentMethod={paymentMethod}
            discountCode={selectedVoucherCode || null}
            embeddedInCart
            onBackToCart={() => setCheckoutFormOpen(false)}
          />
        </div>
      )}

      {!checkoutDetailsOpen && (
        <section className="buyer-cart-recommendations" aria-labelledby="buyer-cart-recommendations-title">
          <div className="buyer-cart-recommendations-heading">
            <div>
              <span className="buyer-eyebrow">DISCOVER MORE LOCAL FINDS</span>
              <h2 id="buyer-cart-recommendations-title">You May Also Like</h2>
            </div>
            <Link to="/buyer/products">View all products</Link>
          </div>
          {recommendationsError ? (
            <Alert type="error" title="Unable to load recommendations">
              {recommendationsError}
            </Alert>
          ) : recommendationsLoading ? (
            <p className="buyer-cart-recommendations-status">Finding local favorites...</p>
          ) : availableRecommendations.length ? (
            <div className="buyer-product-grid buyer-cart-product-grid">
              {availableRecommendations.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                  wishlist={wishlist}
                  onToggleWishlist={toggleProduct}
                  onQuickView={() => navigate(`/buyer/products/${product.id}`)}
                />
              ))}
            </div>
          ) : (
            <p className="buyer-cart-recommendations-status">No recommended products are available right now.</p>
          )}
        </section>
      )}
    </section>
  )
}
