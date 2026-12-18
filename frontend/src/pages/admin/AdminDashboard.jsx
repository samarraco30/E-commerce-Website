import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useNavigationProtection } from '../../context/useNavigationProtection'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  Expand,
  FileText,
  LogOut,
  Minimize2,
  Menu,
  MoreVertical,
  Package,
  Search,
  Settings,
  Store,
  Users,
  X
} from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import Alert from '../../components/common/Alert'
import ConfirmationDialog from '../../components/common/ConfirmationDialog'
import Modal from '../../components/common/Modal'
import { clearAuthSession, getAuthUser } from '../../utils/auth'
import './admin.css'

function AdminActionMenu({ label, items, disabled = false }) {
  const menuRef = useRef(null)

  return (
    <details className="admin-action-menu" ref={menuRef}>
      <summary aria-label={label} title={label}>
        <MoreVertical size={18} aria-hidden="true" />
      </summary>
      <div className="admin-action-menu-items" role="menu">
        {items.map(item => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.destructive ? 'is-destructive' : ''}
            disabled={disabled || item.disabled}
            onClick={() => {
              if (menuRef.current) menuRef.current.open = false
              item.onSelect()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </details>
  )
}

const adminProductStatus = product => product.adminSuspended
  ? 'restricted'
  : !product.isActive
    ? 'draft'
    : Number(product.stock) <= 0 ? 'out-of-stock' : 'active'

const isTestOrDemoProduct = product => /\b(test|demo)\b/i.test(
  `${product.name || ''} ${product.shopName || ''}`
)

const overviewNavigation = ['overview', 'Dashboard', BarChart3]
const navigationGroups = [
  {
    label: 'Marketplace management',
    items: [
      ['accounts', 'User management', Users],
      ['sellers', 'Seller verification', Store],
      ['products', 'Product management', Package],
      ['transactions', 'Order management', ClipboardList]
    ]
  },
  {
    label: 'Customer operations',
    items: [
      ['cancellations', 'Cancellations', AlertTriangle],
      ['returns', 'Returns & refunds', ClipboardList]
    ]
  },
  {
    label: 'Financial management',
    items: [
      ['refunds', 'Refunds', ClipboardList],
      ['settings', 'Platform settings', Settings]
    ]
  }
]
const initialSettings = {
  default_shipping_fee: 60,
  buyer_verification_required: false,
  returns_enabled: true,
  return_window_days: 14,
  suspicious_order_amount: 10000,
  support_email: ''
}

const sellerDocumentLabels = {
  governmentId: 'Government ID',
  proofBusinessAddress: 'Proof of business address',
  customerTransactionScreenshots: 'Customer transaction screenshots',
  leaseContract: 'Lease contract',
  locationSketch: 'Location sketch',
  businessRegistration: 'Business registration',
  mayorPermit: 'Mayor’s permit',
  barangayClearance: 'Barangay clearance',
  zoningClearance: 'Zoning clearance',
  fireSafetyCertificate: 'Fire safety certificate',
  occupancyPermit: 'Occupancy permit',
  sanitaryPermit: 'Sanitary permit'
}
const productModerationReasons = [
  ['prohibited_item', 'Prohibited or restricted item'],
  ['misleading_listing', 'Misleading price or description'],
  ['suspected_counterfeit', 'Suspected counterfeit or policy violation'],
  ['duplicate_or_test_listing', 'Duplicate or test listing'],
  ['other', 'Other policy concern']
]
const sellerDetailGroups = [
  ['Applicant information', ['firstName', 'middleName', 'lastName', 'dateOfBirth', 'gender', 'emailAddress', 'contactNumber', 'governmentIdType']],
  ['Shop information', ['shopName', 'businessType', 'category', 'productCategories', 'description', 'shopPhone', 'shopEmail', 'shopeeAccount']],
  ['Business registration', ['businessName', 'registrationType', 'registrationNumber', 'businessAddress', 'businessBarangay', 'businessCity']],
  ['Pickup and storefront addresses', ['pickupAddress', 'pickupStreet', 'pickupBarangay', 'pickupCity', 'pickupProvince', 'sameAsPickupAddress', 'storefrontAddress']],
  ['Payout information', ['payoutMethod', 'payoutAccountName', 'payoutBank', 'payoutAccountNumber']],
  ['Fulfillment', ['fulfillmentOptions']]
]
const sellerGroupedFields = new Set(sellerDetailGroups.flatMap(([, fields]) => fields))
const sellerReviewChecklistItems = [
  ['identityMatches', 'Applicant identity matches the submitted ID'],
  ['businessAddressValid', 'Business name and address are valid'],
  ['productsComply', 'Products comply with marketplace policies']
]
const sellerDetailLabels = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
  emailAddress: 'Email address',
  contactNumber: 'Contact number',
  governmentIdType: 'Government ID type',
  shopName: 'Shop name',
  businessType: 'Business type',
  category: 'Primary category',
  productCategories: 'Product categories',
  description: 'Shop description',
  shopPhone: 'Shop phone',
  shopEmail: 'Shop email',
  shopeeAccount: 'Shopee account',
  businessName: 'Registered business name',
  registrationType: 'Registration type',
  registrationNumber: 'Registration number',
  businessAddress: 'Business street address',
  businessBarangay: 'Business barangay',
  businessCity: 'Business city/municipality',
  pickupAddress: 'Pickup address',
  pickupStreet: 'Pickup street',
  pickupBarangay: 'Pickup barangay',
  pickupCity: 'Pickup city/municipality',
  pickupProvince: 'Pickup province',
  sameAsPickupAddress: 'Storefront uses pickup address',
  storefrontAddress: 'Storefront address',
  payoutMethod: 'Payout method',
  payoutAccountName: 'Payout account name',
  payoutBank: 'Payout provider',
  payoutAccountNumber: 'Payout account number',
  fulfillmentOptions: 'Fulfillment options',
  termsAccepted: 'Terms accepted',
  termsAcceptedAt: 'Terms accepted at'
}
const sellerDetailMetadata = new Set([
  'documentNames',
  'documentStatuses',
  'documentReviews',
  'registrationStatus',
  'registrationStep',
  'shopLogoPath',
  'shopBannerPath',
  'sampleProductPhotoPaths',
  'logoUrl',
  'bannerUrl',
  'sampleProductPhotoUrls'
])
const formatSellerDetail = value => {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'Not provided'
  if (value && typeof value === 'object') return JSON.stringify(value)
  if (value == null || value === '') return 'Not provided'
  const text = String(value)
  return /^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(text)
    ? text.replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase())
    : text
}
const formatSellerFieldLabel = field => sellerDetailLabels[field]
  || field.replace(/([A-Z])/g, ' $1').replace(/^./, first => first.toUpperCase())

const localDateInputValue = date => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
const dateRangeLabel = ({ from, to }) => {
  const formatDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return 'Select date'
    const [year, month, day] = value.split('-')
    const monthName = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ][Number(month) - 1]
    return `${monthName} ${Number(day)}, ${year}`
  }
  return `${formatDate(from)} – ${formatDate(to)}`
}
const dashboardPeriodLabels = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This Week',
  this_month: 'This Month',
  last_month: 'Last Month',
  quarterly: 'Quarterly (Every 3 Months)',
  semi_annually: 'Semi-Annually (Every 6 Months)',
  annually: 'Annually (Every 12 Months)',
  custom: 'Custom Date Range'
}

const money = amount => `₱${Number(amount || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`
const showDate = value => value ? new Date(value).toLocaleString() : '—'
const showShortDate = value => value
  ? new Date(value).toLocaleDateString('en-PH', { day: 'numeric', month: 'short' })
  : '—'
const accountDate = value => value
  ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
  : '—'
const accountInitials = name => String(name || '')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map(part => part[0].toUpperCase())
  .join('') || 'U'
const requestMessage = (error, fallback) => error.response?.data?.message || fallback

