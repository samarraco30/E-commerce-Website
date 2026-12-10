import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, Clock3, Eye, FileImage, IdCard, LoaderCircle, MapPin, Store, Truck, X } from 'lucide-react'
import Modal from '../../components/common/Modal'
import PageLoader from '../../components/common/PageLoader'
import api from '../../services/api'
import { getAuthUser } from '../../utils/auth'
import './seller.css'

const categories = [
  'Agricultural Products',
  'Food & Beverages',
  'Local Delicacies',
  'Handicrafts',
  'Poultry & Livestock',
  'Pasalubong'
]
const maximumBirthDate = (() => {
  const date = new Date()
  date.setFullYear(date.getFullYear() - 18)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
})()
const maximumShopLogoSize = 5 * 1024 * 1024
const maximumSamplePhotoSize = 5 * 1024 * 1024
const maximumDocumentSize = 5 * 1024 * 1024
const santaMariaBarangays = [
  'Bagbaguin',
  'Balasing',
  'Buenavista',
  'Bulac',
  'Camangyanan',
  'Catmon',
  'Caypombo',
  'Caysio',
  'Guyong',
  'Lalakhan',
  'Mag-asawang Sapa',
  'Mahabang Parang',
  'Manggahan',
  'Parada',
  'Poblacion',
  'Pulong Buhangin',
  'San Gabriel',
  'San Jose Patag',
  'San Vicente',
  'Santa Clara',
  'Santa Cruz',
  'Silangan',
  'Sto. Tomas',
  'Tumana'
]
const allowedDocumentTypes = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png'
}

function validateLocationAddress(value, locationName) {
  const address = value.trim().replace(/\s+/g, ' ')
  if (!address) return `${locationName} is required.`
  if (address.length < 10) return 'Address must contain at least 10 characters.'
  if (address.length > 255) return 'Address cannot exceed 255 characters.'
  if (!/[\p{L}\p{N}]/u.test(address)) return `Please enter a complete ${locationName.toLowerCase()}.`

  const addressParts = address.split(/[,;\n]+/).map(part => part.trim()).filter(Boolean)
  const includesBarangayMarker = /\b(?:brgy\.?|barangay|purok|sitio)\b/i.test(address)
  if (addressParts.length < 3 || (addressParts.length < 4 && !includesBarangayMarker)) {
    return 'Please provide your barangay, city/municipality, and province.'
  }
  return ''
}

function pickupAddressFields(address) {
  const savedStreet = address.houseNumber || address.address || ''
  const street = [
    savedStreet.split(',')[0].trim(),
    address.street,
    address.buildingSubdivision
  ].filter(Boolean).join(' ')
  return {
    pickupStreet: street,
    pickupBarangay: canonicalBarangayName(address.barangay),
    pickupCity: 'Sta. Maria',
    pickupProvince: 'Bulacan'
  }
}

function pickupAddressFieldsFromText(value) {
  const parts = String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(/[,;\n]+/)
    .map(part => part.trim())
    .filter(Boolean)
  const barangayIndex = parts.findIndex(part => {
    const name = part.replace(/^(?:brgy\.?|barangay)\s*/i, '')
    return Boolean(canonicalBarangayName(name))
  })
  const barangayPart = barangayIndex >= 0
    ? parts[barangayIndex].replace(/^(?:brgy\.?|barangay)\s*/i, '')
    : ''
  const city = parts.find(part => /^(?:sta\.?\s*maria|santa\s+maria)(?:\s+city)?$/i.test(part))
  const province = parts.find(part => /^bulacan$/i.test(part))

  return {
    pickupStreet: parts.slice(0, barangayIndex > 0 ? barangayIndex : 1).join(', '),
    pickupBarangay: canonicalBarangayName(barangayPart),
    pickupCity: city ? 'Sta. Maria' : '',
    pickupProvince: province ? 'Bulacan' : ''
  }
}

function normalizeLocationName(value) {
  return String(value || '').toLocaleLowerCase().replace(/[.\s]/g, '')
}

function normalizeBarangayName(value) {
  return String(value || '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^sta/, 'santa')
}

function canonicalBarangayName(value) {
  return santaMariaBarangays.find(
    barangay => normalizeBarangayName(barangay) === normalizeBarangayName(value)
  ) || ''
}

function isSantaMariaName(value) {
  return ['stamaria', 'santamaria'].includes(normalizeLocationName(value))
}

function isBulacanName(value) {
  return normalizeLocationName(value) === 'bulacan'
}

function isSantaMariaAddress(address) {
  return isSantaMariaName(address.city)
    && isBulacanName(address.province)
    && Boolean(canonicalBarangayName(address.barangay))
}

function formatPickupAddress({ pickupStreet, pickupBarangay, pickupCity, pickupProvince }) {
  return [
    pickupStreet.trim(),
    pickupBarangay.trim() ? `Barangay ${pickupBarangay.trim()}` : '',
    pickupCity.trim(),
    pickupProvince.trim()
  ].filter(Boolean).join(', ')
}

function normalizeAddress(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function matchesPickupAddress(address, form) {
  const savedFields = pickupAddressFields(address)
  const sameStructuredAddress = ['pickupStreet', 'pickupBarangay', 'pickupCity', 'pickupProvince']
    .every(field => normalizeAddress(savedFields[field]) === normalizeAddress(form[field]))
  return sameStructuredAddress
    || normalizeAddress(formatPickupAddress(savedFields)) === normalizeAddress(form.pickupAddress)
}

async function validateDocumentFile(file) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedMimeType = allowedDocumentTypes[extension]
  if (!expectedMimeType || (file.type && file.type !== expectedMimeType)) {
    return 'Unsupported file format.'
  }
  if (file.size > maximumDocumentSize) return 'File size must not exceed 5 MB.'
  if (expectedMimeType === 'image/jpeg' || expectedMimeType === 'image/png') {
    try {
      await readImageDimensions(file)
    } catch {
      return 'Your document is blurry or unreadable.'
    }
  }
  return ''
}

function isAllowedShopName(name) {
  return /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s&.'’(),-]*$/u.test(name)
    && !/\btuklas\s+(?:official|support|admin|marketplace)\b|\b(?:admin|administrator|customer\s+support)\b|\bverified\s+by\s+tuklas\b/i.test(name)
}

function readImageDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Unable to process uploaded image.'))
    }
    image.src = url
  })
}

async function validateImageFile(file, { logo = false } = {}) {
  if (!['image/jpeg', 'image/png'].includes(file.type)) return 'Unsupported image format.'
  const maximumSize = logo ? maximumShopLogoSize : maximumSamplePhotoSize
  if (file.size > maximumSize) {
    return logo ? 'Logo must not exceed 5 MB.' : 'Image must not exceed 5 MB.'
  }

  try {
    const { width, height } = await readImageDimensions(file)
    if (logo && (width < 300 || height < 300)) {
      return 'Logo must be at least 300 × 300 pixels.'
    }
  } catch {
    return 'Unable to process uploaded image.'
  }
  return ''
}

const initialForm = {
  firstName: '',
  middleName: '',
  lastName: '',
  dateOfBirth: '',
  gender: '',
  emailAddress: '',
  contactNumber: '',
  governmentIdType: 'Philippine National ID (PhilSys)',
  shopName: '',
  category: '',
  description: '',
  businessType: '',
  productCategories: [],
  businessName: '',
  registrationType: 'dti',
  registrationNumber: '',
  businessAddress: '',
  businessBarangay: '',
  businessCity: 'Sta. Maria',
  shopPhone: '',
  shopEmail: '',
  shopeeAccount: '',
  pickupAddress: '',
  pickupStreet: '',
  pickupBarangay: '',
  pickupCity: 'Sta. Maria',
  pickupProvince: 'Bulacan',
  sameAsPickupAddress: true,
  storefrontAddress: '',
  payoutMethod: 'gcash',
  payoutAccountName: '',
  payoutBank: 'GCash',
  payoutAccountNumber: '',
  fulfillmentOptions: ['delivery'],
  termsAccepted: false
}

const documents = [
  ['governmentId', 'Valid government-issued ID', true],
  ['proofBusinessAddress', 'Proof of Residency', true],
  ['customerTransactionScreenshots', 'Screenshots of Recent Customer Transactions', false],
  ['businessRegistration', 'Business / Mayor’s Permit or DTI Registration', true],
  ['mayorPermit', 'Mayor’s / Business Permit', true],
  ['barangayClearance', 'Barangay Business Clearance', false],
  ['leaseContract', 'Contract of lease (if renting)', false],
  ['locationSketch', 'Location sketch or map', false],
  ['zoningClearance', 'Zoning clearance (if required)', false],
  ['fireSafetyCertificate', 'Fire safety certificate (if required)', false],
  ['occupancyPermit', 'Occupancy permit (if applicable)', false],
  ['sanitaryPermit', 'Sanitary permit (if applicable)', false]
]

const onboardingSteps = [
  'Account & ID',
  'Shop Profile',
  'Verification',
  'Payout & Delivery',
  'Review & Submit'
]
const governmentIdTypes = [
  'Philippine National ID (PhilSys)',
  "Driver's License (LTO)",
  'Philippine Passport',
  'UMID / SSS ID'
]
const businessTypes = [
  ['physical_store_owner', 'Physical Store Owner (Retail Store)', 'Registered physical shop or market stall.'],
  ['self_owned_business', 'Self-Owned Business (Independent)', 'Home-based or online independent business.']
]
function displayCategory(category) {
  return category
}

function accountDetailsFromUser(user) {
  const nameParts = String(user?.name || '').trim().split(/\s+/).filter(Boolean)
  const structuredFirstName = user?.firstName ?? user?.first_name
  const structuredMiddleName = user?.middleName ?? user?.middle_name
  const structuredLastName = user?.lastName ?? user?.last_name
  const hasCompleteStructuredName = structuredFirstName != null && structuredLastName != null
  const parsedMiddleName = nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : ''
  const parsedLastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : ''
  return {
    firstName: structuredFirstName ?? nameParts[0] ?? '',
    middleName: structuredMiddleName ?? (hasCompleteStructuredName ? '' : parsedMiddleName),
    lastName: structuredLastName ?? parsedLastName,
    dateOfBirth: user?.dateOfBirth ?? user?.date_of_birth ?? '',
    gender: user?.gender ?? '',
    emailAddress: user?.email || '',
    contactNumber: user?.phone || user?.contactNumber || user?.contact_number || ''
  }
}

