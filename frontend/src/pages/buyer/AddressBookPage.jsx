import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import PhilippineLocationFields from '../../components/buyer/PhilippineLocationFields'
import { formatAddress } from '../../data/addressUtils'
import Alert from '../../components/common/Alert'
import ConfirmationDialog from '../../components/common/ConfirmationDialog'
import PageLoader from '../../components/common/PageLoader'
import { useNavigationProtection } from '../../context/useNavigationProtection'
import '../../styles/buyer/buyer-checkout.css'
import '../../styles/buyer/buyer-address-editor.css'

const AddressPinMap = lazy(() => import('../../components/buyer/AddressPinMap'))

const blankAddress = {
  label: '',
  isDefault: false,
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

const hasLocationPin = address => address.latitude !== '' &&
  address.latitude !== null &&
  address.latitude !== undefined &&
  address.longitude !== '' &&
  address.longitude !== null &&
  address.longitude !== undefined &&
  Number.isFinite(Number(address.latitude)) &&
  Number.isFinite(Number(address.longitude))

export default function AddressBookPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { success: toastSuccess } = useToast()
  const [addresses, setAddresses] = useState([])
  const [form, setForm] = useState(blankAddress)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [provinceRequired, setProvinceRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formDirty, setFormDirty] = useState(false)
  const [pendingRemovalId, setPendingRemovalId] = useState(null)
  const [removingAddress, setRemovingAddress] = useState(false)
  const formRef = useRef(null)
  const additionalDetailsRef = useRef(null)
  const editMatch = location.pathname.match(/^\/buyer\/addresses\/([1-9]\d*)\/edit$/)
  const editingId = editMatch ? Number(editMatch[1]) : null
  const isFormPage = location.pathname === '/buyer/addresses/new' || Boolean(editMatch)
  const returnToCartCheckout = location.state?.returnToCartCheckout === true
  const clearNavigationProtection = useNavigationProtection(
    (isFormPage && formDirty) || saving || removingAddress,
    {
      title: 'Unsaved Address Changes',
      message: 'Your delivery address changes have not been saved. Leaving now may discard them.',
      stayLabel: 'Continue Editing',
      leaveLabel: 'Leave Page',
      leaveDisabled: saving || removingAddress
    }
  )

  const loadAddresses = async () => {
    const { data } = await api.get('/addresses')
    setAddresses(data.data)
  }

  useEffect(() => {
    let active = true
    api.get('/addresses')
      .then(({ data }) => {
        if (active) setAddresses(data.data)
      })
      .catch(() => {
        if (active) setError('We could not load your saved addresses. Please try again.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (location.pathname === '/buyer/addresses/new') {
      setForm({ ...blankAddress })
      setFormDirty(false)
      setError('')
      setFieldErrors({})
      setProvinceRequired(false)
    }
  }, [location.pathname])

  useEffect(() => {
    if (!editingId || !addresses.length) return
    const address = addresses.find(item => Number(item.id) === editingId)
    if (address) {
      setForm({
        ...blankAddress,
        ...address,
        country: 'Philippines',
        address: '',
        label: address.label,
        houseNumber: address.houseNumber || address.address || '',
        street: address.street || '',
        buildingSubdivision: address.buildingSubdivision || '',
        locationAccuracy: hasLocationPin(address) ? address.locationAccuracy || 'manual' : '',
        locationConfirmed: hasLocationPin(address),
        independentCitySelected: !address.provinceCode && Boolean(address.cityMunicipalityCode)
      })
      setFormDirty(false)
      setError('')
      setFieldErrors({})
      setProvinceRequired(false)
    }
  }, [addresses, editingId])

  useEffect(() => {
    if (isFormPage) {
      formRef.current?.focus()
    }
  }, [isFormPage])

  const handleChange = event => {
    setFormDirty(true)
    const name = event.target.name
    const value = name === 'phone'
      ? event.target.value.replace(/\D/g, '').slice(0, 11)
      : event.target.value
    const updatedForm = { ...form, [name]: value }
    setForm(current => ({
      ...current,
      [name]: value
    }))
    const field = name === 'houseNumber' || name === 'street' || name === 'buildingSubdivision'
      ? 'streetAddress'
      : name
    setFieldErrors(current => {
      const next = { ...current }
      if (field === 'fullName' && updatedForm.fullName.trim()) delete next.fullName
      if (field === 'phone' && /^\d{11}$/.test(updatedForm.phone.trim())) delete next.phone
      if (field === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updatedForm.email.trim())) delete next.email
      if (field === 'label' && updatedForm.label.trim()) delete next.label
      if (field === 'streetAddress' && [updatedForm.houseNumber, updatedForm.buildingSubdivision, updatedForm.street].some(item => item.trim())) {
        delete next.streetAddress
      }
      return next
    })
    setError('')
  }

  const handleStreetAddressChange = event => {
    setFormDirty(true)
    const value = event.target.value
    setForm(current => ({
      ...current,
      address: value,
      houseNumber: value,
      street: '',
      buildingSubdivision: ''
    }))
    if (value.trim()) {
      setFieldErrors(current => {
        const next = { ...current }
        delete next.streetAddress
        return next
      })
    }
    setError('')
  }

  const setAddressLabel = label => {
    setFormDirty(true)
    setForm(current => ({ ...current, label }))
    if (label && label !== 'Other') {
      setFieldErrors(current => {
        const next = { ...current }
        delete next.label
        return next
      })
    }
  }

  const handleLocationChange = useCallback((updater, fieldsToClear = []) => {
    setFormDirty(true)
    if (fieldsToClear.length) {
      setFieldErrors(current => {
        const next = { ...current }
        fieldsToClear.forEach(field => delete next[field])
        return next
      })
    }
    setForm(current => typeof updater === 'function' ? updater(current) : { ...current, ...updater })
    setError('')
  }, [])

  const openNewAddress = () => {
    navigate('/buyer/addresses/new')
  }

  const startEdit = address => {
    navigate(`/buyer/addresses/${address.id}/edit`)
  }

  const validateAddress = () => {
    const errors = {}
    if (!form.fullName.trim()) errors.fullName = "Please enter the recipient's name."
    if (!/^\d{11}$/.test(form.phone.trim())) errors.phone = 'Please enter a valid 11-digit mobile number.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Please enter a valid email address.'
    if (!form.label.trim() || form.label === 'Other') errors.label = 'Please enter an address label.'
    if (![form.houseNumber, form.buildingSubdivision, form.street].some(value => value.trim())) {
      errors.streetAddress = 'Please enter your complete street address.'
    }
    if (!form.regionCode) errors.regionCode = 'Please select a region.'
    if (provinceRequired && !form.provinceCode && !form.independentCitySelected) {
      errors.provinceCode = 'Please select a province.'
    }
    if (!form.cityMunicipalityCode) errors.cityMunicipalityCode = 'Please select a city or municipality.'
    if (!form.barangayCode) errors.barangayCode = 'Please select a barangay.'
    if (!hasLocationPin(form) || !form.locationConfirmed) {
      errors.deliveryLocation = 'Please confirm your delivery location on the map.'
    }
    return errors
  }

  const focusFirstInvalid = validationErrors => {
    if (['fullName', 'phone', 'email', 'deliveryLocation'].some(field => validationErrors[field])) {
      if (additionalDetailsRef.current) additionalDetailsRef.current.open = true
    }
    window.requestAnimationFrame(() => {
      const firstInvalid = formRef.current?.querySelector('[aria-invalid="true"]')
      if (!firstInvalid) return
      firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (typeof firstInvalid.focus === 'function') firstInvalid.focus({ preventScroll: true })
    })
  }

  const handleSubmit = event => {
    event.preventDefault()
    setError('')
    const validationErrors = validateAddress()
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length) {
      focusFirstInvalid(validationErrors)
      return
    }
    setSaving(true)

    const addressData = {
          ...form,
          label: form.label.trim(),
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          houseNumber: form.houseNumber.trim(),
          street: form.street.trim(),
          buildingSubdivision: form.buildingSubdivision.trim(),
          barangayCode: form.barangayCode,
          cityMunicipalityCode: form.cityMunicipalityCode,
          provinceCode: form.provinceCode,
          regionCode: form.regionCode,
          barangay: form.barangay.trim(),
          city: form.city.trim(),
          province: form.province.trim(),
          postalCode: form.postalCode.trim(),
          country: form.country.trim(),
          region: form.region,
          deliveryNotes: form.deliveryNotes.trim(),
          latitude: form.latitude,
          longitude: form.longitude,
          locationAccuracy: form.locationAccuracy,
          locationConfirmed: form.locationConfirmed
        }
    const request = editingId
      ? api.patch(`/addresses/${editingId}`, addressData)
      : api.post('/addresses', addressData)

    request
      .then(async () => {
        await loadAddresses()
        setFormDirty(false)
        clearNavigationProtection()
        setError('')
        toastSuccess(
          editingId ? 'Address updated' : 'Address saved',
          'Your delivery address is ready to use.'
        )
        navigate('/buyer/addresses')
      })
      .catch(requestError => {
        const apiErrors = requestError.response?.data?.errors
        if (apiErrors) {
          const mappedErrors = {}
          const fieldMap = {
            fullName: 'fullName',
            phone: 'phone',
            email: 'email',
            label: 'label',
            houseNumber: 'streetAddress',
            street: 'streetAddress',
            buildingSubdivision: 'streetAddress',
            address: 'streetAddress',
            regionCode: 'regionCode',
            provinceCode: 'provinceCode',
            cityMunicipalityCode: 'cityMunicipalityCode',
            barangayCode: 'barangayCode',
            postalCode: 'postalCode',
            latitude: 'deliveryLocation',
            longitude: 'deliveryLocation',
            locationAccuracy: 'deliveryLocation',
            locationConfirmed: 'deliveryLocation'
          }
          Object.entries(apiErrors).forEach(([key, messages]) => {
            const field = fieldMap[key.split('.').pop()]
            if (field) mappedErrors[field] = messages[0]
          })
          if (Object.keys(mappedErrors).length) {
            setFieldErrors(mappedErrors)
            focusFirstInvalid(mappedErrors)
            return
          }
        }
        setError(requestError.response?.data?.message || 'We could not save this address. Please try again.')
      })
      .finally(() => setSaving(false))
  }

  const setDefault = async addressId => {
    setError('')
    try {
      await api.patch(`/addresses/${addressId}`, { isDefault: true })
      await loadAddresses()
      toastSuccess('Default address updated', 'This address will be selected at checkout.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not update your default address.')
    }
  }

  const removeAddress = async () => {
    if (!pendingRemovalId || removingAddress) return
    setRemovingAddress(true)
    setError('')
    try {
      const { data } = await api.delete(`/addresses/${pendingRemovalId}`)
      setAddresses(data.data)
      toastSuccess('Address removed', 'The saved address was deleted.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not remove this address.')
    } finally {
      setRemovingAddress(false)
      setPendingRemovalId(null)
    }
  }

  return (
    <section className="buyer-address-page">
      {isFormPage ? editingId && loading ? (
        <PageLoader label="Loading the saved address" />
      ) : (
        <div className="buyer-address-editor">
          <Link to="/buyer/addresses" className="buyer-address-editor-back">
            <ArrowLeft size={17} /> Back to my addresses
          </Link>
          {error && <Alert type="error" className="buyer-checkout-error">{error}</Alert>}

          <form
            ref={formRef}
            className="buyer-address-editor-form"
            onSubmit={handleSubmit}
            noValidate
            aria-labelledby="buyer-address-form-title"
            tabIndex={-1}
          >
            <h1 className="buyer-address-form-title" id="buyer-address-form-title">
              {editingId ? 'Edit Address' : 'Add New Address'}
            </h1>
            <div className="buyer-address-primary-fields">
              <PhilippineLocationFields
                value={form}
                onChange={handleLocationChange}
                mapInstanceKey={editingId || 'new-address'}
                showPostalCode={false}
                showMap={false}
                placeholderPrefix="Select"
                fieldErrors={fieldErrors}
                onProvinceRequirementChange={setProvinceRequired}
              />
              <label className="buyer-address-primary-field">
                House No. / Street / Building <span className="buyer-address-required">*</span>
                <input
                  autoComplete="address-line1"
                  value={[form.houseNumber, form.street, form.buildingSubdivision].filter(Boolean).join(', ') || form.address}
                  onChange={handleStreetAddressChange}
                  placeholder="Enter complete address"
                  maxLength={120}
                  aria-invalid={Boolean(fieldErrors.streetAddress)}
                  aria-describedby={fieldErrors.streetAddress ? 'buyer-address-street-error' : undefined}
                />
                {fieldErrors.streetAddress && <small className="buyer-address-field-error" id="buyer-address-street-error" role="alert">{fieldErrors.streetAddress}</small>}
              </label>

              <fieldset className="buyer-address-label-options" aria-describedby={fieldErrors.label ? 'buyer-address-label-error' : undefined}>
                <legend>Address Label <span className="buyer-address-required">*</span></legend>
                <div>
                  {['Home', 'Work', 'Others'].map(label => {
                    const isSelected = label === 'Others'
                      ? Boolean(form.label && !['Home', 'Work'].includes(form.label))
                      : form.label === label
                    return (
                      <button
                        type="button"
                        key={label}
                        className={isSelected ? 'is-selected' : ''}
                        aria-pressed={isSelected}
                        onClick={() => setAddressLabel(label === 'Others' ? 'Other' : label)}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
                {form.label === 'Other' || (form.label && !['Home', 'Work'].includes(form.label)) ? (
                  <input
                    name="label"
                    value={form.label === 'Other' ? '' : form.label}
                    onChange={handleChange}
                    placeholder="Enter address label"
                    maxLength={40}
                    aria-label="Custom address label"
                    aria-invalid={Boolean(fieldErrors.label)}
                    aria-describedby={fieldErrors.label ? 'buyer-address-label-error' : undefined}
                  />
                ) : null}
                {fieldErrors.label && <small className="buyer-address-field-error" id="buyer-address-label-error" role="alert">{fieldErrors.label}</small>}
              </fieldset>

              <label className="buyer-address-default-toggle">
                <span>Set as Default</span>
                <input
                  type="checkbox"
                  checked={Boolean(form.isDefault)}
                  onChange={event => {
                    setFormDirty(true)
                    setForm(current => ({ ...current, isDefault: event.target.checked }))
                  }}
                />
              </label>
            </div>

            <details className="buyer-address-additional-details" ref={additionalDetailsRef}>
              <summary>Recipient and delivery confirmation <span>Required to complete your address</span></summary>
              <section className="buyer-address-editor-section" aria-labelledby="buyer-address-contact-title">
                <h2 id="buyer-address-contact-title">Contact details</h2>
                <div className="buyer-address-editor-fields buyer-address-contact-fields">
                  <label>
                    Recipient full name <span className="buyer-address-required">*</span>
                    <input
                      name="fullName"
                      autoComplete="name"
                      value={form.fullName}
                      onChange={handleChange}
                      maxLength={120}
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      aria-describedby={fieldErrors.fullName ? 'buyer-address-full-name-error' : undefined}
                    />
                    {fieldErrors.fullName && <small className="buyer-address-field-error" id="buyer-address-full-name-error" role="alert">{fieldErrors.fullName}</small>}
                  </label>
                  <label>
                    Phone number <span className="buyer-address-required">*</span>
                    <input
                      name="phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      value={form.phone}
                      onChange={handleChange}
                      maxLength={11}
                      pattern="[0-9]{11}"
                      title="Enter exactly 11 digits."
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? 'buyer-address-phone-error' : 'buyer-address-phone-help'}
                    />
                    {fieldErrors.phone
                      ? <small className="buyer-address-field-error" id="buyer-address-phone-error" role="alert">{fieldErrors.phone}</small>
                      : <small id="buyer-address-phone-help">Enter an 11-digit Philippine mobile number.</small>}
                  </label>
                  <label>
                    Email address <span className="buyer-address-required">*</span>
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={handleChange}
                      maxLength={255}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'buyer-address-email-error' : undefined}
                    />
                    {fieldErrors.email && <small className="buyer-address-field-error" id="buyer-address-email-error" role="alert">{fieldErrors.email}</small>}
                  </label>
                </div>
                <label className="buyer-address-editor-full buyer-address-delivery-notes">
                  Delivery instructions <span>(optional)</span>
                  <textarea name="deliveryNotes" value={form.deliveryNotes} onChange={handleChange} rows="3" maxLength={500} placeholder="Landmarks, gate instructions, or other helpful details" />
                </label>
              </section>
              {form.regionCode && form.cityMunicipalityCode && form.barangayCode ? (
                <Suspense fallback={<p role="status">Loading map...</p>}>
                  <AddressPinMap
                    key={[
                      editingId || 'new-address',
                      form.regionCode,
                      form.provinceCode || '',
                      form.cityMunicipalityCode,
                      form.submunicipalityCode || '',
                      form.barangayCode
                    ].join(':')}
                    value={form}
                    onPin={location => handleLocationChange(
                      current => ({ ...current, ...location }),
                      location.locationConfirmed ? ['deliveryLocation'] : []
                    )}
                    locationError={fieldErrors.deliveryLocation}
                  />
                </Suspense>
              ) : (
                <p className="buyer-address-map-hint">Choose a region, city, and barangay above to confirm the delivery pin.</p>
              )}
            </details>

            <div className="buyer-address-editor-actions">
              <p>By clicking Save Address, you acknowledge that you have read the <Link to="/privacy">Privacy Policy</Link>.</p>
              <button type="submit" className="buyer-address-editor-save" disabled={saving}>
                {saving ? 'Saving address...' : editingId ? 'Update Address' : 'Save Address'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <>
          <div className="buyer-address-heading">
            <div>
              <span className="buyer-eyebrow">DELIVERY PREFERENCES</span>
              <h1>My addresses</h1>
              <p>Save addresses for faster checkout. Your default is selected automatically.</p>
            </div>
            <button type="button" className="buyer-address-add" onClick={openNewAddress}>
              <Plus size={17} /> Add new address
            </button>
          </div>

          {error && <Alert type="error" className="buyer-checkout-error">{error}</Alert>}
          {loading ? (
            <PageLoader label="Loading your saved addresses" />
          ) : addresses.length === 0 ? (
            <div className="buyer-checkout-empty">
              <MapPin size={36} />
              <h2>No saved addresses yet</h2>
              <p>Add your home or work address for quicker checkout.</p>
            </div>
          ) : (
            <div className="buyer-address-list">
              {addresses.map(address => (
                <article className="buyer-address-card" key={address.id}>
                  <div className="buyer-address-card-heading">
                    <strong>{address.label}</strong>
                    {address.isDefault && <span className="buyer-address-default"><Star size={13} fill="currentColor" /> Default</span>}
                  </div>
                  <p><strong>{address.fullName}</strong> · {address.phone}</p>
                  <p>{formatAddress(address)}</p>
                  {address.deliveryNotes && <p className="buyer-address-notes">{address.deliveryNotes}</p>}
                  <div className="buyer-address-actions">
                    {!address.isDefault && (
                      <button type="button" onClick={() => setDefault(address.id)}>
                        <Star size={14} /> Set as default
                      </button>
                    )}
                    <button type="button" onClick={() => startEdit(address)}>
                      <Pencil size={14} /> Edit
                    </button>
                    <button type="button" className="buyer-address-delete" onClick={() => setPendingRemovalId(address.id)}>
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <Link
            to="/buyer/cart"
            state={returnToCartCheckout ? { checkoutDetailsOpen: true } : undefined}
            className="buyer-address-back"
          >
            {returnToCartCheckout ? 'Return to order summary' : 'Return to cart'}
          </Link>
        </>
      )}
      <ConfirmationDialog
        isOpen={pendingRemovalId !== null}
        onCancel={() => {
          if (!removingAddress) setPendingRemovalId(null)
        }}
        onConfirm={removeAddress}
        title="Remove saved address?"
        description="This delivery address will be deleted from your account."
        confirmLabel="Remove address"
        busy={removingAddress}
      />
    </section>
  )
}