export default function AdminDashboard({ initialSection = 'overview' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const dashboardHistoryReady = useRef(false)
  const clearNavigationProtection = useNavigationProtection(true, {
    title: 'Leave the admin dashboard?',
    message: 'Are you sure you want to leave the admin dashboard?',
    stayLabel: 'Stay in Admin',
    leaveLabel: 'Leave Admin',
    historyOnly: true,
    protectBeforeUnload: false
  })
  const { success: toastSuccess } = useToast()
  const adminUser = getAuthUser()
  const section = location.state?.adminSection || initialSection
  const [isCompactNavigation, setIsCompactNavigation] = useState(
    () => window.matchMedia('(max-width: 900px)').matches
  )
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    () => !window.matchMedia('(max-width: 900px)').matches
  )
  const [dashboard, setDashboard] = useState(null)
  const [dashboardPeriod, setDashboardPeriod] = useState('this_month')
  const [periodBeforeCustom, setPeriodBeforeCustom] = useState('this_month')
  const [currentDate] = useState(() => localDateInputValue(new Date()))
  const [customDateRange, setCustomDateRange] = useState(() => {
    const today = localDateInputValue(new Date())
    return { from: today, to: today }
  })
  const [appliedCustomDateRange, setAppliedCustomDateRange] = useState(() => {
    const today = localDateInputValue(new Date())
    return { from: today, to: today }
  })
  const [isCustomRangeModalOpen, setIsCustomRangeModalOpen] = useState(false)
  const [recentOrders, setRecentOrders] = useState([])
  const [records, setRecords] = useState([])
  const [productCategories, setProductCategories] = useState([])
  const [productCategory, setProductCategory] = useState('')
  const [appliedProductCategory, setAppliedProductCategory] = useState('')
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [isProductDrawerFullscreen, setIsProductDrawerFullscreen] = useState(false)
  const [productHistoryLoadingId, setProductHistoryLoadingId] = useState(null)
  const [productHistoryError, setProductHistoryError] = useState(null)
  const [restrictionProduct, setRestrictionProduct] = useState(null)
  const [restrictionReasonCategory, setRestrictionReasonCategory] = useState('')
  const [restrictionNote, setRestrictionNote] = useState('')
  const [restrictionFormError, setRestrictionFormError] = useState('')
  const [pagination, setPagination] = useState(null)
  const [accountCounts, setAccountCounts] = useState({ all: 0, buyers: 0, sellers: 0 })
  const [sellerCounts, setSellerCounts] = useState({
    all: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
    archived: 0
  })
  const [sellerStateFilter, setSellerStateFilter] = useState('all')
  const [accountType, setAccountType] = useState('all')
  const [selectedAccount, setSelectedAccount] = useState(null)
  const [isAccountDetailFullscreen, setIsAccountDetailFullscreen] = useState(false)
  const [isEditingAccount, setIsEditingAccount] = useState(false)
  const [accountEditForm, setAccountEditForm] = useState({ name: '', email: '', phone: '' })
  const [selectedSellerApplication, setSelectedSellerApplication] = useState(null)
  const [isSellerDrawerFullscreen, setIsSellerDrawerFullscreen] = useState(false)
  const [sellerReviewNote, setSellerReviewNote] = useState('')
  const [sellerChecklist, setSellerChecklist] = useState({})
  const [sellerDocumentPreview, setSellerDocumentPreview] = useState(null)
  const [previewingSellerDocument, setPreviewingSellerDocument] = useState('')
  const [accountSuspensionReason, setAccountSuspensionReason] = useState('')
  const [accountSuspensionError, setAccountSuspensionError] = useState('')
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('')
  const [settings, setSettings] = useState(initialSettings)
  const [savedSettings, setSavedSettings] = useState(initialSettings)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [appliedFilter, setAppliedFilter] = useState('')
  const [loadedSection, setLoadedSection] = useState(null)
  const [busy, setBusy] = useState(false)
  const [pendingConfirmation, setPendingConfirmation] = useState(null)
  const [error, setError] = useState('')
  const accountEditDirty = isEditingAccount && (
    accountEditForm.name !== (selectedAccount?.name || '') ||
    accountEditForm.email !== (selectedAccount?.email || '') ||
    accountEditForm.phone !== (selectedAccount?.phone || '')
  )
  const adminFormDirty = busy ||
    accountEditDirty ||
    (section === 'settings' && Object.keys(settings).some(key => settings[key] !== savedSettings[key])) ||
    Boolean(restrictionProduct && restrictionNote.trim()) ||
    Boolean(
      selectedSellerApplication &&
      sellerReviewNote.trim() &&
      sellerReviewNote.trim() !== (selectedSellerApplication.reviewerNote || '').trim()
    ) ||
    Boolean(accountSuspensionReason.trim()) ||
    Boolean(deleteConfirmationText)
  const clearDirtyProtection = useNavigationProtection(adminFormDirty, {
    title: 'Unsaved Admin Changes',
    message: 'Your administrative changes have not been saved. Leaving now may discard them.',
    stayLabel: 'Continue Editing',
    leaveLabel: 'Leave Page',
    leaveDisabled: busy
  })

  useEffect(() => {
    if (dashboardHistoryReady.current) return
    dashboardHistoryReady.current = true
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      state: { ...location.state, adminSection: initialSection }
    })
  }, [initialSection, location.hash, location.pathname, location.search, location.state, navigate])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 900px)')
    const updateNavigation = () => {
      setIsCompactNavigation(mediaQuery.matches)
      setIsSidebarOpen(!mediaQuery.matches)
    }

    mediaQuery.addEventListener('change', updateNavigation)
    return () => mediaQuery.removeEventListener('change', updateNavigation)
  }, [])

  useEffect(() => {
    if (!isCompactNavigation || !isSidebarOpen) return undefined

    const closeOnEscape = event => {
      if (event.key === 'Escape') setIsSidebarOpen(false)
    }

    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [isCompactNavigation, isSidebarOpen])

  useEffect(() => () => {
    if (sellerDocumentPreview?.url) URL.revokeObjectURL(sellerDocumentPreview.url)
  }, [sellerDocumentPreview])

  const loadDashboard = useCallback(async () => {
    const params = { period: dashboardPeriod }
    if (dashboardPeriod === 'custom') {
      Object.assign(params, appliedCustomDateRange)
    }
    const { data } = await api.get('/admin/dashboard', { params })
    setDashboard(data.data)
  }, [appliedCustomDateRange, dashboardPeriod])

  const loadRecentOrders = useCallback(async () => {
    const params = { period: dashboardPeriod }
    if (dashboardPeriod === 'custom') {
      Object.assign(params, appliedCustomDateRange)
    }
    const { data } = await api.get('/admin/transactions', { params })
    setRecentOrders(data.data.data)
  }, [appliedCustomDateRange, dashboardPeriod])

  const loadSection = useCallback(async (targetSection = section, page = 1) => {
    const endpoints = {
      sellers: '/admin/seller-applications',
      accounts: '/admin/accounts',
      products: '/admin/products',
      transactions: '/admin/transactions',
      cancellations: '/admin/cancellations',
      returns: '/admin/returns',
      refunds: '/admin/refunds'
    }
    if (targetSection === 'overview') {
      await Promise.all([loadDashboard(), loadRecentOrders()])
      return
    }
    if (targetSection === 'settings') {
      const { data } = await api.get('/admin/settings')
      const loadedSettings = { ...initialSettings, ...data.data }
      setSettings(loadedSettings)
      setSavedSettings(loadedSettings)
      return
    }
    const params = new URLSearchParams()
    if (page > 1) params.set('page', page)
    if (appliedSearch.trim() && ['accounts', 'products', 'transactions', 'sellers'].includes(targetSection)) params.set('search', appliedSearch.trim())
    if (appliedFilter && ['accounts', 'products', 'transactions', 'returns', 'cancellations', 'refunds', 'sellers'].includes(targetSection)) params.set('status', appliedFilter)
    if (targetSection === 'products' && appliedProductCategory) params.set('category', appliedProductCategory)
    if (targetSection === 'sellers' && sellerStateFilter !== 'all') params.set('state', sellerStateFilter)
    if (targetSection === 'accounts' && accountType !== 'all') params.set('role', accountType)
    const query = params.toString()
    const { data } = await api.get(`${endpoints[targetSection]}${query ? `?${query}` : ''}`)
    if (targetSection === 'sellers') {
      setRecords(data.data)
      setPagination(data.pagination)
      if (data.counts) setSellerCounts(data.counts)
    } else {
      setRecords(data.data.data)
      setPagination({
        currentPage: data.data.current_page,
        lastPage: data.data.last_page,
        total: data.data.total,
        perPage: data.data.per_page
      })
      if (targetSection === 'accounts' && data.counts) setAccountCounts(data.counts)
      if (targetSection === 'products' && Array.isArray(data.categories)) {
        setProductCategories(data.categories)
      }
    }
  }, [
    accountType,
    appliedFilter,
    appliedProductCategory,
    appliedSearch,
    loadDashboard,
    loadRecentOrders,
    section,
    sellerStateFilter,
    setAccountCounts,
    setPagination,
    setRecords,
    setSellerCounts,
    setSettings
  ])

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => {
        if (active) {
          setError('')
        }
        return loadSection(section)
      })
      .catch(requestError => {
        if (active) setError(requestMessage(requestError, 'Could not load this admin dashboard section.'))
      })
      .finally(() => {
        if (active) setLoadedSection(section)
      })
    return () => {
      active = false
    }
  }, [loadSection, section])

  const runAction = async (action, successMessage, refreshSection = section) => {
    setBusy(true)
    setError('')
    try {
      await action()
      await loadSection(refreshSection)
      if (refreshSection !== 'overview') await loadDashboard()
      toastSuccess('Action completed', successMessage)
      return true
    } catch (requestError) {
      setError(requestMessage(requestError, 'The requested admin action could not be completed.'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const openSellerApplication = application => {
    setSelectedSellerApplication(application)
    setIsSellerDrawerFullscreen(false)
    setSellerReviewNote(application.reviewerNote || '')
    setSellerChecklist({})
    setSellerDocumentPreview(null)
    setError('')
  }

  const sellerChecklistComplete = sellerReviewChecklistItems.every(([key]) => sellerChecklist[key] === true)

  const openAccountDetails = (account, edit = false) => {
    setSelectedAccount(account)
    setIsAccountDetailFullscreen(false)
    setIsEditingAccount(edit)
    setAccountEditForm({
      name: account.name || '',
      email: account.email || '',
      phone: account.phone || ''
    })
    setError('')
  }

  const previewSellerDocument = async (application, key) => {
    setPreviewingSellerDocument(key)
    setError('')
    try {
      const { data } = await api.get(
        `/admin/seller-applications/${application.id}/documents/${key}`,
        { responseType: 'blob' }
      )
      setSellerDocumentPreview({
        applicationId: application.id,
        key,
        name: application.documentNames?.[key] || sellerDocumentLabels[key] || key,
        type: data.type,
        url: URL.createObjectURL(data)
      })
    } catch (requestError) {
      setError(requestMessage(requestError, 'The document preview could not be loaded.'))
    } finally {
      setPreviewingSellerDocument('')
    }
  }

  const reviewSeller = async (application, status) => {
    setBusy(true)
    setError('')
    try {
      await api.patch(`/admin/seller-applications/${application.id}`, {
        status,
        reviewerNote: sellerReviewNote.trim() || null,
        ...(status === 'approved' ? { reviewChecklist: sellerChecklist } : {})
      })
      setSelectedSellerApplication(null)
      setSellerDocumentPreview(null)
      toastSuccess('Application reviewed', `Seller application ${status}.`)
      try {
        await Promise.all([loadSection('sellers'), loadDashboard()])
      } catch (requestError) {
        setError(requestMessage(requestError, 'The application was reviewed, but the list could not be refreshed.'))
      }
    } catch (requestError) {
      setError(requestMessage(requestError, 'The seller application could not be reviewed.'))
    } finally {
      setBusy(false)
    }
  }

  const requestSellerReview = (application, status) => {
    const approving = status === 'approved'
    if (approving && !sellerChecklistComplete) {
      setError('Complete all review checklist items before approving this seller.')
      return
    }
    setPendingConfirmation({
      type: 'seller_review',
      title: approving ? 'Approve this seller?' : 'Reject this application?',
      description: approving
        ? `${application.shopName} will be approved to operate as a seller and list products on Tuklas.`
        : `${application.shopName}'s application will be rejected. You can reconsider it later from the Rejected tab.`,
      confirmLabel: approving ? 'Approve seller' : 'Reject application',
      destructive: !approving,
      action: () => reviewSeller(application, status)
    })
  }

  const reconsiderSellerApplication = application => setPendingConfirmation({
    type: 'seller_reconsider',
    title: 'Reconsider this application?',
    description: `${application.shopName} will return to Awaiting Review. Its previous review note will remain available to the review team.`,
    confirmLabel: 'Reconsider application',
    destructive: false,
    action: () => runAction(
      () => api.patch(`/admin/seller-applications/${application.id}`, { status: 'pending' }),
      `${application.shopName} returned to Awaiting Review.`,
      'sellers'
    )
  })

  const archiveSellerApplication = application => {
    const approvedSeller = application.status === 'approved'
    setPendingConfirmation({
      type: 'seller_archive',
      title: approvedSeller ? 'Archive this seller?' : 'Archive this application?',
      description: approvedSeller
        ? `${application.shopName} will be removed from active seller operations. Products, orders, and application details will remain under Seller Verification > All > Find a specific record > Archived applications.`
        : `This rejected application will be hidden from the active review queues. Its submitted details and review notes will be preserved.`,
      confirmLabel: approvedSeller ? 'Archive seller' : 'Archive application',
      action: () => runAction(
        () => api.patch(`/admin/seller-applications/${application.id}/archive`),
        `${approvedSeller ? 'Seller' : 'Application'} archived.`,
        'sellers'
      )
    })
  }

  const restoreSellerApplication = application => setPendingConfirmation({
    type: 'seller_restore',
    title: 'Restore this archived record?',
    description: `This record will return to its previous ${application.archivedStatus || 'review'} status and appear in the matching status tab.`,
    confirmLabel: 'Restore record',
    destructive: false,
    action: async () => {
      const restored = await runAction(
        () => api.patch(`/admin/seller-applications/${application.id}/restore`),
        `${application.shopName} restored. Find it under Seller Verification > ${application.archivedStatus === 'approved' ? 'Approved' : 'Rejected'}.`,
        'sellers'
      )
      if (restored) {
        setSellerStateFilter('all')
        setFilter(application.archivedStatus || 'rejected')
        setAppliedFilter(application.archivedStatus || 'rejected')
      }
    }
  })

  const sellerActions = application => {
    if (application.status === 'pending') return []
    if (application.status === 'approved') {
      const account = application.applicant
      return [
        {
          label: account?.suspended ? 'Reactivate Seller' : 'Suspend Seller',
          disabled: !account?.id || account.deleted,
          destructive: !account?.suspended,
          onSelect: () => updateAccount(account, { suspended: !account.suspended })
        },
        { label: 'Archive Seller', destructive: true, onSelect: () => archiveSellerApplication(application) }
      ]
    }
    if (application.status === 'rejected') {
      return [
        { label: 'Reconsider Application', onSelect: () => reconsiderSellerApplication(application) },
        { label: 'Archive Application', destructive: true, onSelect: () => archiveSellerApplication(application) }
      ]
    }
    return [{
      label: `Restore ${application.archivedStatus === 'approved' ? 'Seller' : 'Application'}`,
      onSelect: () => restoreSellerApplication(application)
    }]
  }

  const downloadDocument = async (application, key) => {
    try {
      const { data } = await api.get(`/admin/seller-applications/${application.id}/documents/${key}`, { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `${application.shopName}-${key}`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestMessage(requestError, 'The document could not be downloaded.'))
    }
  }

  const updateAccount = (account, changes) => {
    const sellerAction = section === 'sellers'
    if (changes.suspended === true) {
      setAccountSuspensionReason('')
      setAccountSuspensionError('')
      setError('')
      setPendingConfirmation({
        type: 'suspend_account',
        refreshSection: section,
        account,
        title: sellerAction ? 'Suspend this seller?' : 'Suspend this user?',
        description: sellerAction
          ? 'Seller access and marketplace activity will be restricted. Review the account history and provide a reason before confirming.'
          : 'Account access will be restricted. Review the policy history before confirming.',
        confirmLabel: sellerAction ? 'Suspend seller' : 'Suspend access'
      })
      return
    }

    if (changes.suspended === false && account.suspended) {
      setPendingConfirmation({
        type: 'restore_account',
        refreshSection: section,
        account,
        title: sellerAction ? 'Reactivate this seller?' : 'Restore this user?',
        description: sellerAction
          ? 'The seller will regain access to their seller tools and marketplace activity.'
          : 'Account access will be restored. Confirm that the restriction has been resolved.',
        confirmLabel: sellerAction ? 'Reactivate seller' : 'Restore access',
        destructive: false
      })
      return
    }

    runAction(
      () => saveAccountChanges(account, {
        verified: changes.verified ?? account.verified,
        suspended: changes.suspended ?? account.suspended
      }),
      `Account updated for ${account.email}.`,
      'accounts'
    )
  }

  const saveAccountChanges = async (account, changes, suspensionReason = null) => {
    const { data } = await api.patch(`/admin/accounts/${account.id}`, {
      verified: changes.verified ?? account.verified,
      suspended: changes.suspended ?? account.suspended,
      suspensionReason
    })
    setSelectedAccount(current => current?.id === account.id
      ? { ...current, ...data.data }
      : current)
  }

  const saveAccountProfile = async event => {
    event.preventDefault()
    if (!selectedAccount || busy) return

    const saved = await runAction(async () => {
      const { data } = await api.patch(`/admin/accounts/${selectedAccount.id}`, {
        ...accountEditForm,
        verified: selectedAccount.verified,
        suspended: selectedAccount.suspended,
        suspensionReason: selectedAccount.suspensionReason || null
      })
      setSelectedAccount(current => current?.id === selectedAccount.id
        ? { ...current, ...data.data }
        : current)
    }, `User information updated for ${selectedAccount.email}.`, 'accounts')

    if (saved) setIsEditingAccount(false)
  }

  const requestAccountDeletion = account => {
    setDeleteConfirmationText('')
    setPendingConfirmation({
      type: 'delete_account',
      account,
      title: 'Delete this user account?',
      description: 'This will soft-delete the account and revoke access. Order history, seller applications, and transaction records are retained, but this user will no longer be able to sign in.',
      confirmLabel: 'Delete account'
    })
  }

  const clearAccountFlag = account => runAction(async () => {
    const { data } = await api.delete(`/admin/accounts/${account.id}/flag`)
    setSelectedAccount(current => current?.id === account.id
      ? { ...current, ...data.data }
      : current)
  }, `Screening flag cleared for ${account.email}.`, 'accounts')

  const moderateProduct = product => {
    if (product.adminSuspended) {
      setPendingConfirmation({
        title: 'Reinstate this listing?',
        description: `"${product.name}" will become visible to buyers again. Its previous moderation history will be retained.`,
        confirmLabel: 'Reinstate listing',
        destructive: false,
        action: async () => {
          const restored = await runAction(
            () => api.patch(`/admin/products/${product.id}/moderation`, { suspended: false }),
            `Listing reinstated for ${product.name}.`,
            'products'
          )
          if (restored) setSelectedProduct(null)
        }
      })
      return
    }
    setRestrictionProduct(product)
    setRestrictionReasonCategory('')
    setRestrictionNote('')
    setRestrictionFormError('')
  }

  const submitProductRestriction = async () => {
    if (!restrictionProduct || busy) return
    if (!restrictionReasonCategory) {
      setRestrictionFormError('Choose a reason for restricting this listing.')
      return
    }

    const saved = await runAction(
      () => api.patch(`/admin/products/${restrictionProduct.id}/moderation`, {
        suspended: true,
        reasonCategory: restrictionReasonCategory,
        note: restrictionNote.trim() || null
      }),
      `Listing restricted for ${restrictionProduct.name}. Find it under Product Management > Admin restricted.`,
      'products'
    )
    if (saved) {
      setRestrictionProduct(null)
      setSelectedProduct(null)
      setRestrictionReasonCategory('')
      setRestrictionNote('')
      setRestrictionFormError('')
    }
  }

  const openProductInspection = product => {
    setSelectedProduct({ ...product, moderationHistory: [] })
    setIsProductDrawerFullscreen(false)
    setProductHistoryError(null)
    setProductHistoryLoadingId(product.id)
    api.get(`/admin/products/${product.id}/moderation-history`)
      .then(({ data }) => {
        setSelectedProduct(current => current?.id === product.id
          ? { ...current, moderationHistory: data.data }
          : current)
      })
      .catch(requestError => {
        setProductHistoryError({
          id: product.id,
          message: requestMessage(requestError, 'Could not load the moderation history.')
        })
      })
      .finally(() => {
        setProductHistoryLoadingId(current => current === product.id ? null : current)
      })
  }

  const viewSellerApplication = product => {
    changeSection('sellers')
    setSearch(product.shopName || '')
    setAppliedSearch(product.shopName || '')
    setFilter('all')
    setAppliedFilter('all')
    setSellerStateFilter('all')
    setSelectedProduct(null)
    setError('')
  }

  const viewSellerRestrictedProducts = product => {
    changeSection('products')
    setSearch(product.shopName || '')
    setAppliedSearch(product.shopName || '')
    setFilter('suspended')
    setAppliedFilter('suspended')
    setProductCategory('')
    setAppliedProductCategory('')
    setSelectedProduct(null)
    setError('')
  }

  const updateReturn = (item, status) => {
    const adminNote = window.prompt('Document the decision and the next step:', item.adminNote || '')
    if (adminNote === null) return
    if (!adminNote.trim()) {
      setError('Enter an explanation for the decision.')
      return
    }
    runAction(
      () => api.patch(`/admin/returns/${item.id}`, { status, adminNote }),
      `Return request marked ${status.replace('_', ' ')}.`,
      'returns'
    )
  }

  const updateCancellation = (item, status) => {
    const adminNote = window.prompt('Document the cancellation decision:', '')
    if (adminNote === null) return
    if (adminNote.trim().length < 5) {
      setError('Enter a decision explanation of at least five characters.')
      return
    }
    runAction(
      () => api.patch(`/admin/cancellations/${item.id}`, { status, adminNote: adminNote.trim() }),
      `Cancellation request ${status}.`,
      'cancellations'
    )
  }

  const updateRefund = (item, status) => {
    let referenceNumber = ''
    const verified = status === 'refunded' && item.paymentMethod === 'Cash on delivery'
    if (status === 'refunded' && item.paymentMethod === 'Cash on delivery') {
      referenceNumber = window.prompt('Enter the verified manual refund reference:')
      if (!referenceNumber) return
    } else if (item.paymentMethod === 'GCash' && status === 'processing') {
      referenceNumber = window.prompt('After initiating the refund in HitPay, enter its provider reference:')
      if (referenceNumber === null) return
    }
    const note = window.prompt('Add an audit note for this refund action:', '')
    if (note === null) return
    if (note.trim().length < 5) {
      setError('Enter an audit note of at least five characters.')
      return
    }
    const action = () => runAction(
      () => api.patch(`/admin/refunds/${item.id}`, {
        status,
        referenceNumber: referenceNumber || null,
        verified,
        note: note.trim()
      }),
      `Refund ${status}.`,
      'refunds'
    )
    if (verified) {
      setPendingConfirmation({
        title: 'Confirm the COD refund?',
        description: 'Confirm only after the refund was actually sent and verified outside this platform.',
        confirmLabel: 'Confirm refund sent',
        action
      })
    } else {
      action()
    }
  }

  const confirmPendingAction = async () => {
    if (pendingConfirmation?.type === 'delete_account') {
      if (deleteConfirmationText !== 'DELETE') return
      const { account } = pendingConfirmation
      setPendingConfirmation(null)
      setDeleteConfirmationText('')
      setSelectedAccount(current => current?.id === account.id ? null : current)
      setIsEditingAccount(false)
      await runAction(
        () => api.delete(`/admin/accounts/${account.id}`),
        `Account deleted for ${account.email}.`,
        'accounts'
      )
      return
    }

    if (['suspend_account', 'restore_account'].includes(pendingConfirmation?.type)) {
      const { account, type, refreshSection } = pendingConfirmation
      const sellerAction = refreshSection === 'sellers'
      const suspended = type === 'suspend_account'
      const reason = accountSuspensionReason.trim()
      if (suspended && !reason) {
        setAccountSuspensionError('Enter a reason before suspending this account.')
        return
      }

      setPendingConfirmation(null)
      setAccountSuspensionReason('')
      setAccountSuspensionError('')
      await runAction(
        () => saveAccountChanges(account, {
          verified: account.verified,
          suspended
        }, suspended ? reason : null),
        suspended
          ? sellerAction
            ? `Seller suspended. Find ${account.email} under Seller Verification > Approved > Find a specific record > Suspended sellers.`
            : `Account suspended. Find ${account.email} in User Management > Status > Suspended.`
          : sellerAction
            ? `Seller reactivated for ${account.email}.`
            : `Account access restored for ${account.email}.`,
        refreshSection || 'accounts'
      )
      return
    }

    if (pendingConfirmation?.type === 'logout') {
      setBusy(true)
      setError('')

      try {
        await api.post('/auth/logout')
      } catch (requestError) {
        if (requestError.response?.status !== 401) {
          setError('Unable to sign out. Please check your connection and try again.')
          setPendingConfirmation(null)
          setBusy(false)
          return
        }
      }

      clearAuthSession()
      clearNavigationProtection()
      clearDirtyProtection()
      navigate('/login', { replace: true })
      return
    }

    const action = pendingConfirmation?.action
    setPendingConfirmation(null)
    action?.()
  }

  const downloadEvidence = async file => {
    try {
      const { data } = await api.get(`/admin/return-evidence/${file.id}`, { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `order-evidence-${file.id}`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestMessage(requestError, 'Could not download return evidence.'))
    }
  }

  const saveSettings = event => {
    event.preventDefault()
    runAction(
      () => api.patch('/admin/settings', {
        ...settings,
        default_shipping_fee: Number(settings.default_shipping_fee),
        return_window_days: Number(settings.return_window_days),
        suspicious_order_amount: Number(settings.suspicious_order_amount)
      }).then(({ data }) => {
        const saved = { ...initialSettings, ...data.data }
        setSettings(saved)
        setSavedSettings(saved)
      }),
      'Platform settings saved.',
      'settings'
    )
  }

  const downloadReport = async () => {
    try {
      const { data } = await api.get('/admin/transactions/report.csv', { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `marketplace-transactions-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestMessage(requestError, 'The report could not be downloaded.'))
    }
  }

  const changeSection = nextSection => {
    if (nextSection !== section) {
      navigate(`${location.pathname}${location.search}${location.hash}`, {
        replace: Boolean(location.state?.adminSection),
        state: { ...location.state, adminSection: nextSection }
      })
    }
    setAccountType('all')
    if (isCompactNavigation) setIsSidebarOpen(false)
    setSearch('')
    setFilter('')
    setProductCategory('')
    setAppliedProductCategory('')
    setAppliedSearch('')
    setAppliedFilter('')
    setRecords([])
    setPagination(null)
    setError('')
  }

  const searchRecords = event => {
    event.preventDefault()
    if (
      search === appliedSearch
      && filter === appliedFilter
      && (section !== 'products' || productCategory === appliedProductCategory)
    ) return
    setAppliedSearch(search)
    setAppliedFilter(filter)
    if (section === 'products') setAppliedProductCategory(productCategory)
  }

  const resetProductFilters = () => {
    setSearch('')
    setAppliedSearch('')
    setFilter('')
    setAppliedFilter('')
    setProductCategory('')
    setAppliedProductCategory('')
  }

  const goToPage = async page => {
    if (!pagination || page < 1 || page > pagination.lastPage) return
    setBusy(true)
    try {
      await loadSection(section, page)
    } catch (requestError) {
      setError(requestMessage(requestError, 'Could not load this page of records.'))
    } finally {
      setBusy(false)
    }
  }

  const renderPagination = label => pagination && (
    <footer className="admin-account-pagination" aria-label={`${label} pagination`}>
      <span>
        Showing {pagination.total ? (pagination.currentPage - 1) * pagination.perPage + 1 : 0}
        {'–'}{pagination.total ? Math.min(pagination.currentPage * pagination.perPage, pagination.total) : 0}
        {' '}of {pagination.total} {label}
      </span>
      <div>
        <button
          type="button"
          disabled={pagination.currentPage <= 1 || busy}
          onClick={() => goToPage(pagination.currentPage - 1)}
        >
          Previous
        </button>
        {Array.from({ length: Math.min(pagination.lastPage, 5) }, (_, index) => {
          const firstPage = Math.max(1, Math.min(pagination.currentPage - 2, pagination.lastPage - 4))
          const page = firstPage + index
          return (
            <button
              key={page}
              type="button"
              className={pagination.currentPage === page ? 'active' : ''}
              aria-current={pagination.currentPage === page ? 'page' : undefined}
              onClick={() => goToPage(page)}
              disabled={busy}
            >
              {page}
            </button>
          )
        })}
        <button
          type="button"
          disabled={pagination.currentPage >= pagination.lastPage || busy}
          onClick={() => goToPage(pagination.currentPage + 1)}
        >
          Next
        </button>
      </div>
    </footer>
  )

  const isSectionLoading = loadedSection !== section
  const metrics = dashboard?.metrics
  const activeSellerFilter = appliedFilter || 'pending'
  const selectedSellerDetails = selectedSellerApplication?.details || {}
  const selectedSellerDocumentKeys = Object.keys(selectedSellerApplication?.documents || {})
  const selectedSellerBusinessAddress = [
    selectedSellerDetails.businessAddress,
    selectedSellerDetails.businessBarangay,
    selectedSellerDetails.businessCity
  ].filter(Boolean).join(', ')
  const selectedSellerPickupAddress = selectedSellerDetails.pickupAddress
    || [
      selectedSellerDetails.pickupStreet,
      selectedSellerDetails.pickupBarangay,
      selectedSellerDetails.pickupCity,
      selectedSellerDetails.pickupProvince
    ].filter(Boolean).join(', ')
  const selectedSellerExtraDetails = Object.entries(selectedSellerDetails).filter(([key, value]) => (
    !sellerGroupedFields.has(key)
    && !sellerDetailMetadata.has(key)
    && value !== null
    && value !== ''
  ))
  const sellerEmptyMessage = activeSellerFilter === 'pending'
    ? 'No applications awaiting review.'
    : activeSellerFilter === 'all'
      ? 'No submitted applications found.'
      : `No ${activeSellerFilter} applications found.`
  const monthlyOrders = dashboard?.monthlyOrders || []
  const dashboardPeriodLabel = dashboardPeriod === 'custom'
    ? dateRangeLabel(appliedCustomDateRange)
    : dashboardPeriodLabels[dashboardPeriod]
  const maxMonthlyOrders = Math.max(1, ...monthlyOrders.map(month => Number(month.orders) || 0))
  const chartPoints = monthlyOrders.map((month, index) => ({
    x: monthlyOrders.length > 1 ? 52 + index * (700 / (monthlyOrders.length - 1)) : 402,
    y: 190 - ((Number(month.orders) || 0) / maxMonthlyOrders) * 145,
    month
  }))
  const chartLine = chartPoints.map(point => `${point.x},${point.y}`).join(' ')
  const chartArea = chartPoints.length
    ? `M ${chartPoints[0].x},190 L ${chartLine.replaceAll(',', ' ')} L ${chartPoints[chartPoints.length - 1].x},190 Z`
    : ''
  const topCategories = dashboard?.topCategories || []
  const categoryUnitTotal = Number(dashboard?.categoryUnitTotal || 0)
  const adminUserName = adminUser?.name || 'Administrator'
  const adminInitials = adminUserName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join('')
  const pendingAdminActions =
    (Number(metrics?.pendingSellerApplications) || 0) +
    (Number(metrics?.pendingReturns) || 0)
  const renderNavigationItem = ([key, label, Icon]) => (
    <button
      type="button"
      className={section === key ? 'active' : ''}
      key={key}
      aria-current={section === key ? 'page' : undefined}
      aria-label={label}
      title={label}
      onClick={() => changeSection(key)}
    >
      <Icon size={17} aria-hidden="true" />
      <span>{label}</span>
      {key === 'sellers' && metrics?.pendingSellerApplications > 0 && (
        <small aria-label={`${metrics.pendingSellerApplications} pending seller applications`}>
          {metrics.pendingSellerApplications}
        </small>
      )}
      {key === 'returns' && metrics?.pendingReturns > 0 && (
        <small aria-label={`${metrics.pendingReturns} pending returns`}>
          {metrics.pendingReturns}
        </small>
      )}
    </button>
  )

  return (
    <main className="admin-dashboard">
      <header className="admin-topbar">
        <div className="admin-topbar-start">
          {isCompactNavigation && (
            <button
              type="button"
              className="admin-mobile-toggle"
              aria-label={`${isSidebarOpen ? 'Close' : 'Open'} admin navigation`}
              aria-expanded={isSidebarOpen}
              aria-controls="admin-sidebar"
              onClick={() => setIsSidebarOpen(open => !open)}
            >
              {isSidebarOpen
                ? <X size={19} aria-hidden="true" />
                : <Menu size={19} aria-hidden="true" />}
            </button>
          )}
          <Link to="/buyer" className="admin-brand" aria-label="Tuklas marketplace home">
            <img src="/images/tuklas_navy.png" alt="Tuklas" />
          </Link>
        </div>
        <div className="admin-topbar-actions">
          <button
            type="button"
            className="admin-notification-button"
            aria-label={`Review ${pendingAdminActions} pending admin actions`}
            onClick={() => changeSection(
              Number(metrics?.pendingSellerApplications) > 0 ? 'sellers' : 'returns'
            )}
          >
            <Bell size={18} aria-hidden="true" />
            {pendingAdminActions > 0 && <span>{pendingAdminActions}</span>}
          </button>
          {!isCompactNavigation && (
            <div className="admin-topbar-profile" title={adminUser?.email || 'Administrator'}>
              <span className="admin-profile-avatar">{adminInitials}</span>
              <span className="admin-profile-copy">
                <strong>{adminUserName}</strong>
                <small>Administrator</small>
              </span>
            </div>
          )}
        </div>
      </header>
      <div className={`admin-layout${isSidebarOpen ? ' is-sidebar-open' : ' is-sidebar-closed'}`}>
        {isCompactNavigation && isSidebarOpen && (
          <button
            type="button"
            className="admin-sidebar-backdrop"
            aria-label="Close admin navigation"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
        <aside
          id="admin-sidebar"
          className={`admin-sidebar${isCompactNavigation && isSidebarOpen ? ' is-open' : ''}`}
          aria-hidden={isCompactNavigation && !isSidebarOpen}
          inert={isCompactNavigation && !isSidebarOpen}
        >
          {isCompactNavigation && (
            <div className="admin-sidebar-mobile-header">
              <div className="admin-sidebar-mobile-profile">
                <span className="admin-profile-avatar">{adminInitials}</span>
                <span className="admin-profile-copy">
                  <strong>{adminUserName}</strong>
                  <small>Administrator</small>
                </span>
              </div>
              <button
                type="button"
                className="admin-sidebar-close"
                aria-label="Close admin navigation"
                onClick={() => setIsSidebarOpen(false)}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
          )}
          <nav className="admin-nav" aria-label="Administrator sections">
            <div className="admin-nav-primary">
              {renderNavigationItem(overviewNavigation)}
            </div>
            {navigationGroups.map(group => (
              <div className="admin-nav-group" key={group.label}>
                <h2>{group.label}</h2>
                {group.items.map(renderNavigationItem)}
              </div>
            ))}
          </nav>
          <div className="admin-sidebar-bottom">
            <button
              type="button"
              className="admin-sidebar-logout"
              aria-label="Log out"
              title="Log out"
              onClick={() => setPendingConfirmation({
                type: 'logout',
                title: 'Log out of the admin dashboard?',
                description: 'You will be signed out of your account.',
                confirmLabel: 'Log out'
              })}
            >
              <LogOut size={17} aria-hidden="true" />
              <span>Log out</span>
            </button>
          </div>
        </aside>
        {!isCompactNavigation && (
          <button
            type="button"
            className="admin-sidebar-edge-toggle"
            aria-label={`${isSidebarOpen ? 'Collapse' : 'Expand'} admin sidebar`}
            aria-expanded={isSidebarOpen}
            aria-controls="admin-sidebar"
            onClick={() => setIsSidebarOpen(open => !open)}
          >
            {isSidebarOpen
              ? <ChevronLeft size={16} aria-hidden="true" />
              : <ChevronRight size={16} aria-hidden="true" />}
          </button>
        )}
        <div className="admin-main">
          <section className="admin-content">
            {section === 'overview' && (
              <div className="admin-page-heading admin-page-heading-actions-only">
                <div className="admin-heading-actions">
                  <label className="admin-dashboard-period-control">
                    <span>Date range</span>
                    <select
                      value={dashboardPeriod}
                      aria-label="Filter dashboard by date range"
                      onChange={event => {
                        const period = event.target.value
                        if (period === 'custom') {
                          setPeriodBeforeCustom(dashboardPeriod)
                          setDashboardPeriod(period)
                          setIsCustomRangeModalOpen(true)
                        } else {
                          setDashboardPeriod(period)
                        }
                      }}
                    >
                      {Object.entries(dashboardPeriodLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {value === 'custom' && dashboardPeriod === 'custom'
                            ? dateRangeLabel(appliedCustomDateRange)
                            : label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}
            {error && <Alert type="error">{error}</Alert>}
            {isSectionLoading && <p className="admin-empty">Loading...</p>}

          {!isSectionLoading && section === 'overview' && metrics && (
            <>
              <div className="admin-metrics">
                <article>
                  <span>New users</span>
                  <strong>{Number(metrics.users || 0).toLocaleString()}</strong>
                  <small>{Number(metrics.verifiedUsers || 0).toLocaleString()} verified accounts</small>
                </article>
                <article>
                  <span>Seller applications</span>
                  <strong>{Number(metrics.sellerApplications || 0).toLocaleString()}</strong>
                  <small>{Number(metrics.pendingSellerApplications || 0).toLocaleString()} awaiting review</small>
                </article>
                <article>
                  <span>Orders</span>
                  <strong>{Number(metrics.orders || 0).toLocaleString()}</strong>
                  <small>{Number(metrics.completedOrders || 0).toLocaleString()} delivered</small>
                </article>
              </div>

              <section className="admin-panel admin-activity-panel">
                <header>
                  <div>
                    <h2>Monthly orders</h2>
                    <p>Order volume over {dashboardPeriodLabel.toLowerCase()}</p>
                  </div>
                  <span className="admin-chart-legend"><i /> Orders</span>
                </header>
                {chartPoints.length ? (
                  <svg
                    className="admin-orders-chart"
                    viewBox="0 0 800 230"
                    role="img"
                    aria-label={`Monthly order volume over ${dashboardPeriodLabel.toLowerCase()}`}
                  >
                    <defs>
                      <linearGradient id="admin-orders-area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#2532a4" stopOpacity=".16" />
                        <stop offset="100%" stopColor="#2532a4" stopOpacity=".01" />
                      </linearGradient>
                    </defs>
                    {[190, 154, 118, 82, 46].map((y, index) => (
                      <g key={y}>
                        <line x1="44" x2="778" y1={y} y2={y} />
                        <text x="35" y={y + 4} textAnchor="end">
                          {Math.round(maxMonthlyOrders * (index / 4))}
                        </text>
                      </g>
                    ))}
                    <path d={chartArea} />
                    <polyline points={chartLine} />
                    {chartPoints.map(point => (
                      <circle key={point.month.month} cx={point.x} cy={point.y} r="3.5" />
                    ))}
                    {chartPoints.map(point => (
                      <text
                        key={`${point.month.month}-label`}
                        x={point.x}
                        y="218"
                        textAnchor="middle"
                      >
                        {point.month.month.split(' ')[0]}
                      </text>
                    ))}
                  </svg>
                ) : (
                  <p className="admin-empty">Order activity will appear here when available.</p>
                )}
              </section>

              <div className="admin-overview-grid">
                <section className="admin-panel admin-overview-panel">
                  <header>
                    <div>
                      <h2>Recent orders</h2>
                      <p>Latest marketplace transactions</p>
                    </div>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => changeSection('transactions')}
                    >
                      View all orders
                    </button>
                  </header>
                  {recentOrders.length ? (
                    <div className="admin-table-wrap">
                      <table className="admin-recent-orders">
                        <thead>
                          <tr>
                            <th>Order</th>
                            <th>Placed</th>
                            <th>Status</th>
                            <th>Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentOrders.slice(0, 5).map(order => (
                            <tr key={order.id}>
                              <td>{order.id}</td>
                              <td>{showShortDate(order.placedAt)}</td>
                              <td>
                                <span
                                  className={`admin-order-status ${String(order.status || 'pending').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                                >
                                  {order.status}
                                </span>
                              </td>
                              <td>{money(order.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="admin-empty">No orders have been placed yet.</p>
                  )}
                </section>

                <section className="admin-panel admin-overview-panel admin-category-panel">
                  <header>
                    <div>
                      <h2>Top-selling categories</h2>
                      <p>Top categories in {dashboardPeriodLabel.toLowerCase()}</p>
                    </div>
                  </header>
                  {topCategories.length ? (
                    <div className="admin-category-list">
                      {topCategories.map(({ category, quantity }) => (
                        <div className="admin-category-row" key={category}>
                          <div>
                            <span>{category}</span>
                            <small>{quantity} units · {Math.round(quantity / categoryUnitTotal * 100)}%</small>
                          </div>
                          <div
                            className="admin-category-track"
                            role="meter"
                            aria-label={`${category} share of units in ${dashboardPeriodLabel.toLowerCase()}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(quantity / categoryUnitTotal * 100)}
                          >
                            <span style={{ width: `${quantity / categoryUnitTotal * 100}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="admin-empty">Category sales will appear as orders are placed.</p>
                  )}
                </section>
              </div>

              <p className="admin-info">
                <AlertTriangle size={17} aria-hidden="true" />
                Suspicious transaction flags are screening signals, not proof of wrongdoing.
              </p>
            </>
          )}

          {!isSectionLoading && section === 'sellers' && (
            <section className="admin-seller-verification">
              <div className="admin-seller-toolbar">
                <div className="admin-seller-tabs" role="tablist" aria-label="Seller application status">
                  {[
                    ['pending', 'Awaiting Review', sellerCounts.pending],
                    ['approved', 'Approved', sellerCounts.approved],
                    ['rejected', 'Rejected', sellerCounts.rejected],
                    ['all', 'All', sellerCounts.all]
                  ].map(([status, label, count]) => {
                    const active = (appliedFilter || 'pending') === status

                    return (
                      <button
                        key={status}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={active ? 'is-active' : ''}
                        onClick={() => {
                          setFilter(status)
                          setAppliedFilter(status)
                          setSellerStateFilter('all')
                          setError('')
                        }}
                      >
                        {label} <span>{count}</span>
                      </button>
                    )
                  })}
                </div>
                <label className="admin-seller-state-filter">
                  <span>Find a specific record</span>
                  <select
                    value={sellerStateFilter}
                    aria-label="Find suspended sellers or archived applications"
                    onChange={event => {
                      const nextState = event.target.value
                      setSellerStateFilter(nextState)
                      if (nextState === 'suspended') {
                        setFilter('approved')
                        setAppliedFilter('approved')
                      } else if (nextState === 'archived') {
                        setFilter('all')
                        setAppliedFilter('all')
                      }
                      setError('')
                    }}
                  >
                    <option value="all">No extra filter</option>
                    <option value="suspended">Suspended sellers ({sellerCounts.suspended || 0})</option>
                    <option value="archived">Archived applications ({sellerCounts.archived || 0})</option>
                  </select>
                </label>
                <form className="admin-seller-search" onSubmit={searchRecords}>
                  <label>
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                      placeholder="Search shop, applicant, or ID..."
                      aria-label="Search seller applications by shop, applicant, or ID"
                    />
                  </label>
                </form>
              </div>

              <div className="admin-seller-table-wrap">
                <table className="admin-seller-table">
                  <thead>
                    <tr>
                      <th scope="col">Applicant / shop name</th>
                      <th scope="col">Category</th>
                      <th scope="col">Submission date</th>
                      <th scope="col">Documents</th>
                      <th scope="col">Status</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map(application => {
                      const documentKeys = Object.keys(application.documents || {})
                      const actions = sellerActions(application)
                      const sellerStatus = application.status === 'approved' && application.applicant?.suspended
                        ? 'suspended'
                        : application.status
                      const sellerStatusLabel = sellerStatus === 'pending'
                        ? 'Awaiting Review'
                        : sellerStatus.charAt(0).toUpperCase() + sellerStatus.slice(1)

                      return (
                        <tr key={application.id}>
                          <td>
                            <div className="admin-seller-applicant-cell">
                              <strong>{application.shopName}</strong>
                              <span>{application.applicant?.name || 'Applicant'}</span>
                              <small>{application.applicant?.email}</small>
                            </div>
                          </td>
                          <td>{application.category || 'Not provided'}</td>
                          <td>{accountDate(application.submittedAt)}</td>
                          <td>
                            <div className="admin-seller-document-summary">
                              <strong>{documentKeys.length} {documentKeys.length === 1 ? 'document' : 'documents'}</strong>
                              <small>
                                {documentKeys.length
                                  ? documentKeys.slice(0, 3).map(key => sellerDocumentLabels[key] || key).join(', ')
                                  : 'No documents uploaded'}
                                {documentKeys.length > 3 ? ` +${documentKeys.length - 3} more` : ''}
                              </small>
                            </div>
                          </td>
                          <td>
                            <span className={`admin-seller-status is-${sellerStatus}`}>
                              {sellerStatusLabel}
                            </span>
                          </td>
                          <td>
                            <div className="admin-table-actions">
                              <button
                                type="button"
                                className={`admin-seller-open-button${application.status === 'pending' ? ' is-primary' : ''}`}
                                onClick={() => openSellerApplication(application)}
                              >
                                {application.status === 'pending' ? 'Review application' : 'View details'}
                              </button>
                              {actions.length > 0 && (
                                <AdminActionMenu
                                  label={`Actions for ${application.shopName}`}
                                  items={actions}
                                  disabled={busy}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {!records.length && (
                      <tr>
                        <td colSpan="6">
                          <p className="admin-empty">
                            {sellerStateFilter === 'suspended'
                              ? 'No suspended sellers found.'
                              : sellerStateFilter === 'archived'
                                ? 'No archived applications found.'
                                : appliedSearch ? 'No seller applications match your search.' : sellerEmptyMessage}
                          </p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {renderPagination('applications')}
            </section>
          )}

          {!isSectionLoading && ['accounts', 'products', 'transactions', 'returns', 'cancellations', 'refunds'].includes(section) && (
            <>
              {section === 'products' && (
                <>
                  <header className="admin-section-heading">
                    <p>Review marketplace listings, seller details, and moderation status.</p>
                  </header>
                  <form className="admin-product-filters" onSubmit={searchRecords}>
                    <label className="admin-product-search">
                      <Search size={16} aria-hidden="true" />
                      <input
                        type="search"
                        value={search}
                        onChange={event => setSearch(event.target.value)}
                        placeholder="Search product, category, SKU"
                        aria-label="Search products by name, category, SKU, or seller"
                      />
                    </label>
                    <select
                      value={productCategory}
                      aria-label="Filter products by category"
                      onChange={event => setProductCategory(event.target.value)}
                    >
                      <option value="">All categories</option>
                      {productCategories.map(category => <option key={category} value={category}>{category}</option>)}
                    </select>
                    <select
                      value={filter}
                      aria-label="Filter products by listing status"
                      onChange={event => setFilter(event.target.value)}
                    >
                      <option value="">All statuses</option>
                      <option value="active">Active</option>
                      <option value="restricted">Restricted</option>
                      <option value="out_of_stock">Out of stock</option>
                      <option value="draft">Draft</option>
                    </select>
                    <button className="admin-button primary" type="submit">Apply</button>
                    {(search || productCategory || filter) && (
                      <button className="admin-button secondary" type="button" onClick={resetProductFilters}>
                        Reset
                      </button>
                    )}
                  </form>
                </>
              )}
              {section !== 'accounts' && section !== 'products' && (
                <form className="admin-filters" onSubmit={searchRecords}>
                  {section === 'transactions' && (
                    <input
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                      placeholder="Search order, buyer, shop"
                    />
                  )}
                  <select value={filter} onChange={event => setFilter(event.target.value)}>
                    <option value="">All statuses</option>
                    {section === 'transactions' && ['Order placed', 'Preparing', 'Ready to ship', 'Shipped', 'Out for delivery', 'Delivered', 'Cancelled'].map(status => <option key={status}>{status}</option>)}
                    {section === 'returns' && ['pending', 'under_review', 'approved', 'rejected', 'resolved'].map(status => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                    {section === 'cancellations' && ['pending', 'approved', 'rejected'].map(status => <option key={status}>{status}</option>)}
                    {section === 'refunds' && ['approved', 'processing', 'refunded', 'failed'].map(status => <option key={status}>{status}</option>)}
                  </select>
                  <button className="admin-button primary" type="submit">Apply</button>
                  {section === 'transactions' && <button className="admin-button secondary" type="button" onClick={downloadReport}><Download size={15} /> CSV report</button>}
                </form>
              )}

              {section === 'accounts' && (
                <div className="admin-account-panel">
                  <div className="admin-account-toolbar">
                    <div className="admin-account-tabs" role="tablist" aria-label="User roles">
                      {[
                        ['all', 'All Users'],
                        ['buyers', 'Buyers'],
                        ['sellers', 'Sellers']
                      ].map(([type, label]) => (
                        <button
                          key={type}
                          type="button"
                          role="tab"
                          aria-selected={accountType === type}
                          className={accountType === type ? 'active' : ''}
                          onClick={() => {
                            setAccountType(type)
                          }}
                        >
                          {label} <span>({accountCounts[type] || 0})</span>
                        </button>
                      ))}
                    </div>
                    <form className="admin-account-filters" onSubmit={searchRecords}>
                      <label className="admin-account-search">
                        <Search size={16} aria-hidden="true" />
                        <input
                          type="search"
                          value={search}
                          onChange={event => setSearch(event.target.value)}
                          placeholder="Search by name, email, or user ID..."
                          aria-label="Search users by name, email, or user ID"
                        />
                      </label>
                      <select
                        value={filter}
                        aria-label="Filter users by account or verification status"
                        onChange={event => {
                          const nextFilter = event.target.value
                          setFilter(nextFilter)
                          setAppliedFilter(nextFilter)
                        }}
                      >
                        <option value="">All Statuses</option>
                        <option value="unverified">Unverified</option>
                        <option value="flagged">Flagged</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </form>
                  </div>

                  <p className="admin-account-filter-hint">
                    Suspended accounts stay in this list. Choose <strong>Suspended</strong> in the status filter above to find them.
                  </p>

                  <div className="admin-account-table-wrap">
                    <table className="admin-account-table">
                      <thead>
                        <tr>
                          <th scope="col">User</th>
                          <th scope="col">Role</th>
                          <th scope="col">Verification</th>
                          <th scope="col">Activity</th>
                          <th scope="col">Account status</th>
                          <th scope="col">Joined</th>
                          <th scope="col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {records.map(account => {
                          const role = account.sellerApplication?.status === 'approved' ? 'Seller' : 'Buyer'
                          const status = account.suspended
                            ? 'Suspended'
                            : account.flagged ? 'Flagged' : 'Active'
                          const statusClass = account.suspended
                            ? 'suspended'
                            : account.flagged ? 'flagged' : 'active'

                          return (
                            <tr key={account.id}>
                              <td>
                                <div className="admin-account-user">
                                  <span className="admin-account-avatar">{accountInitials(account.name)}</span>
                                  <span>
                                    <strong>
                                      {account.name}
                                      {account.flagged && (
                                        <AlertTriangle size={14} aria-label="Account has a screening flag" />
                                      )}
                                    </strong>
                                    <small>{account.email}</small>
                                  </span>
                                </div>
                              </td>
                              <td><span className="admin-account-role">{role}</span></td>
                              <td>
                                <span className={`admin-account-verification${account.verified ? ' is-verified' : ''}`}>
                                  <i aria-hidden="true" />
                                  {account.verified ? 'Verified' : 'Unverified'}
                                </span>
                              </td>
                              <td>{account.ordersCount} {account.ordersCount === 1 ? 'order' : 'orders'}</td>
                              <td><span className={`admin-account-status is-${statusClass}`}>{status}</span></td>
                              <td>{accountDate(account.createdAt)}</td>
                              <td>
                                <div className="admin-table-actions">
                                  <button
                                    type="button"
                                    className="admin-account-view"
                                    onClick={() => openAccountDetails(account)}
                                  >
                                    View details
                                  </button>
                                  <AdminActionMenu
                                    label={`Actions for ${account.name}`}
                                    disabled={busy}
                                    items={[
                                      {
                                        label: 'Edit user information',
                                        onSelect: () => openAccountDetails(account, true)
                                      },
                                      {
                                        label: account.suspended ? 'Reactivate account' : 'Suspend account',
                                        destructive: !account.suspended,
                                        onSelect: () => updateAccount(account, { suspended: !account.suspended })
                                      },
                                      {
                                        label: 'Delete account',
                                        destructive: true,
                                        onSelect: () => requestAccountDeletion(account)
                                      }
                                    ]}
                                  />
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                        {!records.length && (
                          <tr>
                            <td colSpan="7" className="admin-account-empty">
                              No accounts match your search.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                </div>
              )}

              {section === 'products' && (
                <div className="admin-record-list admin-product-list">
                  {records.map(product => {
                    const status = adminProductStatus(product)
                    const lowStock = !product.adminSuspended
                      && product.isActive
                      && Number(product.stock) > 0
                      && Number(product.stock) <= Number(product.criticalStockLevel ?? 5)
                    const isTestDemo = isTestOrDemoProduct(product)

                    return (
                      <article
                        className="admin-record admin-product-record"
                        key={product.id}
                        onClick={event => {
                          if (event.target.closest('button')) return
                          openProductInspection(product)
                        }}
                      >
                        <img src={product.imageUrl} alt="" />
                        <div className="admin-product-summary">
                          <div className="admin-product-title-row">
                            <h3>{product.name}</h3>
                            <span className={`admin-product-status is-${status}`}>
                              {status === 'out-of-stock'
                                ? 'Out of stock'
                                : status === 'active' ? 'Active' : status === 'restricted' ? 'Restricted' : 'Draft'}
                            </span>
                            {lowStock && <span className="admin-product-signal is-low-stock">Low stock</span>}
                            {isTestDemo && <span className="admin-product-signal is-demo">Demo / Test</span>}
                          </div>
                          <span className="admin-product-meta">
                            {product.shopName} <i>•</i> {product.category}
                            {product.sku && <> <i>•</i> SKU <code>{product.sku}</code></>}
                          </span>
                          <small className="admin-product-stockline">
                            <strong>{money(product.price)}</strong>
                            <i>•</i>
                            <span className={lowStock ? 'is-low-stock' : ''}>{product.stock} in stock</span>
                            <i>•</i>
                            {product.isActive ? 'Seller listed' : 'Draft listing'}
                          </small>
                          {product.adminSuspended && product.moderationReason && (
                            <small className="admin-danger-text">Restriction reason: {product.moderationReason}</small>
                          )}
                        </div>
                        <div className="admin-product-actions">
                          <button
                            type="button"
                            className="admin-product-inspect-link"
                            onClick={() => openProductInspection(product)}
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            className={`admin-product-moderation-button${product.adminSuspended ? ' is-reinstate' : ''}`}
                            disabled={busy}
                            onClick={() => moderateProduct(product)}
                          >
                            {product.adminSuspended ? 'Reinstate listing' : 'Restrict listing'}
                          </button>
                        </div>
                      </article>
                    )
                  })}
                  {!records.length && (
                    <div className="admin-product-empty">
                      <p>{search || filter || productCategory ? 'No products match the selected filters.' : 'No product listings are available yet.'}</p>
                      {(search || filter || productCategory) && (
                        <button type="button" className="admin-button secondary" onClick={resetProductFilters}>
                          Reset filters
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {section === 'transactions' && <div className="admin-record-list">{records.map(order => (
                <article className={`admin-record ${order.suspicious ? 'admin-suspicious' : ''}`} key={order.id}>
                  <header><div><h3>Order {order.id}</h3><span>{showDate(order.placedAt)} · {order.status}</span></div><strong>{money(order.total)}</strong></header>
                  <p><strong>Buyer:</strong> {order.buyer.name} ({order.buyer.email}) · <strong>Shop:</strong> {order.shopName}</p>
                  <p>{order.items.map(item => `${item.name} × ${item.quantity}`).join(' · ')}</p>
                  <small>Subtotal {money(order.subtotal)} · shipping {money(order.shippingFee)} · discount {money(order.discountAmount)} · {order.paymentMethod}</small>
                  {order.returnStatus && <small>Return request: {order.returnStatus.replace('_', ' ')}</small>}
                  {order.suspicious && <div className="admin-warning"><AlertTriangle size={15} /> Review flag: {order.suspiciousReasons.join(' ')}</div>}
                </article>
              ))}{!records.length && <p className="admin-empty">No transactions match the selected filters.</p>}</div>}

              {section === 'cancellations' && <div className="admin-record-list">{records.map(item => (
                <article className="admin-record" key={item.id}>
                  <header><div><h3>Cancellation · Order {item.order.id}</h3><span>{item.status} · {showDate(item.createdAt)}</span></div><strong>{item.order.paymentMethod} / {item.order.paymentStatus}</strong></header>
                  <p><strong>{item.reason}</strong>{item.description ? ` · ${item.description}` : ''}</p>
                  <p>Buyer: {item.buyer.name} ({item.buyer.email}) · Shop: {item.order.seller} · Order status: {item.order.status}</p>
                  {item.sellerResponse && <p>Seller response: {item.sellerResponse}</p>}
                  {item.adminNote && <p>Administrator note: {item.adminNote}</p>}
                  {item.status === 'pending' && <footer>
                    <button type="button" className="admin-button danger" disabled={busy} onClick={() => updateCancellation(item, 'rejected')}>Reject with reason</button>
                    <button type="button" className="admin-button primary" disabled={busy} onClick={() => updateCancellation(item, 'approved')}>Approve cancellation</button>
                  </footer>}
                </article>
              ))}{!records.length && <p className="admin-empty">No cancellation requests.</p>}</div>}

              {section === 'returns' && <>
                <p className="admin-settings-hint">Review the buyer’s evidence and seller response. COD refunds are manual; GCash refunds remain pending until confirmed by HitPay.</p>
                <div className="admin-record-list">{records.map(item => (
                  <article className="admin-record" key={item.id}>
                    <header><div><h3>Return/refund · Order {item.order.id}</h3><span>{item.status.replace('_', ' ')} · {showDate(item.createdAt)} · Refund {item.refundStatus?.replace('_', ' ')}</span></div><strong>{money(item.requestedAmount)} requested of {money(item.order.total)}</strong></header>
                    <p><strong>{item.reason}</strong> · {item.description}</p>
                    <p>Buyer: {item.buyer.name} ({item.buyer.email}) · Shop: {item.order.shopName} · {item.order.paymentMethod} · Order status: {item.order.status}</p>
                    <small>Resolution: {item.resolutionType?.replaceAll('_', ' ')} · {item.refundType} refund · {item.order.paymentStatus}</small>
                    <small>{item.order.items.map(product => `${product.name} × ${product.quantity}`).join(' · ')}</small>
                    {item.sellerResponse && <p>Seller response: {item.sellerResponse}</p>}
                    <div className="admin-documents">{item.evidence?.map(file => <button key={file.id} type="button" onClick={() => downloadEvidence(file)}><Download size={14} /> Evidence ({file.mimeType})</button>)}</div>
                    {item.adminNote && <p className="admin-note">Previous note: {item.adminNote}</p>}
                    <footer>
                      {item.status === 'pending' && <button type="button" className="admin-button secondary" disabled={busy} onClick={() => updateReturn(item, 'under_review')}>Start review</button>}
                      {['pending', 'under_review'].includes(item.status) && <><button type="button" className="admin-button danger" disabled={busy} onClick={() => updateReturn(item, 'rejected')}>Reject</button><button type="button" className="admin-button primary" disabled={busy} onClick={() => updateReturn(item, 'approved')}>Approve</button></>}
                    </footer>
                  </article>
                ))}{!records.length && <p className="admin-empty">No return or dispute requests match the selected filter.</p>}</div>
              </>}
              {section === 'refunds' && <div className="admin-record-list">{records.map(item => (
                <article className="admin-record" key={item.id}>
                  <header><div><h3>Refund · Order {item.orderId}</h3><span>{item.paymentMethod} · {item.status} · {showDate(item.createdAt)}</span></div><strong>{money(item.amount)}</strong></header>
                  <p>Buyer: {item.buyer || '—'}{item.destination ? ` · Refund destination: ${item.destination}` : ''}</p>
                  {item.originalPaymentReference && <small>Original payment reference: {item.originalPaymentReference}</small>}
                  {item.providerReference && <small>Reference: {item.providerReference}</small>}
                  {item.failureReason && <p className="admin-warning">{item.failureReason}</p>}
                  {!!item.history?.length && <details><summary>Refund action history</summary>{item.history.map((action, index) => <p key={`${action.createdAt}-${index}`}>{showDate(action.createdAt)} · {action.admin || 'Administrator'} · {action.action}: {action.note}{action.referenceNumber ? ` · Ref ${action.referenceNumber}` : ''}</p>)}</details>}
                  {item.paymentMethod === 'Cash on delivery' && item.status === 'approved' && <footer><button type="button" className="admin-button secondary" disabled={busy} onClick={() => updateRefund(item, 'processing')}>Start manual refund</button></footer>}
                  {item.paymentMethod === 'Cash on delivery' && item.status === 'processing' && <footer><button type="button" className="admin-button primary" disabled={busy} onClick={() => updateRefund(item, 'refunded')}>Confirm verified refund</button><button type="button" className="admin-button danger" disabled={busy} onClick={() => updateRefund(item, 'failed')}>Record failure</button></footer>}
                  {item.paymentMethod === 'GCash' && <>
                    {item.status === 'approved' && <footer><button type="button" className="admin-button secondary" disabled={busy} onClick={() => updateRefund(item, 'processing')}>Record HitPay refund initiation</button></footer>}
                    <p className="admin-settings-hint">Use the HitPay merchant dashboard to process this refund. This integration does not mark it complete without provider confirmation.</p>
                  </>}
                </article>
              ))}{!records.length && <p className="admin-empty">No refund transactions found.</p>}</div>}
              {renderPagination(section === 'accounts'
                ? 'users'
                : section === 'products' ? 'products' : 'records')}
            </>
          )}

          {!isSectionLoading && section === 'settings' && (
            <form className="admin-settings admin-panel" onSubmit={saveSettings}>
              <p>These controls are enforced by checkout, return-request, and transaction-review flows.</p>
              <label>Default shipping fee (₱)<input type="number" min="0" step="0.01" value={settings.default_shipping_fee} onChange={event => setSettings(current => ({ ...current, default_shipping_fee: event.target.value }))} /></label>
              <label>Suspicious order amount threshold (₱)<input type="number" min="0.01" step="0.01" value={settings.suspicious_order_amount} onChange={event => setSettings(current => ({ ...current, suspicious_order_amount: event.target.value }))} /></label>
              <label>Return request window (days)<input type="number" min="1" max="365" value={settings.return_window_days} onChange={event => setSettings(current => ({ ...current, return_window_days: event.target.value }))} /></label>
              <label>Marketplace support email<input type="email" maxLength="255" value={settings.support_email || ''} onChange={event => setSettings(current => ({ ...current, support_email: event.target.value }))} /></label>
              <label className="admin-checkbox"><input type="checkbox" checked={settings.buyer_verification_required} onChange={event => setSettings(current => ({ ...current, buyer_verification_required: event.target.checked }))} /> Require admin-verified buyer accounts at checkout</label>
              <label className="admin-checkbox"><input type="checkbox" checked={settings.returns_enabled} onChange={event => setSettings(current => ({ ...current, returns_enabled: event.target.checked }))} /> Accept buyer return requests</label>
              <button type="submit" className="admin-button primary" disabled={busy}>{busy ? 'Saving…' : 'Save platform settings'}</button>
            </form>
          )}
        </section>
      </div>
      </div>
      <Modal
        isOpen={Boolean(selectedAccount)}
        onClose={() => {
          setSelectedAccount(null)
          setIsAccountDetailFullscreen(false)
          setIsEditingAccount(false)
        }}
        title="ACCOUNT DETAILS"
        overlayClassName={`admin-account-detail-overlay${isAccountDetailFullscreen ? ' is-fullscreen' : ''}`}
        className={`admin-account-details-modal${isAccountDetailFullscreen ? ' is-fullscreen' : ''}`}
        headerActions={selectedAccount && (
          <button
            type="button"
            className="admin-account-fullscreen"
            aria-label={isAccountDetailFullscreen ? 'Exit full screen' : 'Full screen'}
            aria-pressed={isAccountDetailFullscreen}
            title={isAccountDetailFullscreen ? 'Collapse account details' : 'Expand to full screen'}
            onClick={() => setIsAccountDetailFullscreen(value => !value)}
          >
            {isAccountDetailFullscreen
              ? <Minimize2 size={16} aria-hidden="true" />
              : <Expand size={16} aria-hidden="true" />}
            <span>{isAccountDetailFullscreen ? 'Collapse' : 'Full screen'}</span>
          </button>
        )}
      >
        {selectedAccount && (
          <div className={`admin-account-detail${isAccountDetailFullscreen ? ' is-fullscreen' : ''}`}>
            {error && <p className="admin-account-inline-error" role="alert">{error}</p>}
            <div className="admin-account-detail-identity">
              <span className="admin-account-detail-avatar">{accountInitials(selectedAccount.name)}</span>
              <div>
                <div className="admin-account-detail-name">
                  <h3>{selectedAccount.name}</h3>
                  <span className="admin-account-role">
                    {selectedAccount.sellerApplication?.status === 'approved' ? 'Seller' : 'Buyer'}
                  </span>
                  <span className={`admin-account-status is-${selectedAccount.suspended
                    ? 'suspended'
                    : selectedAccount.flagged ? 'flagged' : 'active'}`}
                  >
                    {selectedAccount.suspended
                      ? 'Suspended'
                      : selectedAccount.flagged ? 'Flagged' : 'Active'}
                  </span>
                </div>
                <p>{selectedAccount.email}</p>
                <div className="admin-account-detail-meta">
                  <span>Joined {accountDate(selectedAccount.createdAt)}</span>
                </div>
              </div>
            </div>

            {isEditingAccount ? (
              <form className="admin-account-edit-form" onSubmit={saveAccountProfile}>
                <label>
                  Full name
                  <input
                    type="text"
                    maxLength={255}
                    value={accountEditForm.name}
                    onChange={event => setAccountEditForm(current => ({ ...current, name: event.target.value }))}
                    required
                  />
                </label>
                <label>
                  Email address
                  <input
                    type="email"
                    maxLength={255}
                    value={accountEditForm.email}
                    onChange={event => setAccountEditForm(current => ({ ...current, email: event.target.value }))}
                    required
                  />
                </label>
                <label>
                  Phone number
                  <input
                    type="tel"
                    maxLength={40}
                    value={accountEditForm.phone}
                    onChange={event => setAccountEditForm(current => ({ ...current, phone: event.target.value }))}
                  />
                </label>
                <p className="admin-settings-hint">Changing the email address will require the user to verify the new address again.</p>
                <div className="admin-account-moderation-actions">
                  <button
                    type="button"
                    className="admin-button secondary"
                    disabled={busy}
                    onClick={() => setIsEditingAccount(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="admin-button primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {selectedAccount.flagged && (
                  <div className="admin-account-alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <strong>Screening Signal Detected</strong>
                      <p>{selectedAccount.flagReason}</p>
                    </div>
                    <button
                      type="button"
                      className="admin-account-clear-flag"
                      disabled={busy}
                      onClick={() => clearAccountFlag(selectedAccount)}
                    >
                      Clear Flag
                    </button>
                  </div>
                )}

                {selectedAccount.suspensionReason && (
                  <div className="admin-account-alert is-restriction">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <strong>Access restriction</strong>
                      <p>{selectedAccount.suspensionReason}</p>
                    </div>
                  </div>
                )}

                <div className="admin-account-detail-grid">
                  <section className="admin-account-detail-card">
                    <h3>Contact &amp; account details</h3>
                    <dl>
                      <div><dt>Email Address</dt><dd>{selectedAccount.email}</dd></div>
                      <div><dt>Phone Number</dt><dd>{selectedAccount.phone || 'Not provided'}</dd></div>
                      <div><dt>Orders</dt><dd>{selectedAccount.ordersCount}</dd></div>
                      {selectedAccount.sellerApplication && (
                        <div>
                          <dt>Seller application</dt>
                          <dd>{selectedAccount.sellerApplication.shopName} · {selectedAccount.sellerApplication.status}</dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  <section className="admin-account-moderation">
                    <h3>Account moderation</h3>
                    <p>Restrict platform access if this account violates Tuklas marketplace policies.</p>
                    <div className="admin-account-access-status">
                      <strong>Access status</strong>
                      <span>Current: {selectedAccount.suspended ? 'Suspended' : 'Active'}</span>
                    </div>
                    <div className="admin-account-moderation-actions">
                      <button
                        type="button"
                        className="admin-button secondary"
                        disabled={busy}
                        onClick={() => openAccountDetails(selectedAccount, true)}
                      >
                        Edit information
                      </button>
                      <button
                        type="button"
                        className={`admin-button ${selectedAccount.suspended ? 'primary' : 'danger'}`}
                        disabled={busy}
                        onClick={() => updateAccount(selectedAccount, { suspended: !selectedAccount.suspended })}
                      >
                        {selectedAccount.suspended ? 'Restore access' : 'Suspend account'}
                      </button>
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
      <Modal
        isOpen={Boolean(selectedSellerApplication)}
        onClose={() => {
          setSelectedSellerApplication(null)
          setIsSellerDrawerFullscreen(false)
          setSellerDocumentPreview(null)
        }}
        title={selectedSellerApplication
          ? `${selectedSellerApplication.status === 'pending' ? 'Review application' : 'Seller application'}: ${selectedSellerApplication.shopName}`
          : 'Seller application'}
        overlayClassName={`admin-seller-review-overlay${isSellerDrawerFullscreen ? ' is-fullscreen' : ''}`}
        className={`admin-seller-review-modal${isSellerDrawerFullscreen ? ' is-fullscreen' : ''}`}
        headerActions={selectedSellerApplication && (
          <button
            type="button"
            className="admin-account-fullscreen"
            aria-label={isSellerDrawerFullscreen ? 'Exit full screen' : 'Full screen'}
            aria-pressed={isSellerDrawerFullscreen}
            title={isSellerDrawerFullscreen ? 'Collapse application details' : 'Expand to full screen'}
            onClick={() => {
              setSellerDocumentPreview(null)
              setIsSellerDrawerFullscreen(value => !value)
            }}
          >
            {isSellerDrawerFullscreen
              ? <Minimize2 size={16} aria-hidden="true" />
              : <Expand size={16} aria-hidden="true" />}
            <span>{isSellerDrawerFullscreen ? 'Collapse' : 'Full screen'}</span>
          </button>
        )}
      >
        {selectedSellerApplication && (
          <div className={`admin-seller-review-content${isSellerDrawerFullscreen ? ' is-fullscreen' : ' is-summary'}`}>
            {error && <p className="admin-seller-inline-error" role="alert">{error}</p>}
            <div className="admin-seller-review-summary">
              <span className={`admin-seller-status is-${selectedSellerApplication.status === 'approved' && selectedSellerApplication.applicant?.suspended
                ? 'suspended'
                : selectedSellerApplication.status}`}>
                {selectedSellerApplication.status === 'pending'
                  ? 'Awaiting Review'
                  : selectedSellerApplication.status === 'approved'
                    ? selectedSellerApplication.applicant?.suspended ? 'Suspended' : 'Approved'
                    : selectedSellerApplication.status === 'archived' ? 'Archived' : 'Rejected'}
              </span>
              <h3>{selectedSellerApplication.shopName}</h3>
              <p>
                Applicant: <strong>{selectedSellerApplication.applicant?.name || 'Not provided'}</strong>
                {selectedSellerApplication.applicant?.email
                  ? ` · ${selectedSellerApplication.applicant.email}`
                  : ''}
              </p>
              <p>
                {selectedSellerApplication.category || 'Category not provided'}
                {' · Submitted '}
                {showDate(selectedSellerApplication.submittedAt)}
              </p>
            </div>

            {!isSellerDrawerFullscreen && (
              <div className="admin-seller-summary-grid">
                <section className="admin-seller-summary-card">
                  <h3>Applicant</h3>
                  <strong>{selectedSellerApplication.applicant?.name || 'Not provided'}</strong>
                  <span>{selectedSellerDetails.emailAddress || selectedSellerApplication.applicant?.email || 'Email not provided'}</span>
                  <span>{selectedSellerDetails.contactNumber || selectedSellerApplication.applicant?.phone || 'Phone not provided'}</span>
                </section>
                <section className="admin-seller-summary-card">
                  <h3>Business</h3>
                  <strong>{selectedSellerDetails.businessName || selectedSellerApplication.shopName}</strong>
                  <span>{selectedSellerDetails.registrationType?.toUpperCase() || 'Registration not provided'}</span>
                  <span>{selectedSellerApplication.category || 'Category not provided'}</span>
                </section>
                <section className="admin-seller-summary-card">
                  <h3>Business address</h3>
                  <span>{selectedSellerBusinessAddress || 'Not provided'}</span>
                  <strong>Pickup address</strong>
                  <span>{selectedSellerPickupAddress || 'Not provided'}</span>
                </section>
                <section className="admin-seller-summary-card">
                  <h3>Submitted documents</h3>
                  <strong>{selectedSellerDocumentKeys.length} uploaded</strong>
                  {selectedSellerDocumentKeys.length ? (
                    <ul>
                      {selectedSellerDocumentKeys.slice(0, 4).map(key => (
                        <li key={key}>
                          {sellerDocumentLabels[key] || key}
                          <span>{(selectedSellerApplication.documentStatuses?.[key] || 'uploaded').replaceAll('_', ' ')}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <span>No documents uploaded</span>}
                </section>
              </div>
            )}

            {isSellerDrawerFullscreen && (
              <>
                {(selectedSellerDetails.logoUrl || selectedSellerDetails.bannerUrl) && (
                  <section className="admin-seller-review-section admin-seller-storefront-branding is-wide">
                    <h3>Storefront branding</h3>
                    <div
                      className={`admin-seller-storefront-cover${selectedSellerDetails.bannerUrl ? ' has-banner' : ''}`}
                      style={selectedSellerDetails.bannerUrl
                        ? { backgroundImage: `url("${selectedSellerDetails.bannerUrl}")` }
                        : undefined}
                      role={selectedSellerDetails.bannerUrl ? 'img' : undefined}
                      aria-label={selectedSellerDetails.bannerUrl ? `${selectedSellerApplication.shopName} cover photo` : undefined}
                    >
                      {!selectedSellerDetails.bannerUrl && <span className="admin-seller-storefront-cover-placeholder">No cover photo provided</span>}
                      {selectedSellerDetails.logoUrl && (
                        <img
                          className="admin-seller-shop-logo"
                          src={selectedSellerDetails.logoUrl}
                          alt={`${selectedSellerApplication.shopName} logo`}
                        />
                      )}
                    </div>
                  </section>
                )}

                {sellerDetailGroups.map(([groupTitle, fields]) => {
                  const availableFields = fields.filter(field => (
                    Object.prototype.hasOwnProperty.call(selectedSellerDetails, field)
                  ))
                  if (!availableFields.length) return null

                  return (
                    <section className="admin-seller-review-section" key={groupTitle}>
                      <h3>{groupTitle}</h3>
                      <dl className="admin-seller-detail-list">
                        {availableFields.map(field => (
                          <div key={field}>
                            <dt>{formatSellerFieldLabel(field)}</dt>
                            <dd>{formatSellerDetail(selectedSellerDetails[field])}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  )
                })}

                {selectedSellerExtraDetails.length > 0 && (
                  <section className="admin-seller-review-section">
                    <h3>Additional submitted information</h3>
                    <dl className="admin-seller-detail-list">
                      {selectedSellerExtraDetails.map(([field, value]) => (
                        <div key={field}>
                          <dt>{formatSellerFieldLabel(field)}</dt>
                          <dd>{formatSellerDetail(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {Array.isArray(selectedSellerDetails.sampleProductPhotoUrls)
                  && selectedSellerDetails.sampleProductPhotoUrls.length > 0 && (
                    <section className="admin-seller-review-section">
                      <h3>Sample products</h3>
                      <div className="admin-seller-sample-photos">
                        {selectedSellerDetails.sampleProductPhotoUrls.map((url, index) => (
                          <a href={url} target="_blank" rel="noreferrer" key={url}>
                            <img src={url} alt={`Sample product ${index + 1}`} />
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                <section className="admin-seller-review-section is-wide">
                  <h3>Submitted documents ({selectedSellerDocumentKeys.length})</h3>
                  {selectedSellerDocumentKeys.length ? (
                    <div className="admin-seller-document-list">
                      {selectedSellerDocumentKeys.map(key => {
                        const documentStatus = selectedSellerApplication.documentStatuses?.[key] || 'uploaded'
                        const documentReview = selectedSellerApplication.documentReviews?.[key]

                        return (
                          <article className="admin-seller-document-card" key={key}>
                            <span className="admin-seller-document-icon"><FileText size={20} aria-hidden="true" /></span>
                            <div className="admin-seller-document-copy">
                              <strong>{sellerDocumentLabels[key] || key}</strong>
                              <small>{selectedSellerApplication.documentNames?.[key] || 'Uploaded document'}</small>
                              <span className={`admin-seller-document-status is-${documentStatus}`}>
                                {documentStatus.replaceAll('_', ' ')}
                              </span>
                              {documentReview?.reviewerNote && <small>{documentReview.reviewerNote}</small>}
                            </div>
                            <div className="admin-seller-document-actions">
                              <button
                                type="button"
                                aria-label={`Preview ${sellerDocumentLabels[key] || key}`}
                                disabled={previewingSellerDocument === key}
                                onClick={() => previewSellerDocument(selectedSellerApplication, key)}
                              >
                                <Eye size={15} aria-hidden="true" />
                                {previewingSellerDocument === key ? 'Loading' : 'Preview'}
                              </button>
                              <button
                                type="button"
                                aria-label={`Download ${sellerDocumentLabels[key] || key}`}
                                onClick={() => downloadDocument(selectedSellerApplication, key)}
                              >
                                <Download size={15} aria-hidden="true" />
                                Download
                              </button>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="admin-seller-empty-documents">No documents uploaded.</p>
                  )}
                </section>
              </>
            )}

            {selectedSellerApplication.status === 'pending' && (
              <section className={`admin-seller-review-section admin-seller-checklist-section${isSellerDrawerFullscreen ? '' : ' is-summary-checklist'}`}>
                <h3>Review checklist</h3>
                <div className="admin-seller-checklist">
                  {sellerReviewChecklistItems.map(([key, label]) => (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={Boolean(sellerChecklist[key])}
                        onChange={event => setSellerChecklist(current => ({
                          ...current,
                          [key]: event.target.checked
                        }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </section>
            )}

            <section className={`admin-seller-review-section admin-seller-notes${isSellerDrawerFullscreen ? ' is-wide' : ''}`}>
              <h3>Notes / comments</h3>
              {selectedSellerApplication.status === 'pending' ? (
                <textarea
                  className="admin-seller-review-note"
                  rows="4"
                  value={sellerReviewNote}
                  onChange={event => setSellerReviewNote(event.target.value)}
                  placeholder="Add a note for the applicant or record your review..."
                  aria-label="Seller application review notes"
                />
              ) : (
                <p className="admin-seller-review-saved-note">
                  {selectedSellerApplication.reviewerNote || 'No review notes were provided.'}
                </p>
              )}
            </section>

            {selectedSellerApplication.status === 'pending' && (
              <footer className="admin-seller-review-actions is-wide">
                <button
                  type="button"
                  className="admin-button danger"
                  disabled={busy}
                  onClick={() => requestSellerReview(selectedSellerApplication, 'rejected')}
                >
                  Reject application
                </button>
                <button
                  type="button"
                  className="admin-button primary"
                  disabled={busy || !sellerChecklistComplete}
                  title={!sellerChecklistComplete ? 'Complete all review checklist items to approve.' : undefined}
                  onClick={() => requestSellerReview(selectedSellerApplication, 'approved')}
                >
                  <CheckCircle size={15} aria-hidden="true" />
                  Approve seller
                </button>
              </footer>
            )}
          </div>
        )}
      </Modal>
      <Modal
        isOpen={Boolean(sellerDocumentPreview)}
        onClose={() => setSellerDocumentPreview(null)}
        title={sellerDocumentPreview?.name || 'Submitted document'}
        className="admin-seller-document-preview-modal"
      >
        {sellerDocumentPreview && (
          <div className="admin-seller-document-preview-content">
            {sellerDocumentPreview.type?.startsWith('image/') ? (
              <img src={sellerDocumentPreview.url} alt={sellerDocumentPreview.name} />
            ) : sellerDocumentPreview.type === 'application/pdf' ? (
              <iframe src={sellerDocumentPreview.url} title={sellerDocumentPreview.name} />
            ) : (
              <a href={sellerDocumentPreview.url} target="_blank" rel="noreferrer">
                Open {sellerDocumentPreview.name}
              </a>
            )}
          </div>
        )}
      </Modal>
      <Modal
        isOpen={Boolean(selectedProduct)}
        onClose={() => {
          setSelectedProduct(null)
          setIsProductDrawerFullscreen(false)
          setProductHistoryLoadingId(null)
          setProductHistoryError(null)
        }}
        title={`LISTING INSPECTION${selectedProduct?.sku ? ` · ${selectedProduct.sku}` : ''}`}
        overlayClassName={`admin-product-inspection-overlay${isProductDrawerFullscreen ? ' is-fullscreen' : ''}`}
        className={`admin-product-inspection-modal${isProductDrawerFullscreen ? ' is-fullscreen' : ''}`}
        headerActions={selectedProduct && (
          <button
            type="button"
            className="admin-account-fullscreen"
            aria-label={isProductDrawerFullscreen ? 'Exit full screen' : 'Full screen'}
            aria-pressed={isProductDrawerFullscreen}
            title={isProductDrawerFullscreen ? 'Collapse listing details' : 'Expand to full screen'}
            onClick={() => setIsProductDrawerFullscreen(value => !value)}
          >
            {isProductDrawerFullscreen
              ? <Minimize2 size={16} aria-hidden="true" />
              : <Expand size={16} aria-hidden="true" />}
            <span>{isProductDrawerFullscreen ? 'Collapse' : 'Full screen'}</span>
          </button>
        )}
      >
        {selectedProduct && (() => {
          const status = adminProductStatus(selectedProduct)
          const lowStock = !selectedProduct.adminSuspended
            && selectedProduct.isActive
            && Number(selectedProduct.stock) > 0
            && Number(selectedProduct.stock) <= Number(selectedProduct.criticalStockLevel ?? 5)

          return (
            <div className={`admin-product-inspection${isProductDrawerFullscreen ? ' is-fullscreen' : ''}`}>
              <div className="admin-product-inspection-main">
                <section className="admin-product-inspection-card admin-product-inspection-hero">
                  <img src={selectedProduct.imageUrl} alt={selectedProduct.name} />
                  <div>
                    <div className="admin-product-title-row">
                      <span className={`admin-product-status is-${status}`}>
                        {status === 'out-of-stock'
                          ? 'Out of stock'
                          : status === 'active' ? 'Active' : status === 'restricted' ? 'Restricted' : 'Draft'}
                      </span>
                      <span className="admin-product-category">{selectedProduct.category}</span>
                      {isTestOrDemoProduct(selectedProduct) && (
                        <span className="admin-product-signal is-demo">Test / Demo</span>
                      )}
                    </div>
                    <h3>{selectedProduct.name}</h3>
                    <div className="admin-product-inspection-price">
                      <strong>{money(selectedProduct.price)}</strong>
                      <span>{selectedProduct.stock} in stock</span>
                    </div>
                    {lowStock && (
                      <p className="admin-product-low-stock-alert">
                        Low stock: {selectedProduct.stock} remaining (reorder threshold {selectedProduct.criticalStockLevel}).
                      </p>
                    )}
                  </div>
                </section>

                <section className="admin-product-inspection-card">
                  <h3>Listing details</h3>
                  <p className="admin-product-description">
                    {selectedProduct.description || 'No description provided.'}
                  </p>
                  <dl className="admin-product-detail-grid">
                    <div><dt>Category</dt><dd>{selectedProduct.category}</dd></div>
                    <div><dt>SKU code</dt><dd>{selectedProduct.sku || 'Not provided'}</dd></div>
                    <div><dt>Unit</dt><dd>{selectedProduct.unit || 'Not provided'}</dd></div>
                    <div>
                      <dt>Listing origin</dt>
                      <dd>Seller listed · {accountDate(selectedProduct.createdAt)}</dd>
                    </div>
                  </dl>
                </section>

                <section className="admin-product-inspection-card">
                  <h3>Moderation &amp; audit log</h3>
                  {productHistoryLoadingId === selectedProduct.id ? (
                    <p className="admin-product-audit-empty">Loading moderation history…</p>
                  ) : productHistoryError?.id === selectedProduct.id ? (
                    <p className="admin-product-audit-empty" role="alert">{productHistoryError.message}</p>
                  ) : selectedProduct.moderationHistory?.length ? (
                    <ol className="admin-product-audit-list">
                      {selectedProduct.moderationHistory.map((entry, index) => {
                        const reasonLabel = productModerationReasons.find(([key]) => key === entry.reasonCategory)?.[1]

                        return (
                          <li key={`${entry.createdAt}-${index}`}>
                            <strong>{entry.action === 'restricted' ? 'Listing restricted by admin' : 'Listing reinstated by admin'}</strong>
                            <small>{entry.adminName} · {showDate(entry.createdAt)}</small>
                            {reasonLabel && <span>{reasonLabel}</span>}
                            {entry.note && <p>{entry.note}</p>}
                          </li>
                        )
                      })}
                    </ol>
                  ) : (
                    <p className="admin-product-audit-empty">
                      {selectedProduct.adminSuspended
                        ? 'This restriction predates the moderation audit log. Current reason: '
                        : 'No admin moderation actions have been recorded for this listing yet.'}
                      {selectedProduct.adminSuspended && selectedProduct.moderationReason}
                    </p>
                  )}
                </section>
              </div>

              <aside className="admin-product-inspection-side">
                <section className="admin-product-inspection-card admin-product-seller-card">
                  <div className="admin-product-card-heading">
                    <h3>Seller store details</h3>
                    <span className={`admin-product-seller-badge${selectedProduct.sellerVerified ? ' is-verified' : ''}`}>
                      {selectedProduct.sellerVerified ? 'Verified store' : 'Unverified store'}
                    </span>
                  </div>
                  <div className="admin-product-seller-identity">
                    <span>{accountInitials(selectedProduct.shopName)}</span>
                    <div>
                      <strong>{selectedProduct.shopName}</strong>
                      <small>{selectedProduct.sellerLocation || 'Seller location not provided'}</small>
                      <small>Seller application: {selectedProduct.sellerStatus}</small>
                    </div>
                  </div>
                  <div className="admin-product-seller-actions">
                    <button type="button" onClick={() => viewSellerApplication(selectedProduct)}>
                      View seller application
                    </button>
                    <button type="button" onClick={() => viewSellerRestrictedProducts(selectedProduct)}>
                      Check restricted listings
                    </button>
                  </div>
                </section>

                <section className="admin-product-inspection-card admin-product-visibility-card">
                  <div>
                    <strong>Listing visibility control</strong>
                    <p>
                      {selectedProduct.adminSuspended
                        ? 'This listing is currently hidden from buyers.'
                        : 'This listing is currently visible to buyers.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`admin-product-moderation-button${selectedProduct.adminSuspended ? ' is-reinstate' : ''}`}
                    disabled={busy}
                    onClick={() => moderateProduct(selectedProduct)}
                  >
                    {selectedProduct.adminSuspended ? 'Reinstate listing' : 'Restrict listing'}
                  </button>
                </section>
              </aside>
            </div>
          )
        })()}
      </Modal>
      <Modal
        isOpen={Boolean(restrictionProduct)}
        onClose={() => {
          setRestrictionProduct(null)
          setRestrictionReasonCategory('')
          setRestrictionNote('')
          setRestrictionFormError('')
        }}
        title="Restrict product listing"
        className="admin-product-restriction-modal"
        onConfirm={submitProductRestriction}
        confirmLabel={busy ? 'Restricting…' : 'Confirm restriction'}
        confirmVariant="danger"
        confirmDisabled={busy || !restrictionReasonCategory}
      >
        {restrictionProduct && (
          <div className="admin-product-restriction-content">
            {error && <p className="admin-inline-error" role="alert">{error}</p>}
            <div className="admin-product-restriction-summary">
              <img src={restrictionProduct.imageUrl} alt="" />
              <div>
                <strong>{restrictionProduct.name}</strong>
                <span>{restrictionProduct.shopName} · SKU {restrictionProduct.sku || '—'}</span>
              </div>
            </div>
            <label>
              Reason for restriction <span aria-hidden="true">*</span>
              <select
                value={restrictionReasonCategory}
                aria-invalid={Boolean(restrictionFormError)}
                onChange={event => {
                  setRestrictionReasonCategory(event.target.value)
                  setRestrictionFormError('')
                }}
              >
                <option value="">Select a moderation reason…</option>
                {productModerationReasons.map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
            {restrictionFormError && <p className="admin-inline-error" role="alert">{restrictionFormError}</p>}
            <label>
              Admin notes <small>(optional — visible in the audit log and seller notice)</small>
              <textarea
                value={restrictionNote}
                maxLength={400}
                rows={4}
                onChange={event => setRestrictionNote(event.target.value)}
                placeholder="Provide specific context for the seller or internal audit trail…"
              />
            </label>
          </div>
        )}
      </Modal>
      <ConfirmationDialog
        isOpen={Boolean(pendingConfirmation)}
        onCancel={() => {
          setPendingConfirmation(null)
          setAccountSuspensionReason('')
          setAccountSuspensionError('')
          setDeleteConfirmationText('')
        }}
        onConfirm={confirmPendingAction}
        title={pendingConfirmation?.title || 'Confirm action'}
        description={pendingConfirmation?.description || ''}
        confirmLabel={pendingConfirmation?.confirmLabel || 'Confirm'}
        destructive={pendingConfirmation?.destructive !== false}
        confirmDisabled={pendingConfirmation?.type === 'delete_account' && deleteConfirmationText !== 'DELETE'}
        busy={busy}
      >
        {pendingConfirmation?.type === 'suspend_account' && (
          <label className="admin-suspension-reason">
            Reason for suspension
            <textarea
              value={accountSuspensionReason}
              maxLength={500}
              rows={3}
              aria-invalid={Boolean(accountSuspensionError)}
              onChange={event => {
                setAccountSuspensionReason(event.target.value)
                setAccountSuspensionError('')
              }}
            />
            {accountSuspensionError && <small role="alert">{accountSuspensionError}</small>}
          </label>
        )}
        {pendingConfirmation?.type === 'delete_account' && (
          <label className="admin-account-delete-confirmation">
            Type DELETE to confirm
            <input
              type="text"
              value={deleteConfirmationText}
              onChange={event => setDeleteConfirmationText(event.target.value)}
              autoComplete="off"
              spellCheck="false"
            />
          </label>
        )}
      </ConfirmationDialog>
      <Modal
        isOpen={isCustomRangeModalOpen}
        onClose={() => {
          setCustomDateRange(appliedCustomDateRange)
          setDashboardPeriod(periodBeforeCustom)
          setIsCustomRangeModalOpen(false)
        }}
        title="Choose custom date range"
        overlayClassName="admin-custom-range-overlay"
        className="admin-custom-range-modal"
      >
        <form
          className="admin-custom-range-form"
          onSubmit={event => {
            event.preventDefault()
            if (
              !customDateRange.from
              || !customDateRange.to
              || customDateRange.from > customDateRange.to
              || customDateRange.to > currentDate
            ) return
            setAppliedCustomDateRange(customDateRange)
            setIsCustomRangeModalOpen(false)
          }}
        >
          <p>Select the start and end dates to include in the dashboard.</p>
          <div className="admin-custom-date-fields">
            <label>
              <span>Start date</span>
              <input
                type="date"
                required
                value={customDateRange.from}
                max={currentDate}
                aria-label="Custom range start date"
                onChange={event => setCustomDateRange(current => ({
                  ...current,
                  from: event.target.value
                }))}
              />
            </label>
            <label>
              <span>End date</span>
              <input
                type="date"
                required
                value={customDateRange.to}
                min={customDateRange.from}
                max={currentDate}
                aria-label="Custom range end date"
                onChange={event => setCustomDateRange(current => ({
                  ...current,
                  to: event.target.value
                }))}
              />
            </label>
          </div>
          <p className="admin-custom-range-selection">
            {customDateRange.from && customDateRange.to
              ? dateRangeLabel(customDateRange)
              : 'Choose both dates to continue.'}
          </p>
          <footer>
            <button type="button" className="admin-button secondary" onClick={() => {
              setCustomDateRange(appliedCustomDateRange)
              setDashboardPeriod(periodBeforeCustom)
              setIsCustomRangeModalOpen(false)
            }}>
              Cancel
            </button>
            <button
              type="submit"
              className="admin-button primary"
              disabled={
                !customDateRange.from
                || !customDateRange.to
                || customDateRange.from > customDateRange.to
                || customDateRange.to > currentDate
              }
            >
              Apply date range
            </button>
          </footer>
        </form>
      </Modal>
    </main>
  )
}