function applicationFormData(application, user) {
  const accountDetails = accountDetailsFromUser(user)
  const accountOwnerName = [
    accountDetails.firstName,
    accountDetails.middleName,
    accountDetails.lastName
  ].filter(Boolean).join(' ')
  const savedDetails = application?.details || {}
  const savedProductCategories = Array.isArray(savedDetails.productCategories)
    ? savedDetails.productCategories
    : [application?.category || savedDetails.category].filter(Boolean)
  const normalizedProductCategories = savedProductCategories.map(category => (
    category === 'Poultry & Chicken' ? 'Poultry & Livestock' : category
  ))
  const savedCategory = application?.category
    || savedDetails.category
    || normalizedProductCategories[0]
    || initialForm.category
  const savedPickupAddress = savedDetails.pickupAddress || ''
  const pickupStreet = savedDetails.pickupStreet
    || savedPickupAddress.split(',')[0]?.trim()
    || ''
  return {
    ...initialForm,
    ...accountDetails,
    ...savedDetails,
    firstName: savedDetails.firstName ?? accountDetails.firstName,
    middleName: savedDetails.middleName ?? accountDetails.middleName,
    lastName: savedDetails.lastName ?? accountDetails.lastName,
    dateOfBirth: savedDetails.dateOfBirth ?? accountDetails.dateOfBirth,
    gender: savedDetails.gender ?? accountDetails.gender,
    emailAddress: savedDetails.emailAddress ?? accountDetails.emailAddress,
    contactNumber: savedDetails.contactNumber ?? accountDetails.contactNumber,
    pickupStreet,
    pickupAddress: savedPickupAddress,
    pickupCity: 'Sta. Maria',
    pickupProvince: 'Bulacan',
    sameAsPickupAddress: savedDetails.sameAsPickupAddress ?? true,
    storefrontAddress: savedDetails.sameAsPickupAddress
      ? savedDetails.storefrontAddress || savedDetails.pickupAddress || ''
      : savedDetails.storefrontAddress || '',
    description: savedDetails.description ?? '',
    businessType: savedDetails.businessType ?? '',
    productCategories: normalizedProductCategories,
    payoutMethod: 'gcash',
    payoutAccountName: savedDetails.payoutAccountName ?? accountOwnerName,
    payoutBank: 'GCash',
    payoutAccountNumber: savedDetails.payoutMethod === 'gcash'
      ? savedDetails.payoutAccountNumber ?? accountDetails.contactNumber
      : accountDetails.contactNumber,
    fulfillmentOptions: ['delivery'],
    termsAccepted: false,
    shopName: application?.shopName || savedDetails.shopName || '',
    category: savedCategory === 'Poultry & Chicken' ? 'Poultry & Livestock' : savedCategory
  }
}

function SellerApplicationHeader({ compact = false }) {
  return (
    <header className="seller-onboarding-header">
      <Link to="/buyer" className="seller-onboarding-brand" aria-label="Tuklas home">
        <Store size={19} />
        <span>TUKLAS</span>
      </Link>
      {!compact && (
        <Link to="/buyer" className="seller-onboarding-dashboard-link">
          <ArrowLeft size={15} /> Back to Buyer Dashboard
        </Link>
      )}
    </header>
  )
}

