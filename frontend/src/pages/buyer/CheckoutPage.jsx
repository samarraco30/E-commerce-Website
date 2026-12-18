import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ArrowRight, Check, LockKeyhole, MapPin, PackageCheck, X } from 'lucide-react'
import api from '../../services/api'
import { useCart } from '../../context/useCart'
import { useToast } from '../../context/ToastContext'
import { clearAuthSession } from '../../utils/auth'
import Alert from '../../components/common/Alert'
import Modal from '../../components/common/Modal'
import { useNavigationProtection } from '../../context/useNavigationProtection'
import PhilippineLocationFields from '../../components/buyer/PhilippineLocationFields'
import {
  addressToCheckoutDetails,
  formatAddress
} from '../../data/addressUtils'
import { getShippingBySeller } from '../../utils/checkoutItems'
import { getAuthUser } from '../../utils/auth'
import '../../styles/buyer/buyer-checkout.css'

const initialDetails = {
  fullName: '',
  email: '',
  phone: '',
  address: '',
  houseNumber: '',
  street: '',
  buildingSubdivision: '',
  barangay: '',
  city: '',
  province: '',
  postalCode: '',
  regionCode: '',
  region: '',
  provinceCode: '',
  cityMunicipalityCode: '',
  submunicipalityCode: '',
  submunicipality: '',
  barangayCode: '',
  independentCitySelected: false,
  country: 'Philippines',
  deliveryNotes: '',
  latitude: '',
  longitude: '',
  locationAccuracy: '',
  locationConfirmed: false
}

const initialNewAddress = {
  label: 'Home',
  fullName: '',
  email: '',
  phone: '',
  address: '',
  houseNumber: '',
  street: '',
  buildingSubdivision: '',
  barangay: '',
  city: '',
  province: '',
  postalCode: '',
  regionCode: '',
  region: '',
  provinceCode: '',
  cityMunicipalityCode: '',
  submunicipalityCode: '',
  submunicipality: '',
  barangayCode: '',
  independentCitySelected: false,
  country: 'Philippines',
  deliveryNotes: '',
  latitude: '',
  longitude: '',
  locationAccuracy: '',
  locationConfirmed: false
}

const formatPrice = amount => `₱${amount.toLocaleString('en-PH')}`
const hasLocationPin = address => address.latitude !== '' &&
  address.latitude !== null &&
  address.latitude !== undefined &&
  address.longitude !== '' &&
  address.longitude !== null &&
  address.longitude !== undefined &&
  Number.isFinite(Number(address.latitude)) &&
  Number.isFinite(Number(address.longitude))