export default function SellerApplication() {
  const formRef = useRef(null)
  const governmentIdTypeRef = useRef(null)
  const governmentIdTypeButtonRef = useRef(null)
  const governmentIdOptionRefs = useRef([])
  const governmentIdInputRef = useRef(null)
  const shopLogoInputRef = useRef(null)
  const [step, setStep] = useState(0)
  const [governmentIdTypeOpen, setGovernmentIdTypeOpen] = useState(false)
  const [form, setForm] = useState(() => applicationFormData(null, getAuthUser()))
  const [application, setApplication] = useState(null)
  const [savedAddresses, setSavedAddresses] = useState([])
  const [addressesLoading, setAddressesLoading] = useState(true)
  const [addressesError, setAddressesError] = useState('')
  const [files, setFiles] = useState({})
  const [removedDocuments, setRemovedDocuments] = useState([])
  const [removedSamplePhotoIndexes, setRemovedSamplePhotoIndexes] = useState([])
  const [removeShopLogo, setRemoveShopLogo] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [showSubmittedDetails, setShowSubmittedDetails] = useState(false)
  const [savingStep, setSavingStep] = useState(false)
  const [saveProgress, setSaveProgress] = useState(0)
  const [validatingFiles, setValidatingFiles] = useState(false)
  const [saveStatus, setSaveStatus] = useState('idle')
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const saveInFlightRef = useRef(false)
  const submitInFlightRef = useRef(false)
  const editVersionRef = useRef(0)
  const unsavedChangesRef = useRef(false)
  const submittedRef = useRef(false)
  const shopLogoPreview = useMemo(
    () => files.shopLogo
      ? URL.createObjectURL(files.shopLogo)
      : removeShopLogo ? '' : application?.details?.logoUrl || '',
    [files.shopLogo, removeShopLogo, application?.details?.logoUrl]
  )
  const sampleProductPhotoPreviews = useMemo(
    () => [
      ...(application?.details?.sampleProductPhotoUrls || [])
        .map((url, savedIndex) => ({ key: `saved-${savedIndex}`, url, savedIndex }))
        .filter(photo => !removedSamplePhotoIndexes.includes(photo.savedIndex)),
      ...(files.sampleProductPhotos || []).map((file, fileIndex) => ({
        key: `new-${file.name}-${file.size}-${file.lastModified}`,
        url: URL.createObjectURL(file),
        fileIndex
      }))
    ],
    [application?.details?.sampleProductPhotoUrls, files.sampleProductPhotos, removedSamplePhotoIndexes]
  )

  useEffect(() => {
    if (!files.shopLogo) return undefined
    return () => URL.revokeObjectURL(shopLogoPreview)
  }, [files.shopLogo, shopLogoPreview])

  useEffect(() => {
    if (!files.sampleProductPhotos?.length) return undefined
    return () => sampleProductPhotoPreviews
      .filter(photo => photo.fileIndex !== undefined)
      .forEach(photo => URL.revokeObjectURL(photo.url))
  }, [files.sampleProductPhotos, sampleProductPhotoPreviews])

  useEffect(() => {
    if (!governmentIdTypeOpen) return undefined
    const handleOutsidePointerDown = event => {
      if (!governmentIdTypeRef.current?.contains(event.target)) {
        setGovernmentIdTypeOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown)
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown)
  }, [governmentIdTypeOpen])

  useEffect(() => {
    if (!governmentIdTypeOpen) return
    const selectedIndex = governmentIdTypes.indexOf(form.governmentIdType)
    governmentIdOptionRefs.current[selectedIndex >= 0 ? selectedIndex : 0]?.focus()
  }, [governmentIdTypeOpen, form.governmentIdType])

  useEffect(() => {
    const warning = 'You have unsaved changes to your seller application. Leave this page?'
    const activeUrl = window.location.href
    const handleBeforeUnload = event => {
      if (!unsavedChangesRef.current || submittedRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const handlePopState = event => {
      if (!unsavedChangesRef.current || submittedRef.current) return
      if (window.confirm(warning)) {
        unsavedChangesRef.current = false
        return
      }
      event.stopImmediatePropagation()
      window.history.pushState(window.history.state, '', activeUrl)
    }
    const handleDocumentClick = event => {
      if (!unsavedChangesRef.current || submittedRef.current || !(event.target instanceof Element)) return
      const link = event.target.closest('a[href]')
      if (!link || link.target === '_blank') return

      const destination = new URL(link.href, window.location.href)
      if (destination.origin !== window.location.origin || destination.href === window.location.href) return
      if (window.confirm(warning)) {
        unsavedChangesRef.current = false
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('popstate', handlePopState, true)
    document.addEventListener('click', handleDocumentClick, true)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('popstate', handlePopState, true)
      document.removeEventListener('click', handleDocumentClick, true)
    }
  }, [])

  const markUnsaved = () => {
    editVersionRef.current += 1
    unsavedChangesRef.current = true
    setHasUnsavedChanges(true)
    setSaveStatus('unsaved')
  }

  const beginStepSave = () => {
    if (saveInFlightRef.current) return null
    saveInFlightRef.current = true
    setSavingStep(true)
    setSaveStatus('saving')
    setError('')
    return editVersionRef.current
  }

  const finishStepSave = (version, outcome) => {
    if (!saveInFlightRef.current) return false
    saveInFlightRef.current = false
    setSavingStep(false)

    if (outcome === 'saved' && version === editVersionRef.current) {
      unsavedChangesRef.current = false
      setHasUnsavedChanges(false)
      setSaveStatus('saved')
      return true
    }

    if (outcome === 'failed') {
      setSaveStatus('error')
    } else {
      setSaveStatus(unsavedChangesRef.current ? 'unsaved' : application ? 'saved' : 'idle')
    }
    return false
  }

  useEffect(() => {
    Promise.allSettled([
      api.get('/seller/application'),
      api.get('/addresses')
    ]).then(([applicationResult, addressesResult]) => {
      let loadedApplication = null
      if (applicationResult.status === 'fulfilled') {
        loadedApplication = applicationResult.value.data.data
        setApplication(loadedApplication)
        if (loadedApplication) {
          const savedDetails = loadedApplication.details || {}
          const inferredStep = savedDetails.payoutMethod
            ? 5
            : savedDetails.pickupAddress
              ? 4
              : savedDetails.shopName
                ? 3
                : 1
          const savedStep = Number(savedDetails.registrationStep) || inferredStep
          setStep(Math.min(onboardingSteps.length - 1, Math.max(0, savedStep - 1)))
          setSaveStatus('saved')
        }
      } else {
        setError(applicationResult.reason.response?.data?.message || 'We could not load your seller application.')
      }

      if (addressesResult.status === 'fulfilled') {
        const addresses = addressesResult.value.data.data.filter(isSantaMariaAddress)
        setSavedAddresses(addresses)
        const currentForm = applicationFormData(loadedApplication, getAuthUser())
        const savedAddressMatch = currentForm.pickupAddress
          ? addresses.find(address => matchesPickupAddress(address, currentForm))
          : null
        const defaultAddress = addresses.find(address => address.isDefault) || addresses[0]
        const initialAddress = savedAddressMatch || (!currentForm.pickupAddress ? defaultAddress : null)
        if (initialAddress) {
          setForm({
            ...currentForm,
            ...pickupAddressFields(initialAddress),
            pickupAddress: formatPickupAddress(pickupAddressFields(initialAddress))
          })
        } else {
          setForm(currentForm)
        }
      } else {
        setAddressesError(addressesResult.reason.response?.data?.message || 'We could not load your saved addresses.')
        if (loadedApplication) setForm(applicationFormData(loadedApplication, getAuthUser()))
      }
    }).finally(() => {
      setLoading(false)
      setAddressesLoading(false)
    })
  }, [])

  const handleShopLogoChange = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setValidatingFiles(true)
    const validationMessage = await validateImageFile(file, { logo: true })
    setValidatingFiles(false)
    if (validationMessage) {
      setFieldErrors(current => ({ ...current, shopLogo: validationMessage }))
      return
    }
    setFiles(current => ({ ...current, shopLogo: file }))
    setRemoveShopLogo(false)
    setFieldErrors(current => ({ ...current, shopLogo: '' }))
    setError('')
  }

  const handleSampleProductPhotosChange = async event => {
    const selectedFiles = Array.from(event.target.files || [])
    event.target.value = ''
    if (selectedFiles.length === 0) return

    if (sampleProductPhotoPreviews.length + selectedFiles.length > 5) {
      setFieldErrors(current => ({
        ...current,
        sampleProductPhotos: 'You can upload a maximum of 5 product photos.'
      }))
      return
    }

    const currentFiles = files.sampleProductPhotos || []
    const fingerprints = new Set(currentFiles.map(file => `${file.name}:${file.size}:${file.lastModified}`))
    if (selectedFiles.some(file => fingerprints.has(`${file.name}:${file.size}:${file.lastModified}`))
      || new Set(selectedFiles.map(file => `${file.name}:${file.size}:${file.lastModified}`)).size !== selectedFiles.length) {
      setFieldErrors(current => ({
        ...current,
        sampleProductPhotos: 'This sample photo has already been selected.'
      }))
      return
    }

    setValidatingFiles(true)
    for (const file of selectedFiles) {
      const validationMessage = await validateImageFile(file)
      if (validationMessage) {
        setFieldErrors(current => ({ ...current, sampleProductPhotos: validationMessage }))
        setValidatingFiles(false)
        return
      }
    }
    setValidatingFiles(false)
    setFiles(current => ({
      ...current,
      sampleProductPhotos: [...(current.sampleProductPhotos || []), ...selectedFiles]
    }))
    setFieldErrors(current => ({ ...current, sampleProductPhotos: '' }))
    setError('')
  }

  const removeShopLogoFile = () => {
    markUnsaved()
    setFiles(current => {
      const { shopLogo: _shopLogo, ...remainingFiles } = current
      return remainingFiles
    })
    setRemoveShopLogo(true)
    setFieldErrors(current => ({ ...current, shopLogo: '' }))
  }

  const removeSamplePhoto = photo => {
    markUnsaved()
    if (photo.savedIndex !== undefined) {
      setRemovedSamplePhotoIndexes(current => [...current, photo.savedIndex])
    } else {
      setFiles(current => ({
        ...current,
        sampleProductPhotos: current.sampleProductPhotos.filter((_, index) => index !== photo.fileIndex)
      }))
    }
    setFieldErrors(current => ({ ...current, sampleProductPhotos: '' }))
  }

  const toggleProductCategory = category => {
    markUnsaved()
    setForm(current => {
      const productCategories = current.productCategories.includes(category)
        ? current.productCategories.filter(selected => selected !== category)
        : [...current.productCategories, category]
      return {
        ...current,
        productCategories,
        category: productCategories[0] || ''
      }
    })
    setFieldErrors(current => ({ ...current, productCategories: '' }))
    setError('')
  }

  const handleChange = event => {
    const { name, value } = event.target
    const isPickupAddress = name === 'pickupAddress'
    setForm(current => {
      const updated = { ...current, [name]: value }
      if (isPickupAddress) {
        Object.assign(updated, pickupAddressFieldsFromText(value))
        if (current.sameAsPickupAddress) updated.storefrontAddress = value
      }
      return updated
    })
    setFieldErrors(current => ({
      ...current,
      [name]: '',
      ...(isPickupAddress ? {
        pickupStreet: '',
        pickupBarangay: '',
        pickupCity: '',
        pickupProvince: '',
        ...(form.sameAsPickupAddress ? { storefrontAddress: '' } : {})
      } : {})
    }))
    setError('')
  }

  const handleSameAsPickupAddressChange = event => {
    const checked = event.target.checked
    setForm(current => ({
      ...current,
      sameAsPickupAddress: checked,
      storefrontAddress: checked ? current.pickupAddress : current.storefrontAddress
    }))
    setFieldErrors(current => ({ ...current, storefrontAddress: '' }))
    setError('')
  }

  const handleDocumentChange = async (event, name) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setValidatingFiles(true)
    const validationMessage = await validateDocumentFile(file)
    setValidatingFiles(false)
    if (validationMessage) {
      setFieldErrors(current => ({ ...current, [name]: validationMessage }))
      return
    }

    setFiles(current => ({ ...current, [name]: file }))
    setRemovedDocuments(current => current.filter(removedName => removedName !== name))
    setFieldErrors(current => ({ ...current, [name]: '' }))
    setError('')
  }

  const handleGovernmentIdChange = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setValidatingFiles(true)
    const validationMessage = await validateDocumentFile(file)
    setValidatingFiles(false)
    if (validationMessage) {
      setFieldErrors(current => ({ ...current, governmentId: validationMessage }))
      return
    }

    setFiles(current => ({ ...current, governmentId: file }))
    setFieldErrors(current => ({ ...current, governmentId: '' }))
    setError('')
  }

  const removeDocument = name => {
    markUnsaved()
    const hadLocalFile = Boolean(files[name])
    setFiles(current => {
      const { [name]: _removedFile, ...remainingFiles } = current
      return remainingFiles
    })
    if (!hadLocalFile && application?.documents?.[name]) {
      setRemovedDocuments(current => current.includes(name) ? current : [...current, name])
    }
    setFieldErrors(current => ({ ...current, [name]: '' }))
  }

  const handleContactNumberChange = event => {
    const contactNumber = event.target.value.replace(/\D/g, '')
    setForm(current => ({ ...current, contactNumber }))
    setError('')
  }

  const focusStepTwoField = name => {
    requestAnimationFrame(() => {
      const field = formRef.current?.querySelector(`[data-validation-field="${name}"]`)
      field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      field?.focus()
    })
  }

  const validateShopProfile = async () => {
    const shopName = form.shopName.trim().replace(/\s+/g, ' ')
    const description = form.description.trim().replace(/\s+/g, ' ')
    const errors = {}
    const validBusinessTypes = businessTypes.map(([value]) => value)

    if (!validBusinessTypes.includes(form.businessType)) {
      errors.businessType = 'Please select your business type.'
    }
    if (!shopName) {
      errors.shopName = 'Shop name is required.'
    } else if (shopName.length < 3) {
      errors.shopName = 'Shop name must contain at least 3 characters.'
    } else if (shopName.length > 50) {
      errors.shopName = 'Shop name cannot exceed 50 characters.'
    } else if (!isAllowedShopName(shopName)) {
      errors.shopName = 'Please enter an appropriate shop name.'
    }
    if (!description) {
      errors.description = 'Shop description is required.'
    } else if (description.length < 20) {
      errors.description = 'Description must contain at least 20 characters.'
    } else if (description.length > 500) {
      errors.description = 'Description cannot exceed 500 characters.'
    } else if (/<[^>]*>/.test(description) || !/[\p{L}\p{N}]/u.test(description)) {
      errors.description = 'Enter a meaningful description using plain text.'
    }
    if (!shopLogoPreview) {
      errors.shopLogo = 'Please upload your shop logo.'
    }
    if (form.productCategories.length === 0) {
      errors.productCategories = 'Please select at least one product category.'
    } else if (new Set(form.productCategories).size !== form.productCategories.length
      || form.productCategories.some(category => !categories.includes(category))) {
      errors.productCategories = 'Invalid product category.'
    }
    if (sampleProductPhotoPreviews.length === 0) {
      errors.sampleProductPhotos = 'Please upload at least one sample product photo.'
    } else if (sampleProductPhotoPreviews.length > 5) {
      errors.sampleProductPhotos = 'You can upload a maximum of 5 product photos.'
    }

    const logoFile = files.shopLogo
    if (logoFile) {
      const validationMessage = await validateImageFile(logoFile, { logo: true })
      if (validationMessage) errors.shopLogo = validationMessage
    }
    for (const photo of files.sampleProductPhotos || []) {
      const validationMessage = await validateImageFile(photo)
      if (validationMessage) {
        errors.sampleProductPhotos = validationMessage
        break
      }
    }

    setForm(current => ({ ...current, shopName, description }))
    setFieldErrors(errors)
    const firstInvalidField = ['businessType', 'shopName', 'description', 'shopLogo', 'productCategories', 'sampleProductPhotos']
      .find(name => errors[name])
    if (firstInvalidField) {
      focusStepTwoField(firstInvalidField)
      return null
    }
    return { shopName, description }
  }

  const saveShopProfileAndContinue = async () => {
    if (saveInFlightRef.current || savingStep) return
    const validationVersion = editVersionRef.current
    const validatedProfile = await validateShopProfile()
    if (!validatedProfile || !formRef.current?.reportValidity()) return
    if (validationVersion !== editVersionRef.current) return

    const body = new FormData()
    body.append('businessType', form.businessType)
    body.append('shopName', validatedProfile.shopName)
    body.append('description', validatedProfile.description)
    form.productCategories.forEach(category => body.append('productCategories[]', category))
    if (files.shopLogo) body.append('shopLogo', files.shopLogo)
    ;(files.sampleProductPhotos || []).forEach(photo => body.append('sampleProductPhotos[]', photo))
    removedSamplePhotoIndexes.forEach(index => body.append('removeSamplePhotoIndexes[]', index))

    const version = beginStepSave()
    if (version === null) return
    let outcome = 'validation'
    setSaveProgress(0)
    try {
      const { data } = await api.post('/seller/application/draft', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: event => {
          if (event.total) setSaveProgress(Math.round((event.loaded / event.total) * 100))
        }
      })
      setApplication(data.data)
      setForm(current => ({
        ...current,
        ...data.data.details,
        shopName: data.data.shopName,
        category: data.data.category
      }))
      setFiles(current => {
        const {
          shopLogo: _shopLogo,
          sampleProductPhotos: _sampleProductPhotos,
          ...remainingFiles
        } = current
        return remainingFiles
      })
      setRemovedSamplePhotoIndexes([])
      setRemoveShopLogo(false)
      setFieldErrors({})
      outcome = 'saved'
    } catch (requestError) {
      outcome = 'failed'
      const validationErrors = requestError.response?.data?.errors
      if (validationErrors) {
        const mappedErrors = Object.entries(validationErrors).reduce((result, [name, messages]) => {
          const field = name.startsWith('productCategories')
            ? 'productCategories'
            : name.startsWith('sampleProductPhotos') || name === 'removeSamplePhotoIndexes'
              ? 'sampleProductPhotos'
              : name
          result[field] ||= messages[0]
          return result
        }, {})
        setFieldErrors(mappedErrors)
        const firstInvalidField = ['businessType', 'shopName', 'description', 'shopLogo', 'productCategories', 'sampleProductPhotos']
          .find(name => mappedErrors[name])
        if (firstInvalidField) focusStepTwoField(firstInvalidField)
      } else {
        setError(requestError.response?.data?.message || 'We could not save your shop profile. Please try again.')
      }
    } finally {
      if (finishStepSave(version, outcome) && outcome === 'saved') setStep(2)
    }
  }

  const validateVerificationStep = async () => {
    const pickupFields = pickupAddressFieldsFromText(form.pickupAddress)
    const pickupAddress = formatPickupAddress(pickupFields)
    const storefrontAddress = form.sameAsPickupAddress
      ? pickupAddress
      : form.storefrontAddress.trim().replace(/\s+/g, ' ')
    const errors = {}
    const requiredDocumentNames = form.businessType === 'physical_store_owner'
      ? ['proofBusinessAddress']
      : ['proofBusinessAddress', 'customerTransactionScreenshots']

    if (!form.pickupAddress.trim()) {
      errors.pickupAddress = 'Pickup / dispatch address is required.'
    } else if (
      !pickupFields.pickupStreet
      || !pickupFields.pickupBarangay
      || !pickupFields.pickupCity
      || !pickupFields.pickupProvince
    ) {
      errors.pickupAddress = 'Include your street, Sta. Maria barangay, municipality, and Bulacan province.'
    } else if (!santaMariaBarangays.includes(pickupFields.pickupBarangay)) {
      errors.pickupAddress = 'Choose a barangay in Sta. Maria, Bulacan.'
    } else {
      const pickupAddressError = validateLocationAddress(pickupAddress, 'Pickup / dispatch address')
      if (pickupAddressError) errors.pickupAddress = pickupAddressError
    }

    if (form.businessType === 'physical_store_owner' && !form.sameAsPickupAddress) {
      const storefrontAddressError = validateLocationAddress(storefrontAddress, 'Storefront address')
      if (storefrontAddressError) errors.storefrontAddress = storefrontAddressError
    }

    if (form.businessType === 'self_owned_business') {
      try {
        const socialShopUrl = new URL(form.shopeeAccount)
        if (!['http:', 'https:'].includes(socialShopUrl.protocol)) {
          errors.shopeeAccount = 'Please provide a valid social shop link.'
        }
      } catch {
        errors.shopeeAccount = 'Please provide a valid social shop link.'
      }
    }

    if (form.businessType === 'physical_store_owner' && !files.businessRegistration) {
      const savedBusinessDocument = ['businessRegistration', 'mayorPermit'].some(name => (
        application?.documents?.[name]
        && !removedDocuments.includes(name)
        && !['rejected', 'resubmission_required'].includes(application?.documentStatuses?.[name])
      ))
      if (!savedBusinessDocument) {
        errors.businessRegistration = 'Please upload a business registration or permit document.'
      }
    }

    for (const name of requiredDocumentNames) {
      const saved = application?.documents?.[name] && !removedDocuments.includes(name)
      const status = application?.documentStatuses?.[name]
      const needsResubmission = ['rejected', 'resubmission_required'].includes(status)
      if (!files[name] && (!saved || needsResubmission)) {
        errors[name] = name === 'proofBusinessAddress'
          ? 'Please upload your proof of residency.'
          : 'Please upload your required business verification document.'
      }
    }

    for (const [name, file] of Object.entries(files)) {
      if (!documents.some(([documentName]) => documentName === name)) continue
      const validationMessage = await validateDocumentFile(file)
      if (validationMessage) errors[name] = validationMessage
    }

    setForm(current => ({
      ...current,
      ...pickupFields,
      pickupAddress,
      storefrontAddress
    }))
    setFieldErrors(errors)
    const firstInvalidField = [
      'pickupAddress',
      'proofBusinessAddress',
      'storefrontAddress',
      'shopeeAccount',
      'businessRegistration',
      'customerTransactionScreenshots'
    ].find(name => errors[name])
    if (firstInvalidField) {
      focusStepTwoField(firstInvalidField)
      return null
    }
    return { ...pickupFields, pickupAddress, storefrontAddress }
  }

  const saveVerificationAndContinue = async () => {
    if (saveInFlightRef.current || savingStep || validatingFiles) return
    const validationVersion = editVersionRef.current
    setValidatingFiles(true)
    const validatedAddress = await validateVerificationStep()
    setValidatingFiles(false)
    if (!validatedAddress || !formRef.current?.reportValidity()) return
    if (validationVersion !== editVersionRef.current) return

    const body = new FormData()
    body.append('businessType', form.businessType)
    body.append('shopName', form.shopName.trim().replace(/\s+/g, ' '))
    body.append('description', form.description.trim().replace(/\s+/g, ' '))
    form.productCategories.forEach(category => body.append('productCategories[]', category))
    body.append('pickupAddress', validatedAddress.pickupAddress)
    body.append('pickupStreet', validatedAddress.pickupStreet)
    body.append('pickupBarangay', validatedAddress.pickupBarangay)
    body.append('pickupCity', validatedAddress.pickupCity)
    body.append('pickupProvince', validatedAddress.pickupProvince)
    body.append('sameAsPickupAddress', form.sameAsPickupAddress ? '1' : '0')
    body.append('storefrontAddress', validatedAddress.storefrontAddress)
    if (form.businessType === 'self_owned_business') {
      body.append('shopeeAccount', form.shopeeAccount || '')
    }
    Object.entries(files).forEach(([name, file]) => {
      if (documents.some(([documentName]) => documentName === name) && file) {
        body.append(name, file)
      }
    })
    removedDocuments.forEach(name => body.append('removeDocuments[]', name))

    const version = beginStepSave()
    if (version === null) return
    let outcome = 'validation'
    setSaveProgress(0)
    try {
      const { data } = await api.post('/seller/application/draft', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: event => {
          if (event.total) setSaveProgress(Math.round((event.loaded / event.total) * 100))
        }
      })
      setApplication(data.data)
      setForm(current => ({ ...current, ...data.data.details }))
      setFiles(current => {
        const remainingFiles = { ...current }
        documents.forEach(([name]) => delete remainingFiles[name])
        return remainingFiles
      })
      setRemovedDocuments([])
      setFieldErrors({})
      outcome = 'saved'
    } catch (requestError) {
      outcome = 'failed'
      const validationErrors = requestError.response?.data?.errors
      if (validationErrors) {
        const mappedErrors = Object.entries(validationErrors).reduce((result, [name, messages]) => {
          const field = name.startsWith('pickup')
            ? 'pickupAddress'
            : name.startsWith('removeDocuments')
              ? 'proofBusinessAddress'
              : name
          result[field] ||= messages[0]
          return result
        }, {})
        setFieldErrors(mappedErrors)
        const firstInvalidField = [
          'pickupAddress',
          'proofBusinessAddress',
          'storefrontAddress',
          'shopeeAccount',
          'businessRegistration',
          'customerTransactionScreenshots'
        ].find(name => mappedErrors[name])
        if (firstInvalidField) focusStepTwoField(firstInvalidField)
      } else {
        setError(requestError.response?.data?.message || 'We could not save your location and verification details.')
      }
    } finally {
      if (finishStepSave(version, outcome) && outcome === 'saved') setStep(3)
    }
  }

  const saveProgressAndContinue = async completedStep => {
    const version = beginStepSave()
    if (version === null) return

    const body = new FormData()
    body.append('completedStep', String(completedStep))
    if (completedStep === 1) {
      for (const name of [
        'firstName',
        'middleName',
        'lastName',
        'dateOfBirth',
        'gender',
        'emailAddress',
        'contactNumber',
        'governmentIdType'
      ]) {
        body.append(name, form[name] || '')
      }
      if (files.governmentId) body.append('governmentId', files.governmentId)
    } else {
      for (const name of [
        'payoutMethod',
        'payoutAccountName',
        'payoutAccountNumber'
      ]) {
        body.append(name, form[name] || '')
      }
      body.append('payoutBank', 'GCash')
      form.fulfillmentOptions.forEach(option => body.append('fulfillmentOptions[]', option))
    }

    let outcome = 'failed'
    try {
      const { data } = await api.post('/seller/application/progress', body, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      setApplication(data.data)
      setForm(current => ({ ...current, ...data.data.details }))
      if (completedStep === 1 && files.governmentId) {
        setFiles(current => {
          const { governmentId: _governmentId, ...remainingFiles } = current
          return remainingFiles
        })
      }
      setFieldErrors({})
      outcome = 'saved'
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      if (validationErrors) {
        const mappedErrors = Object.entries(validationErrors).reduce((result, [name, messages]) => {
          const field = name.startsWith('fulfillmentOptions')
            ? 'fulfillmentOptions'
            : name
          result[field] ||= messages[0]
          return result
        }, {})
        setFieldErrors(current => ({ ...current, ...mappedErrors }))
        const firstInvalidField = Object.keys(mappedErrors)[0]
        if (firstInvalidField && firstInvalidField !== 'fulfillmentOptions') {
          focusStepTwoField(firstInvalidField)
        }
        setError('Please correct the highlighted fields before continuing.')
      } else {
        setError(requestError.response?.data?.message || 'We could not save your registration progress. Please try again.')
      }
    } finally {
      if (finishStepSave(version, outcome) && outcome === 'saved') setStep(completedStep)
    }
  }

  const selectGovernmentIdType = value => {
    if (form.governmentIdType !== value) markUnsaved()
    setForm(current => ({ ...current, governmentIdType: value }))
    setFieldErrors(current => ({ ...current, governmentIdType: '' }))
    setGovernmentIdTypeOpen(false)
    setError('')
    governmentIdTypeButtonRef.current?.focus()
  }

  const handleGovernmentIdTypeKeyDown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setGovernmentIdTypeOpen(true)
    }
  }

  const handleGovernmentIdOptionKeyDown = (event, index) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (index + direction + governmentIdTypes.length) % governmentIdTypes.length
      governmentIdOptionRefs.current[nextIndex]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const nextIndex = event.key === 'Home' ? 0 : governmentIdTypes.length - 1
      governmentIdOptionRefs.current[nextIndex]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setGovernmentIdTypeOpen(false)
      governmentIdTypeButtonRef.current?.focus()
    }
  }

  const handleSubmit = async event => {
    event.preventDefault()
    if (submitInFlightRef.current) return
    if (step < onboardingSteps.length - 1) {
      handleContinue()
      return
    }
    if (!form.termsAccepted) {
      setError('Confirm the seller agreement before submitting your application.')
      return
    }
    submitInFlightRef.current = true
    setError('')
    setSubmitting(true)
    const body = new FormData()
    const applicationForm = {
      ...form,
      payoutBank: 'GCash',
      shopPhone: form.contactNumber,
      shopEmail: form.emailAddress
    }
    Object.entries(applicationForm).forEach(([name, value]) => {
      if (name === 'productCategories' || name === 'fulfillmentOptions') {
        value.forEach(option => body.append(`${name}[]`, option))
      } else if (typeof value === 'boolean') {
        body.append(name, value ? '1' : '0')
      } else {
        body.append(name, value ?? '')
      }
    })
    Object.entries(files).forEach(([name, file]) => {
      if (name === 'sampleProductPhotos') {
        file.forEach(photo => body.append('sampleProductPhotos[]', photo))
      } else if (file) {
        body.append(name, file)
      }
    })

    try {
      const { data } = await api.post('/seller/application', body, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      setApplication(data.data)
      setFiles({})
      setStep(0)
      submittedRef.current = true
      unsavedChangesRef.current = false
      setHasUnsavedChanges(false)
      setSaveStatus('saved')
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      const firstValidationError = validationErrors
        ? Object.values(validationErrors).flat()[0]
        : null
      setError(
        firstValidationError ||
        requestError.response?.data?.message ||
        'We could not submit your application. Check the form and try again.'
      )
    } finally {
      submitInFlightRef.current = false
      setSubmitting(false)
    }
  }

  const handleContinue = async () => {
    if (savingStep || validatingFiles || saveInFlightRef.current) return
    const validationVersion = editVersionRef.current
    setError('')
    if (step === 0 && (!form.dateOfBirth || form.dateOfBirth > maximumBirthDate)) {
      setError('You must be at least 18 years old to apply as a seller.')
      return
    }
    if (step === 0 && !/^[0-9]{11}$/.test(form.contactNumber)) {
      setError('Enter a contact number using exactly 11 digits.')
      return
    }
    if (step === 0 && !form.governmentIdType) {
      setError('Choose a valid government ID type to continue.')
      return
    }
    const governmentIdStatus = application?.documentStatuses?.governmentId
    const savedGovernmentIdIsValid = application?.documents?.governmentId
      && !['rejected', 'resubmission_required'].includes(governmentIdStatus)
    const governmentIdTypeChanged = application?.details?.governmentIdType
      && form.governmentIdType !== application.details.governmentIdType
    if (step === 0 && !files.governmentId && (!savedGovernmentIdIsValid || governmentIdTypeChanged)) {
      setError('Upload a photo or scan of your government ID to continue.')
      setFieldErrors(current => ({ ...current, governmentId: 'Please upload a government ID.' }))
      return
    }
    if (step === 0 && files.governmentId) {
      setValidatingFiles(true)
      const validationMessage = await validateDocumentFile(files.governmentId)
      setValidatingFiles(false)
      if (validationVersion !== editVersionRef.current) return
      if (validationMessage) {
        setFieldErrors(current => ({ ...current, governmentId: validationMessage }))
        return
      }
    }
    if (step === 0 && !formRef.current?.reportValidity()) return
    if (step === 1) {
      await saveShopProfileAndContinue()
      return
    }
    if (step === 2) {
      await saveVerificationAndContinue()
      return
    }
    if (step === 3 && form.fulfillmentOptions.length === 0) {
      setError('Choose at least one fulfillment option to continue.')
      return
    }
    if (!formRef.current?.reportValidity()) return
    if (step === 0) {
      await saveProgressAndContinue(1)
      return
    }
    if (step === 3) {
      await saveProgressAndContinue(4)
      return
    }
  }

  const renderField = (name, label, type = 'text', required = true) => {
    const fieldError = fieldErrors[name]
    return (
      <label key={name}>
        <span className="seller-onboarding-field-label">
          {label}{required && <b className="seller-required-mark"> *</b>}
        </span>
        {name === 'category' ? (
        <select name={name} value={form[name]} onChange={handleChange} required={required}>
          <option value="">Choose a category</option>
          {categories.map(category => <option key={category}>{category}</option>)}
        </select>
        ) : name === 'registrationType' ? (
        <select name={name} value={form[name]} onChange={handleChange} required={required}>
          <option value="dti">Sole proprietorship (DTI)</option>
          <option value="sec">Partnership or corporation (SEC)</option>
        </select>
        ) : (
        <input
          name={name}
          type={type}
          value={form[name]}
          onChange={name === 'contactNumber' ? handleContactNumberChange : handleChange}
          required={required}
          disabled={name === 'storefrontAddress' && form.sameAsPickupAddress}
          max={type === 'date' ? maximumBirthDate : undefined}
          minLength={name === 'shopName' ? 3 : ['pickupAddress', 'storefrontAddress'].includes(name) ? 10 : undefined}
          maxLength={name === 'shopName' ? 50 : name === 'pickupStreet' ? 180 : name === 'contactNumber' ? 15 : name === 'payoutAccountNumber' ? 120 : 255}
          pattern={name === 'contactNumber' || name === 'shopPhone' ? '[0-9]{11}' : undefined}
          inputMode={name === 'contactNumber' ? 'numeric' : undefined}
          placeholder={
            name === 'contactNumber'
              ? '09xxxxxxxxx'
              : name === 'payoutAccountName'
                ? 'Name registered to your GCash account'
                : name === 'payoutAccountNumber'
                  ? '0917 842 3910'
                  : ['pickupAddress', 'storefrontAddress'].includes(name)
                        ? 'Street, Barangay, Sta. Maria, Bulacan'
                    : undefined
          }
          list={name === 'pickupAddress' && savedAddresses.length > 0 ? 'seller-pickup-address-options' : undefined}
          className={fieldError ? 'invalid' : ''}
          data-validation-field={name}
          aria-invalid={Boolean(fieldError)}
          autoComplete={name === 'emailAddress' || name === 'shopEmail'
            ? 'email'
            : name === 'contactNumber' || name === 'shopPhone'
              ? 'tel'
              : undefined}
        />
        )}
        {fieldError && <small className="seller-field-error" role="alert">{fieldError}</small>}
      </label>
    )
  }

  const renderDocumentField = ([name, label], aliases = []) => {
    const required = ['governmentId', 'proofBusinessAddress'].includes(name)
      || (form.businessType === 'self_owned_business'
        ? name === 'customerTransactionScreenshots'
        : name === 'businessRegistration')
    const savedName = [name, ...aliases].find(documentName => (
      application?.documents?.[documentName] && !removedDocuments.includes(documentName)
    ))
    const savedDocument = Boolean(savedName)
    const uploadedFile = files[name]
    const status = application?.documentStatuses?.[savedName]
      || (savedDocument ? 'pending_verification' : '')
    const statusLabel = {
      uploaded: 'Uploaded',
      pending_verification: 'Pending Verification',
      under_review: 'Under Review',
      verified: 'Verified',
      rejected: 'Rejected',
      resubmission_required: 'Resubmission Required'
    }[status]

    return (
      <div
        className={`seller-file-field seller-verification-document${fieldErrors[name] ? ' has-error' : ''}`}
        key={name}
        data-validation-field={name}
        tabIndex={-1}
      >
        <span>{label}{required && <b className="seller-required-mark"> *</b>}</span>
        <div className="seller-document-upload-row">
          <span className="seller-document-file-name">
            <FileImage size={13} aria-hidden="true" />
            {uploadedFile?.name || (savedDocument ? application?.documentNames?.[savedName] || 'Previously uploaded' : 'No file selected')}
          </span>
          <input
            id={`seller-document-${name}`}
            className="seller-visually-hidden"
            type="file"
            name={name}
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={event => handleDocumentChange(event, name)}
            disabled={savingStep || validatingFiles}
          />
          <label className="seller-document-picker" htmlFor={`seller-document-${name}`}>
            {name === 'proofBusinessAddress'
              ? uploadedFile || savedDocument ? 'Upload New' : 'Upload'
              : name === 'businessRegistration'
                ? uploadedFile || savedDocument ? 'Change File' : 'Upload'
                : uploadedFile || savedDocument ? 'Replace' : 'Upload'}
          </label>
          {(uploadedFile || savedDocument) && (
            <button
              type="button"
              className="seller-document-remove"
              onClick={() => removeDocument(uploadedFile ? name : savedName)}
              disabled={savingStep || validatingFiles}
            >
              Remove
            </button>
          )}
        </div>
        {(uploadedFile || savedDocument) && (
          <small className="seller-document-status" role="status">
            {uploadedFile ? 'Ready to upload' : statusLabel || 'Uploaded'}
          </small>
        )}
        {fieldErrors[name] && <small className="seller-field-error" role="alert">{fieldErrors[name]}</small>}
      </div>
    )
  }

  const ownerName = [
    form.firstName,
    form.middleName,
    form.lastName
  ].filter(Boolean).join(' ')
  const storefrontLocation = form.businessType === 'physical_store_owner'
    ? form.sameAsPickupAddress ? form.pickupAddress : form.storefrontAddress
    : form.pickupAddress
  const uploadedDocumentName = name => (
    files[name]?.name
      || (application?.documents?.[name] ? application.documentNames?.[name] || 'Previously uploaded' : 'Missing')
  )
  const businessTypeLabel = businessTypes.find(([value]) => value === form.businessType)?.[1] || 'Not provided'
  const payoutMethodLabel = 'GCash'
  const selectedFulfillmentLabels = form.fulfillmentOptions
    .map(option => ({ delivery: 'Delivery', store_pickup: 'Store Pickup' }[option] || option))
    .join(', ') || 'Not provided'
  const storefrontAddressLabel = form.sameAsPickupAddress
    ? form.pickupAddress
    : form.storefrontAddress
  const governmentIdFileName = uploadedDocumentName('governmentId')
  const residencyProofFileName = uploadedDocumentName('proofBusinessAddress')
  const businessPermitFileName = [
    uploadedDocumentName('businessRegistration'),
    uploadedDocumentName('mayorPermit')
  ].find(name => name !== 'Missing') || 'Not provided'
  const dateOfBirthLabel = form.dateOfBirth
    ? new Date(`${form.dateOfBirth}T00:00:00`).toLocaleDateString('en-GB')
    : 'Not provided'
  const submittedAtValue = application?.details?.termsAcceptedAt
  const submittedAt = submittedAtValue ? new Date(submittedAtValue) : null
  const submittedAtIsValid = submittedAt && !Number.isNaN(submittedAt.getTime())
  const submittedAtLabel = submittedAtIsValid
    ? submittedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Date unavailable'
  const applicationReference = application?.id
    ? `TKL-${submittedAtIsValid ? submittedAt.getFullYear() + '-' : ''}${String(application.id).padStart(5, '0')}`
    : 'Unavailable'

  if (loading) {
    return <PageLoader label="Loading your seller application" />
  }

  if (application?.status === 'approved') {
    return (
      <div className="seller-onboarding-page">
        <SellerApplicationHeader />
        <main className="seller-onboarding-container">
        <section className="seller-status-card">
          <CheckCircle2 size={42} />
          <span className="seller-eyebrow">APPLICATION APPROVED</span>
          <h1>Welcome, {application.shopName}!</h1>
          <p>Your shop is ready. Start listing products and managing your seller account.</p>
          <Link className="seller-primary-button" to="/seller">Open seller dashboard</Link>
        </section>
        </main>
      </div>
    )
  }

  if (application?.status === 'pending') {
    return (
      <div className="seller-onboarding-page">
        <SellerApplicationHeader compact />
        <main className="seller-onboarding-container seller-submission-container">
          <header className="seller-onboarding-intro">
            <h1>Become a Local Seller</h1>
            <p>Register your account and join our local marketplace.</p>
          </header>

          <nav className="seller-onboarding-stepper seller-submitted-stepper" aria-label="Seller application progress">
            {onboardingSteps.map((label, index) => (
              <div className="seller-submitted-step" key={label}>
                <span><Check size={11} aria-hidden="true" /></span>
                <span className="seller-onboarding-step-label">
                  <small>STEP {index + 1}</small>
                  <strong>{label}</strong>
                </span>
              </div>
            ))}
          </nav>

          <div className="seller-onboarding-layout seller-submission-layout">
            <section className="seller-submission-status-card">
              <header className="seller-submission-heading">
                <span className="seller-submission-status-icon"><CheckCircle2 size={20} /></span>
                <div>
                  <span className="seller-submission-pending-badge">APPLICATION SUBMITTED</span>
                  <h2>Your Seller Application is Under Review</h2>
                  <p>
                    We received your documents for <strong>{form.shopName || 'your shop'}</strong>.
                    Verification usually takes 1–2 business days.
                  </p>
                </div>
              </header>

              <div className="seller-submission-guidance">
                <article className="seller-submission-guidance-available">
                  <header><CheckCircle2 size={14} /><span>AVAILABLE NOW</span></header>
                  <h3>Prepare &amp; Fix Your Products</h3>
                  <ul>
                    <li><CheckCircle2 size={11} />Upload product photos, prices, and descriptions</li>
                    <li><CheckCircle2 size={11} />Set stock counts, variants, and categories</li>
                    <li><CheckCircle2 size={11} />Refine your shop profile before going live</li>
                  </ul>
                </article>
                <article className="seller-submission-guidance-locked">
                  <header><Clock3 size={14} /><span>LOCKED UNTIL APPROVED</span></header>
                  <h3>Selling &amp; Live Checkout</h3>
                  <ul>
                    <li><Clock3 size={11} />Your shop stays hidden from buyers while in review</li>
                    <li><Clock3 size={11} />Orders and GCash payouts unlock after approval</li>
                    <li><Clock3 size={11} />We’ll notify you when a decision is available</li>
                  </ul>
                </article>
              </div>

              <dl className="seller-submission-meta">
                <div>
                  <dt>APPLICATION ID</dt>
                  <dd>{applicationReference}</dd>
                </div>
                <div>
                  <dt>REVIEW STATUS</dt>
                  <dd className="seller-submission-review-status">Under Review (1–2 days)</dd>
                </div>
                <div>
                  <dt>SUBMITTED ON</dt>
                  <dd>{submittedAtLabel}</dd>
                </div>
              </dl>

              <footer className="seller-submission-actions">
                <button
                  type="button"
                  className="seller-submission-view-button"
                  aria-haspopup="dialog"
                  onClick={() => setShowSubmittedDetails(true)}
                >
                  View Application
                </button>
                <Link className="seller-submission-dashboard-button" to="/seller">
                  <Store size={13} aria-hidden="true" />
                  Go to Seller Dashboard
                </Link>
              </footer>
            </section>

            <aside className="seller-onboarding-sidebar">
              <section className="seller-storefront-preview">
                <header>
                  <span><Eye size={14} /> LIVE STOREFRONT PREVIEW</span>
                  <b>Auto-Updating</b>
                </header>
                <div className="seller-storefront-banner">
                  <span>{businessTypes.find(([value]) => value === form.businessType)?.[1].replace(/\s+\(.+\)$/, '') || 'No picked business type yet'}</span>
                </div>
                <div className="seller-storefront-details">
                  <div className="seller-storefront-avatar">
                    {shopLogoPreview ? <img src={shopLogoPreview} alt="" /> : <Store size={22} />}
                  </div>
                  <span className="seller-storefront-new">New Seller</span>
                  <h3>{form.shopName || 'Shop Name'}</h3>
                  <p className="seller-storefront-location">
                    <MapPin size={13} /> {storefrontLocation || 'Shop location'}
                  </p>
                  <p className="seller-storefront-description">{form.description || 'Shop description'}</p>
                  <div className="seller-storefront-categories">
                    {form.productCategories.length
                      ? form.productCategories.map(category => (
                        <span className="seller-storefront-category" key={category}>{displayCategory(category)}</span>
                      ))
                      : <span className="seller-storefront-category">+ Add a category</span>}
                  </div>
                  <dl>
                    <div><dt>Owner:</dt><dd>{ownerName || 'Not provided'}</dd></div>
                    <div><dt>Fulfillment:</dt><dd>Delivery</dd></div>
                  </dl>
                </div>
              </section>

              <section className="seller-fee-preview">
                <h3>Transparent Seller Fee Rates</h3>
                <p><strong>3.00%</strong> Transaction Fee: 2.30% HitPay Gateway + 0.70% Tuklas Web</p>
                <p><strong>6.12%</strong> Commission Fee: Applied only on completed orders</p>
              </section>
            </aside>
          </div>
        </main>
        <Modal
          isOpen={showSubmittedDetails}
          onClose={() => setShowSubmittedDetails(false)}
          className="seller-application-details-modal"
          title={(
            <span className="seller-application-details-title">
              <span className="seller-application-details-badge">Under Review</span>
              <span>Submitted Seller Application</span>
            </span>
          )}
        >
          <div className="seller-application-details-summary">
            <span>Submitted on {submittedAtLabel}</span>
            <span><CheckCircle2 size={12} aria-hidden="true" /> Read-only snapshot while under review</span>
          </div>

          <div className="seller-application-details-sections">
            <section className="seller-application-details-section">
              <h3>1. Account &amp; Contact Info</h3>
              <dl className="seller-application-details-grid">
                <div><dt>Full Name:</dt><dd>{ownerName || 'Not provided'}</dd></div>
                <div><dt>Date of Birth:</dt><dd>{dateOfBirthLabel}</dd></div>
                <div><dt>Email:</dt><dd>{form.emailAddress || 'Not provided'}</dd></div>
                <div><dt>Contact Number:</dt><dd>{form.contactNumber || 'Not provided'}</dd></div>
                <div className="seller-application-details-wide">
                  <dt>Government ID:</dt>
                  <dd>{form.governmentIdType || 'Not provided'} — <span className="seller-application-file-name">{governmentIdFileName}</span></dd>
                </div>
              </dl>
            </section>

            <section className="seller-application-details-section">
              <h3>2. Shop Profile &amp; Business Type</h3>
              <dl className="seller-application-details-grid">
                <div className="seller-application-details-wide">
                  <dt>Shop Name:</dt><dd>{form.shopName || 'Not provided'} <span className="seller-application-details-muted">({businessTypeLabel})</span></dd>
                </div>
                <div className="seller-application-details-wide">
                  <dt>Categories:</dt>
                  <dd className="seller-application-category-list">
                    {form.productCategories.map(displayCategory).join(', ') || 'Not provided'}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="seller-application-details-section">
              <h3>3. Location &amp; Verification Documents</h3>
              <dl className="seller-application-details-grid">
                <div className="seller-application-details-wide">
                  <dt>Pickup Address:</dt><dd>{form.pickupAddress || 'Not provided'}</dd>
                </div>
                <div className="seller-application-details-wide">
                  <dt>Storefront Address:</dt><dd>{storefrontAddressLabel || 'Not provided'}</dd>
                </div>
                <div>
                  <dt>Residency Proof:</dt><dd className="seller-application-file-name">{residencyProofFileName}</dd>
                </div>
                <div>
                  <dt>Business Permit / DTI:</dt><dd className="seller-application-file-name">{businessPermitFileName}</dd>
                </div>
              </dl>
            </section>

            <section className="seller-application-details-section">
              <h3>4. Payout &amp; Fulfillment Setup</h3>
              <dl className="seller-application-details-grid">
                <div className="seller-application-details-wide">
                  <dt>Payout Method:</dt>
                  <dd>{payoutMethodLabel} — {form.payoutAccountName || ownerName || 'Not provided'} ({form.payoutAccountNumber || form.contactNumber || 'Not provided'})</dd>
                </div>
                <div className="seller-application-details-wide">
                  <dt>Fulfillment Options:</dt><dd>{selectedFulfillmentLabels}</dd>
                </div>
              </dl>
            </section>
          </div>
        </Modal>
      </div>
    )
  }

  return (
    <div className="seller-onboarding-page">
      <SellerApplicationHeader />
      <main className="seller-onboarding-container">
        <header className="seller-onboarding-intro">
          <h1>{application?.status === 'rejected' ? 'Update your seller application' : 'Become a Local Seller'}</h1>
          <p>Register your account and join our local marketplace.</p>
        </header>

        {(application?.status === 'rejected' || (application?.status === 'draft' && application?.reviewerNote)) && (
          <div className="seller-alert" role="status">
            <strong>Changes requested:</strong> {application.reviewerNote || 'Please review your details and submit the application again.'}
          </div>
        )}

        <nav className="seller-onboarding-stepper" aria-label="Seller application progress">
          {onboardingSteps.map((label, index) => (
            <button
              type="button"
              key={label}
              className={index === step ? 'active' : index < step ? 'complete' : ''}
              onClick={() => index < step && setStep(index)}
              disabled={savingStep || submitting || index >= step}
              aria-current={index === step ? 'step' : undefined}
            >
              <span>{index < step ? <CheckCircle2 size={15} /> : index + 1}</span>
              <span className="seller-onboarding-step-label">
                <small>STEP {index + 1}</small>
                <strong>{label}</strong>
              </span>
            </button>
          ))}
        </nav>

        {error && <p className="seller-alert" role="alert">{error}</p>}

        <div className="seller-onboarding-layout">
          <form
            ref={formRef}
            className="seller-onboarding-form"
            aria-busy={savingStep || submitting}
            onChange={markUnsaved}
            onSubmit={handleSubmit}
          >
            <section className="seller-onboarding-card">
              <header className="seller-onboarding-card-header">
                <span>STEP {step + 1} OF {onboardingSteps.length}</span>
                <h2>{[
                  'Account & Contact Info',
                  'Shop Profile & Business Type',
                  'Location & Verification',
                  'Payout & Delivery Setup',
                  'Review & Seller Agreement'
                ][step]}</h2>
                <p>{[
                  'Autofilled from your buyer account (editable) — Full name, verification mobile number, and valid Government ID.',
                  'Choose your business type and add the details customers will see on your storefront.',
                  'Pickup or dispatch address and proof of residency, with documents tailored to your business.',
                  'Add your GCash account details and choose your delivery option.',
                  'Summary of your autofilled information and uploaded data, plus the seller terms and conditions.'
                ][step]}</p>
              </header>

              <fieldset className="seller-onboarding-card-body" disabled={savingStep || submitting}>
                {step === 0 && (
                  <>
                    <div className="seller-onboarding-field-grid three-columns">
                      {renderField('firstName', 'First Name')}
                      {renderField('middleName', 'Middle Name (Optional)', 'text', false)}
                      {renderField('lastName', 'Last Name')}
                      {renderField('dateOfBirth', 'Date of Birth', 'date')}
                      <fieldset className="seller-gender-field">
                        <legend>Gender (Optional)</legend>
                        {[
                          ['male', 'Male'],
                          ['female', 'Female'],
                          ['prefer_not_to_say', 'Prefer not to say']
                        ].map(([value, label]) => (
                          <label key={value}>
                            <input
                              type="radio"
                              name="gender"
                              value={value}
                              checked={form.gender === value}
                              onChange={handleChange}
                            />
                            {label}
                          </label>
                        ))}
                      </fieldset>
                      {renderField('emailAddress', 'Email Address', 'email')}
                      {renderField('contactNumber', 'Contact Number', 'tel')}
                    </div>
                    <div className="seller-onboarding-document-block seller-government-id-block">
                      <div className="seller-government-id-fields">
                        <div className="seller-id-type-field" ref={governmentIdTypeRef}>
                          <span className="seller-id-field-label">Valid Government ID Type <b>*</b></span>
                          <button
                            ref={governmentIdTypeButtonRef}
                            type="button"
                            className={`seller-id-type-trigger${governmentIdTypeOpen ? ' open' : ''}`}
                            role="combobox"
                            aria-label="Valid Government ID Type"
                            aria-haspopup="listbox"
                            aria-expanded={governmentIdTypeOpen}
                            aria-controls="seller-government-id-options"
                            aria-required="true"
                            aria-invalid={Boolean(fieldErrors.governmentIdType)}
                            onClick={() => setGovernmentIdTypeOpen(open => !open)}
                            onKeyDown={handleGovernmentIdTypeKeyDown}
                          >
                            <IdCard size={14} aria-hidden="true" />
                            <span>{form.governmentIdType || 'Select an ID type'}</span>
                            <ChevronDown size={13} aria-hidden="true" />
                          </button>
                          {governmentIdTypeOpen && (
                            <div
                              className="seller-id-type-options"
                              id="seller-government-id-options"
                              role="listbox"
                              aria-label="Government ID types"
                            >
                              {governmentIdTypes.map((idType, index) => (
                                <button
                                  ref={element => { governmentIdOptionRefs.current[index] = element }}
                                  type="button"
                                  role="option"
                                  aria-selected={form.governmentIdType === idType}
                                  className={form.governmentIdType === idType ? 'selected' : ''}
                                  key={idType}
                                  onClick={() => selectGovernmentIdType(idType)}
                                  onKeyDown={event => handleGovernmentIdOptionKeyDown(event, index)}
                                >
                                  <span>{idType}</span>
                                  {form.governmentIdType === idType && <Check size={14} aria-hidden="true" />}
                                </button>
                              ))}
                            </div>
                          )}
                          {fieldErrors.governmentIdType && (
                            <small className="seller-field-error" role="alert">{fieldErrors.governmentIdType}</small>
                          )}
                        </div>

                        <div className="seller-government-id-upload">
                          <span className="seller-id-field-label">Upload Government ID Photo <b>*</b></span>
                          <input
                            ref={governmentIdInputRef}
                            className="seller-visually-hidden"
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            aria-label="Upload Government ID Photo"
                            onClick={event => { event.currentTarget.value = '' }}
                            onChange={event => {
                              handleGovernmentIdChange(event)
                            }}
                          />
                          <div className="seller-government-id-file">
                            <FileImage size={13} aria-hidden="true" />
                            <span title={files.governmentId?.name}>
                              {files.governmentId?.name || (
                                application?.documents?.governmentId ? 'Previously uploaded' : 'No file selected'
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => governmentIdInputRef.current?.click()}
                            >
                              {files.governmentId || application?.documents?.governmentId ? 'Replace' : 'Upload'}
                            </button>
                          </div>
                          {fieldErrors.governmentId && (
                            <small className="seller-field-error" role="alert">{fieldErrors.governmentId}</small>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {step === 1 && (
                  <div className="seller-shop-profile-step">
                    <fieldset
                      className={`seller-business-type-fieldset${fieldErrors.businessType ? ' has-error' : ''}`}
                      data-validation-field="businessType"
                      tabIndex={-1}
                    >
                      <legend>Business Type <b>*</b></legend>
                      <div className="seller-business-type-options">
                        {businessTypes.map(([value, label, description], index) => (
                          <label
                            key={value}
                            className={form.businessType === value ? 'selected' : ''}
                          >
                            <input
                              type="radio"
                              name="businessType"
                              value={value}
                              checked={form.businessType === value}
                              required={index === 0}
                              onChange={handleChange}
                            />
                            <span className="seller-business-type-copy">
                              <strong>{label}</strong>
                              <small>{description}</small>
                            </span>
                            <span className="seller-business-type-indicator" aria-hidden="true" />
                          </label>
                        ))}
                      </div>
                      {fieldErrors.businessType && <small className="seller-field-error" role="alert">{fieldErrors.businessType}</small>}
                    </fieldset>

                    <div className="seller-shop-profile-fields">
                      <div
                        className={`seller-logo-field${fieldErrors.shopLogo ? ' has-error' : ''}`}
                        data-validation-field="shopLogo"
                        tabIndex={-1}
                      >
                        <input
                          ref={shopLogoInputRef}
                          className="seller-visually-hidden"
                          type="file"
                          name="shopLogo"
                          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                          disabled={savingStep || validatingFiles}
                          onChange={handleShopLogoChange}
                        />
                        <button
                          type="button"
                          className="seller-logo-upload"
                          onClick={() => shopLogoInputRef.current?.click()}
                          disabled={savingStep || validatingFiles}
                          aria-label={shopLogoPreview ? 'Replace shop logo' : 'Upload shop logo'}
                        >
                          {shopLogoPreview
                            ? <img src={shopLogoPreview} alt="Shop logo preview" />
                            : <Store size={25} />}
                          <strong>{files.shopLogo ? 'Replace Logo' : shopLogoPreview ? 'Logo Uploaded' : 'Upload Logo'}</strong>
                          <small>JPG or PNG · Max 5 MB · 300 × 300 recommended</small>
                        </button>
                        {shopLogoPreview && (
                          <button
                            type="button"
                            className="seller-logo-remove"
                            onClick={removeShopLogoFile}
                            disabled={savingStep || validatingFiles}
                          >
                            <X size={11} /> Remove
                          </button>
                        )}
                        {fieldErrors.shopLogo && <small className="seller-field-error" role="alert">{fieldErrors.shopLogo}</small>}
                      </div>
                      <div className="seller-shop-profile-inputs">
                        {renderField('shopName', 'Shop Name')}
                        <label className={`seller-onboarding-description${fieldErrors.description ? ' has-error' : ''}`}>
                          <span className="seller-onboarding-field-label">Shop Description <b className="seller-required-mark">*</b></span>
                          <textarea
                            name="description"
                            value={form.description}
                            onChange={handleChange}
                            minLength={20}
                            maxLength={500}
                            rows={3}
                            required
                            placeholder="Tell customers about your shop."
                            className={fieldErrors.description ? 'invalid' : ''}
                            data-validation-field="description"
                            aria-invalid={Boolean(fieldErrors.description)}
                          />
                          <span className="seller-description-counter">{Array.from(form.description).length}/500</span>
                          {fieldErrors.description && <small className="seller-field-error" role="alert">{fieldErrors.description}</small>}
                        </label>
                      </div>
                    </div>

                    <fieldset
                      className={`seller-product-category-fieldset${fieldErrors.productCategories ? ' has-error' : ''}`}
                      data-validation-field="productCategories"
                      tabIndex={-1}
                    >
                      <legend>Product Categories <b>*</b></legend>
                      <div className="seller-product-category-chips">
                        {categories.map(category => {
                          const selected = form.productCategories.includes(category)
                          return (
                            <button
                              type="button"
                              key={category}
                              className={selected ? 'selected' : ''}
                              aria-pressed={selected}
                              onClick={() => toggleProductCategory(category)}
                            >
                              {selected
                                ? <CheckCircle2 size={12} aria-hidden="true" />
                                : <span aria-hidden="true">+</span>}
                              {displayCategory(category)}
                            </button>
                          )
                        })}
                      </div>
                      {fieldErrors.productCategories && <small className="seller-field-error" role="alert">{fieldErrors.productCategories}</small>}
                    </fieldset>

                    <section
                      className={`seller-sample-photos-section${fieldErrors.sampleProductPhotos ? ' has-error' : ''}`}
                      data-validation-field="sampleProductPhotos"
                      tabIndex={-1}
                    >
                      <div className="seller-sample-photos-heading">
                        <div>
                          <h3>Sample Product Photos <b className="seller-required-mark">*</b></h3>
                          <p>JPG or PNG · Up to 5 photos · 5 MB each</p>
                        </div>
                        <label>
                          + Add Photo
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                            multiple
                            disabled={sampleProductPhotoPreviews.length >= 5 || savingStep || validatingFiles}
                            onChange={handleSampleProductPhotosChange}
                          />
                        </label>
                      </div>
                      <div className="seller-sample-photo-grid">
                        {sampleProductPhotoPreviews.map((photo, index) => (
                          <div className="seller-sample-photo" key={photo.key}>
                            <img src={photo.url} alt={`Sample product ${index + 1}`} />
                            <button
                              type="button"
                              aria-label={`Remove sample product photo ${index + 1}`}
                              onClick={() => removeSamplePhoto(photo)}
                              disabled={savingStep || validatingFiles}
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                        {Array.from({ length: Math.max(0, 2 - sampleProductPhotoPreviews.length) }, (_, index) => (
                          <div className="seller-sample-photo empty" key={`empty-${index}`} />
                        ))}
                        <label className="seller-sample-photo-add">
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                            multiple
                            disabled={sampleProductPhotoPreviews.length >= 5 || savingStep || validatingFiles}
                            onChange={handleSampleProductPhotosChange}
                          />
                          <span>+</span>
                          <small>Upload</small>
                        </label>
                      </div>
                      {fieldErrors.sampleProductPhotos && <small className="seller-field-error" role="alert">{fieldErrors.sampleProductPhotos}</small>}
                      {validatingFiles && <small className="seller-upload-checking" role="status">Checking image files…</small>}
                    </section>
                    {savingStep && (
                      <div className="seller-upload-progress" role="status">
                        <span>Saving shop profile… {saveProgress}%</span>
                        <progress max="100" value={saveProgress} />
                      </div>
                    )}
                  </div>
                )}

                {step === 2 && (
                  <>
                    <div className="seller-verification-step">
                      <div className="seller-verification-address">
                        {addressesError && <p className="seller-field-error" role="alert">{addressesError} You can still enter an address manually.</p>}
                        {addressesLoading && <small className="seller-address-loading" role="status">Loading saved addresses…</small>}
                        <div className="seller-onboarding-field-grid seller-pickup-address-fields">
                          {renderField('pickupAddress', 'Pickup / Dispatch Address')}
                        </div>
                        {savedAddresses.length > 0 && (
                          <datalist id="seller-pickup-address-options">
                            {savedAddresses.map(address => (
                              <option
                                key={address.id}
                                value={formatPickupAddress(pickupAddressFields(address))}
                                label={address.label || (address.isDefault ? 'Default address' : 'Saved address')}
                              />
                            ))}
                          </datalist>
                        )}
                      </div>
                      {renderDocumentField(documents.find(([name]) => name === 'proofBusinessAddress'))}

                      {form.businessType === 'self_owned_business' ? (
                        <section className="seller-verification-requirements">
                          <span>SELF-OWNED BUSINESS (INDEPENDENT SELLER) REQUIREMENTS</span>
                          {renderField(
                            'shopeeAccount',
                            'Active Social Media Shop Link (FB Page / Instagram / TikTok)',
                            'url'
                          )}
                          {renderDocumentField([
                            'customerTransactionScreenshots',
                            'Screenshots of Recent Customer Transactions',
                            true
                          ])}
                        </section>
                      ) : (
                        <section className="seller-verification-requirements">
                          <span>PHYSICAL STORE OWNER (RETAIL STORE) REQUIREMENTS</span>
                          <div
                            className={`seller-storefront-address-field${fieldErrors.storefrontAddress ? ' has-error' : ''}`}
                            data-validation-field="storefrontAddress"
                            tabIndex={-1}
                          >
                            <div className="seller-storefront-address-heading">
                              <label htmlFor="seller-storefront-address">
                                Physical Storefront Address (If Different)
                                {!form.sameAsPickupAddress && <b className="seller-required-mark"> *</b>}
                              </label>
                              <label className="seller-same-address-toggle">
                                <input
                                  type="checkbox"
                                  checked={form.sameAsPickupAddress}
                                  onChange={handleSameAsPickupAddressChange}
                                />
                                Same as pickup address
                              </label>
                            </div>
                            <input
                              id="seller-storefront-address"
                              name="storefrontAddress"
                              type="text"
                              value={form.sameAsPickupAddress ? form.pickupAddress : form.storefrontAddress}
                              onChange={handleChange}
                              disabled={form.sameAsPickupAddress}
                              required={!form.sameAsPickupAddress}
                              minLength={10}
                              maxLength={255}
                              placeholder="Street, Barangay, Sta. Maria, Bulacan"
                              className={fieldErrors.storefrontAddress ? 'invalid' : ''}
                              aria-invalid={Boolean(fieldErrors.storefrontAddress)}
                            />
                            {fieldErrors.storefrontAddress && (
                              <small className="seller-field-error" role="alert">{fieldErrors.storefrontAddress}</small>
                            )}
                          </div>
                          {renderDocumentField(
                            documents.find(([name]) => name === 'businessRegistration'),
                            ['mayorPermit']
                          )}
                        </section>
                      )}
                    </div>
                    {savingStep && (
                      <div className="seller-upload-progress" role="status">
                        <span>Saving location and verification… {saveProgress}%</span>
                        <progress max="100" value={saveProgress} />
                      </div>
                    )}
                  </>
                )}

                {step === 3 && (
                  <div className="seller-payout-delivery-step">
                    <fieldset className="seller-payout-details-fieldset">
                      <legend>Payout Details <b>*</b></legend>
                      <div className="seller-onboarding-field-grid seller-payout-details">
                        {renderField('payoutAccountName', 'GCash Account Name')}
                        {renderField('payoutAccountNumber', 'GCash Mobile / Account Number')}
                      </div>
                    </fieldset>

                    <fieldset className={`seller-fulfillment-fieldset${fieldErrors.fulfillmentOptions ? ' has-error' : ''}`}>
                      <legend>Fulfillment Option <b>*</b></legend>
                      <div className="seller-fulfillment-options">
                        <div className="seller-single-fulfillment-option">
                          <Truck size={16} aria-hidden="true" />
                          <span><strong>Delivery</strong></span>
                        </div>
                      </div>
                      {fieldErrors.fulfillmentOptions && (
                        <small className="seller-field-error" role="alert">{fieldErrors.fulfillmentOptions}</small>
                      )}
                    </fieldset>
                  </div>
                )}

                {step === 4 && (
                  <div className="seller-final-review">
                    <div className="seller-review-sections">
                      <section className="seller-review-section">
                        <header><h3>1. Account &amp; Contact Info (Autofilled + Verification)</h3><button type="button" onClick={() => setStep(0)}>Edit</button></header>
                        <p><strong>Full Name:</strong> {ownerName || 'Not provided'} <span>·</span> <strong>Verification Mobile:</strong> {form.contactNumber || 'Not provided'}</p>
                        <p><strong>Email:</strong> {form.emailAddress || 'Not provided'}</p>
                        <p><strong>Government ID:</strong> {form.governmentIdType} · {uploadedDocumentName('governmentId')}</p>
                      </section>

                      <section className="seller-review-section">
                        <header><h3>2. Shop Profile &amp; Business Type</h3><button type="button" onClick={() => setStep(1)}>Edit</button></header>
                        <p><strong>Shop Name:</strong> {form.shopName || 'Not provided'} <span>·</span> {businessTypeLabel}</p>
                        <p><strong>Categories:</strong> {form.productCategories.map(displayCategory).join(', ') || 'Not provided'}</p>
                        <p><strong>Description:</strong> {form.description || 'Not provided'}</p>
                      </section>

                      <section className="seller-review-section">
                        <header><h3>3. Location &amp; Verification Documents</h3><button type="button" onClick={() => setStep(2)}>Edit</button></header>
                        <p><strong>Pickup / Dispatch Address:</strong> {form.pickupAddress || 'Not provided'}</p>
                        <p><strong>Residency Proof:</strong> {uploadedDocumentName('proofBusinessAddress')}</p>
                        {form.businessType === 'self_owned_business' ? (
                          <>
                            <p><strong>Social Shop Link:</strong> {form.shopeeAccount || 'Not provided'}</p>
                            <p><strong>Customer Transactions:</strong> {uploadedDocumentName('customerTransactionScreenshots')}</p>
                          </>
                        ) : (
                          <>
                            <p><strong>Physical Storefront Address:</strong> {(form.sameAsPickupAddress ? form.pickupAddress : form.storefrontAddress) || 'Not provided'}</p>
                            <p><strong>Business / Permit Document:</strong> {uploadedDocumentName(
                              application?.documents?.businessRegistration ? 'businessRegistration' : 'mayorPermit'
                            )}</p>
                          </>
                        )}
                      </section>

                      <section className="seller-review-section">
                        <header><h3>4. Payout &amp; Fulfillment Setup</h3><button type="button" onClick={() => setStep(3)}>Edit</button></header>
                        <p><strong>Payout Method:</strong> {payoutMethodLabel}
                          {form.payoutAccountName ? ` — ${form.payoutAccountName}` : ''}
                          {form.payoutAccountNumber ? ` (${form.payoutAccountNumber})` : ''}
                        </p>
                        <p><strong>Fulfillment Options:</strong> {selectedFulfillmentLabels.join(', ') || 'Not provided'}</p>
                      </section>
                    </div>

                    <div className="seller-terms-acceptance">
                      <input
                        id="seller-terms-accepted"
                        type="checkbox"
                        name="termsAccepted"
                        checked={form.termsAccepted}
                        required
                        aria-labelledby="seller-terms-prefix seller-terms-link seller-terms-fees"
                        onChange={event => {
                          setForm(current => ({ ...current, termsAccepted: event.target.checked }))
                          setError('')
                        }}
                      />
                      <span>
                        <label id="seller-terms-prefix" htmlFor="seller-terms-accepted">
                          I confirm that all information and verification documents provided are accurate. I agree to the{' '}
                        </label>
                        <Link id="seller-terms-link" to="/seller-terms">
                          TUKLAS Seller Terms &amp; Conditions
                        </Link>
                        <label id="seller-terms-fees" htmlFor="seller-terms-accepted">
                          , including the <strong>3.0% transaction fee (2.3% HitPay + 0.7% website)</strong> and{' '}
                          <strong>6.12% marketplace commission fee</strong> on completed orders.
                        </label>
                      </span>
                    </div>
                  </div>
                )}
              </fieldset>

              <footer className="seller-onboarding-form-footer">
                {step === 0 ? (
                  <Link
                    to="/buyer"
                    className="seller-secondary-button"
                    aria-disabled={savingStep || submitting}
                    onClick={event => {
                      if (savingStep || submitting) event.preventDefault()
                    }}
                  >
                    Cancel
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="seller-secondary-button"
                    disabled={savingStep || submitting}
                    onClick={() => {
                      setError('')
                      setStep(current => Math.max(0, current - 1))
                    }}
                  >
                    <ArrowLeft size={14} /> Back
                  </button>
                )}
                <span>Step {step + 1} of {onboardingSteps.length} — {onboardingSteps[step]}</span>
                <small className={`seller-progress-save-status ${saveStatus}`} role="status" aria-live="polite">
                  {saveStatus === 'saving'
                    ? 'Saving…'
                    : saveStatus === 'saved'
                      ? 'Saved'
                      : saveStatus === 'error'
                        ? 'Unable to save — retry with Next'
                        : hasUnsavedChanges
                          ? 'Unsaved changes'
                          : 'Progress not saved yet'}
                </small>
                <div>
                  {step < onboardingSteps.length - 1 ? (
                    <button
                      type="button"
                      className="seller-primary-button"
                      onClick={handleContinue}
                      disabled={savingStep || validatingFiles || (step === 2 && addressesLoading)}
                    >
                      {savingStep
                        ? <><LoaderCircle size={14} className="seller-spin" /> Saving…</>
                        : <>{saveStatus === 'error' ? 'Retry Save & Continue' : 'Save & Continue'} <ArrowRight size={15} /></>}
                    </button>
                  ) : (
                    <button type="submit" className="seller-primary-button seller-submit-application-button" disabled={submitting}>
                      {submitting ? 'Submitting application...' : 'Submit Seller Application'}
                      {!submitting && <CheckCircle2 size={15} />}
                    </button>
                  )}
                </div>
              </footer>
            </section>
          </form>

          <aside className="seller-onboarding-sidebar">
            <section className="seller-storefront-preview">
              <header>
                <span><Eye size={14} /> LIVE STOREFRONT PREVIEW</span>
                <b>Auto-Updating</b>
              </header>
              <div className="seller-storefront-banner">
                <span>{businessTypes.find(([value]) => value === form.businessType)?.[1].replace(/\s+\(.+\)$/, '') || 'No picked business type yet'}</span>
              </div>
              <div className="seller-storefront-details">
                <div className="seller-storefront-avatar">
                  {shopLogoPreview
                    ? <img src={shopLogoPreview} alt="" />
                    : <Store size={22} />}
                </div>
                <span className="seller-storefront-new">New Seller</span>
                <h3>{form.shopName || 'Shop Name'}</h3>
                <p className="seller-storefront-location">
                  <MapPin size={13} /> {storefrontLocation || 'Shop location'}
                </p>
                <p className="seller-storefront-description">
                  {form.description || 'Shop description'}
                </p>
                <div className="seller-storefront-categories">
                  {form.productCategories.length
                    ? form.productCategories.map(category => (
                      <span className="seller-storefront-category" key={category}>{displayCategory(category)}</span>
                    ))
                    : <span className="seller-storefront-category">+ Add a category</span>}
                </div>
                {step === 3 ? (
                  <dl>
                    <div><dt>Owner:</dt><dd>{ownerName || 'Not provided'}</dd></div>
                    <div><dt>Fulfillment:</dt><dd>Delivery</dd></div>
                  </dl>
                ) : (
                  <p className="seller-storefront-privacy-note">
                    Private account, contact, and payout details are not shown here.
                  </p>
                )}
              </div>
            </section>

            <section className="seller-fee-preview">
              <h3>Transparent Seller Fee Rates</h3>
              <p><strong>3.00%</strong> Transaction Fee: 2.30% HitPay Gateway + 0.70% Tuklas Web</p>
              <p><strong>6.12%</strong> Commission Fee: Applied only on completed orders</p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  )
}