const discountDescription = discount => {
  if (discount.type === 'fixed_amount') return `${formatPrice(discount.amount)} off`
  if (discount.type === 'minimum_spend') return `${formatPrice(discount.amount)} off with a ${formatPrice(discount.minimumSpend)} minimum spend`
  return `${discount.percentage}% discount`
}
const createIdempotencyKey = () => {
  const bytes = new Uint8Array(16)
  window.crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export default function CheckoutPage({
  checkoutItems,
  selectedAddressId: requestedAddressId,
  paymentMethod: requestedPaymentMethod,
  discountCode: requestedDiscountCode,
  onBackToCart,
  embeddedInCart = false
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const accountUser = getAuthUser()
  const formRef = useRef(null)
  const idempotencyKeyRef = useRef(null)
  const addressModalRef = useRef(null)
  const { removeItems, refreshOrders } = useCart()
  const { success: toastSuccess } = useToast()
  const items = checkoutItems
  const idempotencyStorageKey = `tuklas.checkout.idempotency:${accountUser?.id || 'account'}:${JSON.stringify(
    items.map(item => [item.id, item.quantity, item.selectedVariations || []])
  )}`
  const checkoutDraftStorageKey = `${idempotencyStorageKey}:draft`
  const [restoredDraft] = useState(() => {
    try {
      const savedDraft = JSON.parse(window.sessionStorage.getItem(checkoutDraftStorageKey) || 'null')
      if (
        !savedDraft ||
        typeof savedDraft !== 'object' ||
        !savedDraft.details ||
        typeof savedDraft.details !== 'object'
      ) return null
      return savedDraft
    } catch (storageError) {
      console.error('Could not restore checkout details.', storageError)
      return null
    }
  })
  const getIdempotencyKey = () => {
    if (idempotencyKeyRef.current?.storageKey === idempotencyStorageKey) {
      return idempotencyKeyRef.current.key
    }
    let key
    try {
      key = window.sessionStorage.getItem(idempotencyStorageKey)
    } catch (storageError) {
      console.error('Could not restore the checkout request key.', storageError)
    }
    key = key || createIdempotencyKey()
    idempotencyKeyRef.current = { key, storageKey: idempotencyStorageKey }
    try {
      window.sessionStorage.setItem(idempotencyStorageKey, key)
    } catch (storageError) {
      console.error('Could not persist the checkout request key.', storageError)
    }
    return key
  }
  const rotateIdempotencyKey = () => {
    const key = createIdempotencyKey()
    idempotencyKeyRef.current = { key, storageKey: idempotencyStorageKey }
    try {
      window.sessionStorage.setItem(idempotencyStorageKey, key)
    } catch (storageError) {
      console.error('Could not rotate the failed checkout request key.', storageError)
    }
  }
  const subtotal = items.reduce((total, item) => total + Number(item.price) * Number(item.quantity), 0)
  const [step, setStep] = useState(() => (
    Number.isInteger(restoredDraft?.step) && restoredDraft.step >= 1 && restoredDraft.step <= 3
      ? restoredDraft.step
      : 1
  ))
  const [savedAddresses, setSavedAddresses] = useState([])
  const [selectedAddressId, setSelectedAddressId] = useState(
    () => restoredDraft?.selectedAddressId
      ? String(restoredDraft.selectedAddressId)
      : requestedAddressId ? String(requestedAddressId) : ''
  )
  const [details, setDetails] = useState(() => ({
    ...initialDetails,
    fullName: accountUser?.name || '',
    email: accountUser?.email || '',
    phone: accountUser?.phone || '',
    ...restoredDraft?.details
  }))
  const [showAddressModal, setShowAddressModal] = useState(
    () => restoredDraft?.showAddressModal === true
  )
  const [newAddress, setNewAddress] = useState(() => ({
    ...initialNewAddress,
    ...restoredDraft?.newAddress
  }))
  const [addressError, setAddressError] = useState('')
  const [contactErrors, setContactErrors] = useState({})
  const [addressSelectionError, setAddressSelectionError] = useState('')
  const [savingAddress, setSavingAddress] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [checkoutDirty, setCheckoutDirty] = useState(() => Boolean(restoredDraft))
  const [showExitConfirmation, setShowExitConfirmation] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState(
    () => restoredDraft?.paymentMethod || requestedPaymentMethod || 'Cash on delivery'
  )
  const [discountCode, setDiscountCode] = useState(
    () => restoredDraft?.discountCode || requestedDiscountCode || ''
  )
  const [manualDiscountCode, setManualDiscountCode] = useState(
    () => restoredDraft?.manualDiscountCode || requestedDiscountCode || null
  )
  const clearNavigationProtection = useNavigationProtection(checkoutDirty || submitting, {
    title: 'Leave Checkout?',
    message: 'Your checkout details have not been submitted. Leaving now may discard the information you entered.',
    stayLabel: 'Continue Checkout',
    leaveLabel: 'Leave Checkout',
    leaveDisabled: submitting
  })
  const [discountValidation, setDiscountValidation] = useState(null)
  const activePaymentMethod = embeddedInCart
    ? requestedPaymentMethod || paymentMethod
    : paymentMethod
  const activeAddressId = embeddedInCart
    ? requestedAddressId ? String(requestedAddressId) : selectedAddressId
    : selectedAddressId
  const activeManualDiscountCode = embeddedInCart
    ? requestedDiscountCode || null
    : manualDiscountCode
  const discountItems = useMemo(() => items.map(item => ({
    id: item.id,
    quantity: item.quantity,
    variations: item.selectedVariations || []
  })), [items])
  const discountValidationKey = JSON.stringify([activeManualDiscountCode, discountItems])
  const currentDiscountValidation = discountValidation?.key === discountValidationKey ? discountValidation : null
  const appliedDiscount = currentDiscountValidation?.discount ?? null
  const discountError = currentDiscountValidation?.error ?? ''
  const checkingDiscount = items.length > 0 && !currentDiscountValidation
  const shippingBySeller = getShippingBySeller(items)
  const shippingFee = [...shippingBySeller.values()].reduce((total, fee) => total + fee, 0)
  const steps = [
    { number: 1, title: 'Contact' },
    { number: 2, title: 'Delivery' },
    { number: 3, title: 'Review & pay' }
  ]

  useEffect(() => {
    if (!checkoutDirty) return
    try {
      window.sessionStorage.setItem(checkoutDraftStorageKey, JSON.stringify({
        step,
        selectedAddressId,
        details,
        showAddressModal,
        newAddress,
        paymentMethod,
        discountCode,
        manualDiscountCode
      }))
    } catch (storageError) {
      console.error('Could not save checkout details for this browser session.', storageError)
    }
  }, [
    checkoutDirty,
    checkoutDraftStorageKey,
    details,
    discountCode,
    manualDiscountCode,
    newAddress,
    paymentMethod,
    selectedAddressId,
    showAddressModal,
    step
  ])

  useEffect(() => {
    let active = true
    if (!items.length) return undefined

    api.post('/orders/discount', {
      ...(activeManualDiscountCode ? { code: activeManualDiscountCode } : {}),
      items: discountItems
    })
      .then(({ data }) => {
        if (!active) return
        setDiscountValidation({
          key: discountValidationKey,
          discount: data.data,
          error: activeManualDiscountCode && !data.data ? 'This voucher cannot be applied to your cart.' : ''
        })
      })
      .catch(requestError => {
        if (active) {
          setDiscountValidation({
            key: discountValidationKey,
            discount: null,
            error: activeManualDiscountCode
              ? requestError.response?.data?.message || 'This discount code cannot be applied.'
              : requestError.response?.data?.message || 'We could not check claimed vouchers.'
          })
        }
      })

    return () => {
      active = false
    }
  }, [activeManualDiscountCode, discountItems, items.length, discountValidationKey])

  useEffect(() => {
    let active = true
    api.get('/user')
      .then(({ data }) => {
        if (!active) return
        setDetails(current => ({
          ...current,
          fullName: data.name || current.fullName,
          email: data.email || current.email,
          phone: data.phone || current.phone
        }))
      })
      .catch(requestError => {
        if (active && requestError.response?.status !== 401) {
          setError(requestError.response?.data?.message || 'We could not load your account contact details. Please check them before continuing.')
        }
      })

    api.get('/addresses')
      .then(({ data }) => {
        if (!active) return
        const addresses = data.data.filter(address => (
          address.country === 'Philippines'
          && address.regionCode
          && address.cityMunicipalityCode
          && address.barangayCode
        ))
        setSavedAddresses(addresses)
        const selectedAddress = addresses.find(address => (
          String(address.id) === String(requestedAddressId)
        ))
        const defaultAddress = selectedAddress || addresses.find(address => address.isDefault)
        if (defaultAddress) {
          setSelectedAddressId(String(defaultAddress.id))
          setDetails(current => {
            const addressDetails = addressToCheckoutDetails(defaultAddress)
            return {
              ...current,
              ...addressDetails,
              fullName: current.fullName || addressDetails.fullName,
              email: current.email || addressDetails.email,
              phone: current.phone || addressDetails.phone
            }
          })
        }
      })
      .catch(requestError => {
        if (active) {
          setError(
            requestError.response?.data?.message ||
            'We could not load your saved addresses. You can still enter a new one.'
          )
        }
      })

    return () => {
      active = false
    }
  }, [requestedAddressId])

  useEffect(() => {
    if (!showAddressModal) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    addressModalRef.current?.focus()

    const closeOnEscape = event => {
      if (event.key === 'Escape' && !savingAddress) {
        setShowAddressModal(false)
      }
    }
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [showAddressModal, savingAddress])

  const handleChange = event => {
    setCheckoutDirty(true)
    setContactErrors(current => ({ ...current, [event.target.name]: '' }))
    setAddressSelectionError('')
    if (event.target.name === 'barangay') {
      setSelectedAddressId('')
    } else if ([
      'fullName',
      'email',
      'phone',
      'address',
      'barangay',
      'city',
      'province',
      'postalCode',
      'deliveryNotes'
    ].includes(event.target.name)) {
      setSelectedAddressId('')
    }
    setDetails(current => ({
      ...current,
      [event.target.name]: event.target.name === 'phone'
        ? event.target.value.replace(/\D/g, '').slice(0, 11)
        : event.target.value
    }))
  }

  const handleAddressSelect = event => {
    setCheckoutDirty(true)
    setAddressSelectionError('')
    if (event.target.value === 'add-new-address') {
      setNewAddress({
        ...initialNewAddress,
        fullName: details.fullName,
        email: details.email,
        phone: details.phone
      })
      setAddressError('')
      setShowAddressModal(true)
      return
    }

    const address = savedAddresses.find(
      item => String(item.id) === event.target.value
    )
    setSelectedAddressId(address?.id || '')
    if (address) {
      setDetails(current => {
        const addressDetails = addressToCheckoutDetails(address)
        return {
          ...current,
          ...addressDetails,
          fullName: current.fullName || addressDetails.fullName,
          email: current.email || addressDetails.email,
          phone: current.phone || addressDetails.phone
        }
      })
    }
  }

  const handleNewAddressChange = event => {
    const name = event.target.name
    setNewAddress(current => ({
      ...current,
      [name]: name === 'phone'
        ? event.target.value.replace(/\D/g, '').slice(0, 11)
        : event.target.value
    }))
    setAddressError('')
  }

  const handleNewLocationChange = useCallback(updater => {
    setNewAddress(current => typeof updater === 'function' ? updater(current) : { ...current, ...updater })
    setAddressError('')
  }, [])

  const handleNewAddressSubmit = async event => {
    event.preventDefault()
    setAddressError('')
    if (!hasLocationPin(newAddress) || !newAddress.locationConfirmed) {
      setAddressError('Confirm the delivery pin on the map before saving this address.')
      return
    }
    setSavingAddress(true)

    try {
      const { data } = await api.post('/addresses', {
        ...newAddress,
        label: newAddress.label.trim(),
        fullName: newAddress.fullName.trim(),
        email: newAddress.email.trim(),
        phone: newAddress.phone.trim(),
        address: newAddress.address.trim(),
        houseNumber: newAddress.houseNumber.trim(),
        street: newAddress.street.trim(),
        buildingSubdivision: newAddress.buildingSubdivision.trim(),
        barangay: newAddress.barangay.trim(),
        city: newAddress.city.trim(),
        province: newAddress.province.trim(),
        postalCode: newAddress.postalCode.trim(),
        regionCode: newAddress.regionCode,
        provinceCode: newAddress.provinceCode,
        cityMunicipalityCode: newAddress.cityMunicipalityCode,
        barangayCode: newAddress.barangayCode,
        region: newAddress.region,
        country: newAddress.country.trim(),
        deliveryNotes: newAddress.deliveryNotes.trim(),
        latitude: newAddress.latitude,
        longitude: newAddress.longitude,
        locationAccuracy: newAddress.locationAccuracy,
        locationConfirmed: newAddress.locationConfirmed
      })

      setSavedAddresses(current => [...current, data.data])
      setSelectedAddressId(String(data.data.id))
      setDetails(current => ({
        ...current,
        ...addressToCheckoutDetails(data.data),
        fullName: current.fullName || data.data.fullName,
        email: current.email || data.data.email,
        phone: current.phone || data.data.phone
      }))
      setShowAddressModal(false)
      setAddressError('')
    } catch (requestError) {
      if (requestError.response?.status === 401) {
        clearAuthSession()
        setAddressError('Your sign-in has expired. Please sign in again to save this address.')
      } else {
        setAddressError(
          requestError.response?.data?.message ||
          'We could not save this address. Please check the details and try again.'
        )
      }
    } finally {
      setSavingAddress(false)
    }
  }

  const handleNext = () => {
    if (
      step === 2 &&
      embeddedInCart &&
      requestedAddressId &&
      String(requestedAddressId) !== String(selectedAddressId)
    ) {
      setAddressSelectionError('Your selected delivery address is updating. Please try again in a moment.')
      return
    }
    if (step === 2 && !activeAddressId) {
      setAddressSelectionError('Choose a saved address or add a new one to continue.')
      return
    }
    if (step === 2 && (!hasLocationPin(details) || !details.locationConfirmed)) {
      setAddressSelectionError('Confirm the delivery pin for this address in My addresses before continuing to checkout.')
      return
    }
    if (step === 1) {
      const errors = {}
      if (!details.fullName.trim()) errors.fullName = 'Enter your full name.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) {
        errors.email = 'Enter a valid email address.'
      }
      if (!/^\d{11}$/.test(details.phone.trim())) {
        errors.phone = 'Enter a valid 11-digit phone number.'
      }
      setContactErrors(errors)
      if (Object.keys(errors).length > 0) return
    }
    if (step < steps.length && !formRef.current?.reportValidity()) return
    setError('')
    setCheckoutDirty(true)
    setStep(current => Math.min(current + 1, steps.length))
  }

  const handleBack = () => {
    setError('')
    setContactErrors({})
    setAddressSelectionError('')
    setStep(current => Math.max(current - 1, 1))
  }

  const applyDiscount = () => {
    if (!discountCode.trim()) return
    setCheckoutDirty(true)
    setManualDiscountCode(discountCode.trim())
  }

  const handleBackToCart = () => {
    if (checkoutDirty) {
      setShowExitConfirmation(true)
      return
    }
    onBackToCart()
  }

  const confirmExitCheckout = () => {
    setShowExitConfirmation(false)
    setCheckoutDirty(false)
    clearNavigationProtection()
    onBackToCart()
  }

  const handleSubmit = async event => {
    event.preventDefault()
    if (step !== steps.length || submitting) return
    setError('')
    setSubmitting(true)

    try {
      const idempotencyKey = getIdempotencyKey()
      const customer = {
        ...details,
        fullName: details.fullName.trim(),
        email: details.email.trim(),
        phone: details.phone.trim(),
        address: details.address.trim(),
        barangay: details.barangay.trim(),
        city: details.city.trim(),
        province: details.province.trim(),
        postalCode: details.postalCode.trim(),
        country: details.country.trim(),
        deliveryNotes: details.deliveryNotes.trim()
      }

      const orderCustomer = {
        ...customer,
        addressLabel: activeAddressId
          ? savedAddresses.find(
              address => String(address.id) === String(activeAddressId)
            )?.label
          : ''
      }
      const { data } = await api.post('/orders', {
        customer: orderCustomer,
        items: items.map(item => ({
          id: item.id,
          quantity: item.quantity,
          variations: item.selectedVariations || []
        })),
        paymentMethod: activePaymentMethod,
        discountCode: appliedDiscount?.code
      }, {
        headers: { 'Idempotency-Key': idempotencyKey }
      })
      try {
        window.sessionStorage.removeItem(idempotencyStorageKey)
        window.sessionStorage.removeItem(checkoutDraftStorageKey)
      } catch (storageError) {
        console.error('Could not clear the completed checkout request key.', storageError)
      }
      clearNavigationProtection()
      setCheckoutDirty(false)
      if (activePaymentMethod === 'GCash') {
        if (!data.payment?.checkoutUrl) {
          throw new Error('The GCash checkout link was not returned. Please contact support before placing another order.')
        }
        removeItems(items.map(item => item.cartKey || `${item.id}:[]`))
        await refreshOrders()
        toastSuccess('Order placed', 'Continue to payment to complete your purchase.')
        window.location.assign(data.payment.checkoutUrl)
        return
      }
      removeItems(items.map(item => item.cartKey || `${item.id}:[]`))
      await refreshOrders()
      toastSuccess('Order placed successfully', 'Your order is being processed.')
      if (data.data.length === 1) {
        navigate(`/buyer/receipt/${data.data[0].id}`, { replace: true })
      } else {
        navigate('/buyer/orders', { replace: true })
      }
    } catch (submitError) {
      if (submitError.response?.status === 502) {
        rotateIdempotencyKey()
      }
      const validationErrors = submitError.response?.data?.errors
      setError(validationErrors
        ? Object.values(validationErrors).flat()[0]
        : submitError.response?.data?.message || submitError.message)
      setSubmitting(false)
    }
  }

  if (items.length === 0) {
    return (
      <section className="buyer-checkout-page">
        <div className="buyer-checkout-empty">
          <PackageCheck size={36} />
          <h1>Nothing to check out yet</h1>
          <p>Your cart is empty. Add products before checking out.</p>
          <Link to="/buyer/products">Browse products</Link>
        </div>
      </section>
    )
  }

  return (
    <section className={`buyer-checkout-page${embeddedInCart ? ' is-embedded' : ''}`}>
      {embeddedInCart ? (
        <div className="buyer-checkout-heading buyer-checkout-embedded-heading">
          <span className="buyer-eyebrow">ORDER INFORMATION</span>
          <h2>Complete your checkout details</h2>
          <p>Confirm your contact and delivery details before reviewing your order.</p>
        </div>
      ) : (
        <div className="buyer-checkout-heading">
          <span className="buyer-eyebrow">SAFE AND SIMPLE CHECKOUT</span>
          <h1>Checkout</h1>
          <p>Complete these three quick steps to place your order.</p>
        </div>
      )}

      <div className="buyer-checkout-layout">
        <div className="buyer-checkout-main">
          <div className="buyer-checkout-progress" aria-label="Checkout progress">
        <div className="buyer-checkout-progress-heading">
          <span>YOUR CHECKOUT</span>
          <span>STEP {step} OF {steps.length}</span>
        </div>
        <div className="buyer-checkout-step-track">
          {steps.map((item, index) => (
            <div
              key={item.number}
              className={`buyer-checkout-step ${
                step >= item.number ? 'active' : ''
              } ${step > item.number ? 'completed' : ''}`}
              aria-current={step === item.number ? 'step' : undefined}
            >
              <span className="buyer-checkout-step-circle">
                {step > item.number
                  ? <Check size={15} strokeWidth={3} />
                  : item.number}
              </span>
              <span className="buyer-checkout-step-label">{item.title}</span>
              {index < steps.length - 1 && (
                <span className="buyer-checkout-step-line">
                  <span style={{ width: step > item.number ? '100%' : '0%' }} />
                </span>
              )}
            </div>
          ))}
        </div>
          </div>

          <form
            ref={formRef}
            className="buyer-checkout-step-form"
            onChange={() => setCheckoutDirty(true)}
            onSubmit={handleSubmit}
          >
        {step === 1 && (
          <section className="buyer-checkout-card buyer-checkout-step-card">
            <div className="buyer-checkout-section-heading">
              <div>
                <h2>How can we contact you?</h2>
                <p>Your account details are filled in for order updates. Edit them if they are outdated; the seller will see the details on this order.</p>
              </div>
            </div>

            <div className="buyer-checkout-fields">
              <label>
                Full name
                <input name="fullName" autoComplete="name" value={details.fullName} onChange={handleChange} required maxLength={120} aria-invalid={Boolean(contactErrors.fullName)} aria-describedby={contactErrors.fullName ? 'checkout-full-name-error' : undefined} />
                {contactErrors.fullName && <small className="checkout-field-error" id="checkout-full-name-error"><AlertCircle size={14} />{contactErrors.fullName}</small>}
              </label>
              <label>
                Email address
                <input name="email" type="email" autoComplete="email" value={details.email} onChange={handleChange} required maxLength={255} aria-invalid={Boolean(contactErrors.email)} aria-describedby={contactErrors.email ? 'checkout-email-error' : undefined} />
                {contactErrors.email && <small className="checkout-field-error" id="checkout-email-error"><AlertCircle size={14} />{contactErrors.email}</small>}
              </label>
              <label>
                Phone number
                <input
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={details.phone}
                  onChange={handleChange}
                  required
                  maxLength={11}
                  pattern="[0-9]{11}"
                  title="Enter exactly 11 digits."
                  aria-describedby={`checkout-phone-help${contactErrors.phone ? ' checkout-phone-error' : ''}`}
                  aria-invalid={Boolean(contactErrors.phone)}
                />
                <small id="checkout-phone-help">Enter exactly 11 digits, numbers only.</small>
                {contactErrors.phone && <small className="checkout-field-error" id="checkout-phone-error"><AlertCircle size={14} />{contactErrors.phone}</small>}
              </label>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="buyer-checkout-card buyer-checkout-step-card">
            <div className="buyer-checkout-section-heading">
              <div>
                <h2>Where should we deliver your order?</h2>
                <p>
                  {embeddedInCart
                    ? 'Confirm the delivery location selected in the order summary above.'
                    : 'Choose a saved address or add a new one.'}
                </p>
              </div>
            </div>

            {!embeddedInCart ? (
              <div className="buyer-checkout-address-tools">
                <label>
                  Choose a saved address
                  <select
                    value={selectedAddressId}
                    onChange={handleAddressSelect}
                    aria-invalid={Boolean(addressSelectionError)}
                    aria-describedby={addressSelectionError ? 'checkout-address-error' : undefined}
                  >
                    <option value="">Choose an address</option>
                    {savedAddresses.map(address => (
                      <option key={address.id} value={address.id}>
                        {address.label}{address.isDefault ? ' (default)' : ''} — {formatAddress(address)}
                      </option>
                    ))}
                    <option value="add-new-address">+ Add a new address</option>
                  </select>
                  {addressSelectionError && (
                    <small className="checkout-field-error" id="checkout-address-error">
                      <AlertCircle size={14} />{addressSelectionError}
                      {!hasLocationPin(details) && (
                        <> <Link to="/buyer/addresses" state={{ returnToCartCheckout: true }}>Manage saved addresses</Link></>
                      )}
                    </small>
                  )}
                </label>
                <Link to="/buyer/addresses" state={{ returnToCartCheckout: true }}>Manage saved addresses</Link>
              </div>
            ) : (
              <p className="buyer-checkout-inline-note">
                Delivery location and payment method are selected in the order summary above.
              </p>
            )}

            {activeAddressId && (
              <div className="buyer-checkout-selected-address">
                <MapPin size={17} />
                <div>
                  <strong>
                    {savedAddresses.find(address => String(address.id) === String(activeAddressId))?.label || 'Delivery address'}
                  </strong>
                  <span>
                    {formatAddress(details)}
                  </span>
                  <span>{details.fullName} · {details.phone}</span>
                  <span>Payment method: <strong>{activePaymentMethod}</strong></span>
                </div>
              </div>
            )}

            {embeddedInCart && addressSelectionError && (
              <small className="checkout-field-error" id="checkout-address-error">
                <AlertCircle size={14} />{addressSelectionError}
                {!hasLocationPin(details) && (
                  <> <Link to="/buyer/addresses" state={{ returnToCartCheckout: true }}>Manage saved addresses</Link></>
                )}
              </small>
            )}
            {embeddedInCart && !activeAddressId && (
              <small className="buyer-checkout-inline-note">
                Choose a delivery location in the order summary to continue.
              </small>
            )}

            {!embeddedInCart && (
              <div className="buyer-checkout-payment">
              <div className="buyer-checkout-section-heading">
                <div>
                  <h2>Choose how to pay</h2>
                  <p>Select a payment method before continuing to order review.</p>
                </div>
              </div>
              <label className={`buyer-payment-option${activePaymentMethod === 'Cash on delivery' ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name="payment"
                  value="Cash on delivery"
                  checked={activePaymentMethod === 'Cash on delivery'}
                  onChange={() => {
                    setCheckoutDirty(true)
                    setPaymentMethod('Cash on delivery')
                  }}
                />
                <span>
                  <strong>Cash on delivery</strong>
                  <small>Pay the delivery person when you receive the order.</small>
                </span>
              </label>
              <label className={`buyer-payment-option${activePaymentMethod === 'GCash' ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name="payment"
                  value="GCash"
                  checked={activePaymentMethod === 'GCash'}
                  onChange={() => {
                    setCheckoutDirty(true)
                    setPaymentMethod('GCash')
                  }}
                />
                <span>
                  <strong>GCash</strong>
                  <small>Continue to HitPay's secure checkout. GCash requires a live merchant account; sandbox checkout does not support it.</small>
                </span>
              </label>
              </div>
            )}
          </section>
        )}

        {step === 3 && (
          <section className="buyer-checkout-card buyer-checkout-step-card buyer-checkout-review">
            <div className="buyer-checkout-section-heading">
              <div>
                <h2>Review and confirm</h2>
                <p>Check your order, delivery address, and payment method.</p>
              </div>
            </div>

            <div className="buyer-checkout-review-details">
              <div>
                <strong>Delivery address</strong>
                <span>{formatAddress(details)}</span>
                <span>{details.fullName} · {details.email} · {details.phone}</span>
                <span>Payment method: <strong>{activePaymentMethod}</strong></span>
              </div>
              <button type="button" onClick={() => setStep(2)}>Edit address or payment</button>
            </div>
            <div className="buyer-checkout-review-items" aria-label="Items in your order">
              {items.map(item => (
                <div className="buyer-checkout-summary-item" key={item.cartKey || item.id}>
                  <img src={item.image} alt="" />
                  <div>
                    <strong>{item.name}</strong>
                    <small>Qty {item.quantity} · {formatPrice(item.price)} each</small>
                    {item.selectedVariations?.map(variation => (
                      <small key={variation.name}>{variation.name}: {variation.value}</small>
                    ))}
                  </div>
                  <b>{formatPrice(item.price * item.quantity)}</b>
                </div>
              ))}
            </div>
            <div className="buyer-checkout-review-totals">
              <span>Subtotal <strong>{formatPrice(subtotal)}</strong></span>
              <span>Shipping <strong>{formatPrice(shippingFee)}</strong></span>
              {appliedDiscount && (
                <span>Discount <strong>−{formatPrice(appliedDiscount.discountAmount)}</strong></span>
              )}
              <span className="buyer-checkout-review-grand-total">
                Total <strong>{formatPrice(Math.max(0, subtotal - Number(appliedDiscount?.discountAmount || 0) + shippingFee))}</strong>
              </span>
            </div>
          </section>
        )}

        {error && <Alert type="error" className="buyer-checkout-error">{error}</Alert>}

        <div className="buyer-checkout-navigation">
          {step === 1 ? (
            onBackToCart ? (
            <button type="button" className="buyer-checkout-back" onClick={handleBackToCart}>
                <ArrowLeft size={16} /> Back to order summary
              </button>
            ) : (
              <Link to="/buyer/cart" className="buyer-checkout-back">
                <ArrowLeft size={16} /> Back to cart
              </Link>
            )
          ) : (
            <button type="button" className="buyer-checkout-previous" onClick={handleBack}>
              <ArrowLeft size={16} /> Back
            </button>
          )}

          {step < steps.length ? (
            <button type="button" className="buyer-checkout-next" onClick={handleNext}>
              {step === 2 ? 'Continue to review' : 'Continue'} <ArrowRight size={17} />
            </button>
          ) : (
            <button className="buyer-place-order" type="submit" disabled={submitting || checkingDiscount}>
              <LockKeyhole size={17} />
              {submitting ? 'Placing order...' : checkingDiscount ? 'Checking voucher...' : 'Place order'}
            </button>
          )}
        </div>
          </form>
        </div>

        {!embeddedInCart && (
          <aside className="buyer-checkout-summary" aria-label="Order summary">
          <h2>Your order</h2>
          <div className="buyer-checkout-summary-items">
            {items.map(item => (
              <div className="buyer-checkout-summary-item" key={item.cartKey || item.id}>
                <img src={item.image} alt="" />
                <div>
                  <strong>{item.name}</strong>
                  <small>Qty {item.quantity} · {formatPrice(item.price)} each</small>
                  {item.selectedVariations?.map(variation => <small key={variation.name}>{variation.name}: {variation.value}</small>)}
                </div>
                <b>{formatPrice(item.price * item.quantity)}</b>
              </div>
            ))}
          </div>
          <div className="buyer-checkout-discount">
            <label htmlFor="checkout-discount-code">Discount code</label>
            <div>
              <input id="checkout-discount-code" value={discountCode} onChange={event => {
                setDiscountCode(event.target.value)
                setManualDiscountCode(null)
              }} maxLength={40} placeholder="Enter code" />
              <button type="button" onClick={applyDiscount} disabled={checkingDiscount || !discountCode.trim()}>
                {checkingDiscount ? 'Checking...' : 'Apply'}
              </button>
            </div>
            {discountError && <small role="alert">{discountError}</small>}
            {appliedDiscount && <small role="status">{appliedDiscount.name ? `${appliedDiscount.name}: ` : ''}{discountDescription(appliedDiscount)} applied to {appliedDiscount.shop} items.</small>}
          </div>
          <div className="buyer-checkout-total-row">
            <span>Items ({items.reduce((count, item) => count + item.quantity, 0)})</span>
            <strong>{formatPrice(subtotal)}</strong>
          </div>
          {appliedDiscount && <div className="buyer-checkout-total-row"><span>Discount ({appliedDiscount.name ? `${appliedDiscount.name} · ` : ''}{appliedDiscount.code})</span><strong>−{formatPrice(appliedDiscount.discountAmount)}</strong></div>}
          <div className="buyer-checkout-total-row">
            <span>Delivery fee</span>
            <strong>{formatPrice(shippingFee)}</strong>
          </div>
          <div className="buyer-checkout-grand-total">
            <span>Total due on delivery</span>
            <strong>{formatPrice(subtotal - (appliedDiscount?.discountAmount || 0) + shippingFee)}</strong>
          </div>
          <p className="buyer-checkout-summary-note">
            Final total includes delivery.
          </p>
          </aside>
        )}
      </div>

      {showAddressModal && (
        <div
          className="buyer-address-modal-overlay"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !savingAddress) {
              setShowAddressModal(false)
            }
          }}
        >
          <form
            ref={addressModalRef}
            className="buyer-checkout-card buyer-address-modal buyer-checkout-address-modal"
            onChange={() => setCheckoutDirty(true)}
            onSubmit={handleNewAddressSubmit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-new-address-title"
            tabIndex={-1}
          >
            <button
              type="button"
              className="buyer-address-modal-close"
              onClick={() => setShowAddressModal(false)}
              disabled={savingAddress}
              aria-label="Close address form"
            >
              <X size={20} />
            </button>

            <div className="buyer-checkout-section-heading">
              <span><MapPin size={16} /></span>
              <div>
                <h2 id="checkout-new-address-title">Add a new address</h2>
                <p>Enter the recipient and delivery details for this address.</p>
              </div>
            </div>

            <div className="buyer-checkout-fields">
              <label>
                Address name
                <input
                  name="label"
                  value={newAddress.label}
                  onChange={handleNewAddressChange}
                  placeholder="Home, Work, etc."
                  required
                  maxLength={40}
                />
              </label>
              <label className="buyer-checkout-full">
                Recipient name
                <input
                  name="fullName"
                  autoComplete="name"
                  value={newAddress.fullName}
                  onChange={handleNewAddressChange}
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={newAddress.email}
                  onChange={handleNewAddressChange}
                  required
                  maxLength={255}
                />
              </label>
              <label>
                Phone number
                <input
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={newAddress.phone}
                  onChange={handleNewAddressChange}
                  required
                  maxLength={11}
                  pattern="[0-9]{11}"
                  title="Enter exactly 11 digits."
                />
              </label>
              <label>
                Country
                <input value="Philippines" readOnly />
              </label>
              <label className="buyer-checkout-full">House number<input name="houseNumber" autoComplete="address-line1" value={newAddress.houseNumber} onChange={handleNewAddressChange} required maxLength={120} /></label>
              <label>Building / subdivision <span>(optional)</span><input name="buildingSubdivision" autoComplete="address-line2" value={newAddress.buildingSubdivision} onChange={handleNewAddressChange} maxLength={180} /></label>
              <label>Street <span>(optional)</span><input name="street" autoComplete="address-line2" value={newAddress.street} onChange={handleNewAddressChange} maxLength={180} /></label>
              <PhilippineLocationFields value={newAddress} onChange={handleNewLocationChange} />
              <label className="buyer-checkout-full">
                Delivery instructions <span>(optional)</span>
                <textarea
                  name="deliveryNotes"
                  value={newAddress.deliveryNotes}
                  onChange={handleNewAddressChange}
                  rows="2"
                  maxLength={500}
                />
              </label>
            </div>

            {addressError && (
              <Alert type="error" className="buyer-checkout-error">
                {addressError}
                {!window.localStorage.getItem('altf4.auth.token') &&
                  !window.sessionStorage.getItem('altf4.auth.token') && (
                    <>
                      {' '}
                      <Link
                        to="/login"
                        state={{ from: `${location.pathname}${location.search}` }}
                      >
                        Sign in
                      </Link>
                    </>
                  )}
              </Alert>
            )}

            <div className="buyer-address-form-actions">
              <button type="submit" className="buyer-address-add" disabled={savingAddress}>
                {savingAddress ? 'Saving...' : 'Save and use address'}
              </button>
              <button
                type="button"
                className="buyer-address-cancel"
                onClick={() => setShowAddressModal(false)}
                disabled={savingAddress}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
      <Modal
        isOpen={showExitConfirmation}
        onClose={() => setShowExitConfirmation(false)}
        onConfirm={confirmExitCheckout}
        title="Leave checkout?"
        confirmLabel="Leave Checkout"
        cancelLabel="Continue Checkout"
        confirmVariant="danger"
      >
        <p className="confirmation-description">
          The details entered in this checkout will be discarded. Your cart will remain saved.
        </p>
      </Modal>
    </section>
  )
}
