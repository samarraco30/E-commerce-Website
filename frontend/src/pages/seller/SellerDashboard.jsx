import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Download,
  LayoutDashboard,
  LogOut,
  Package,
  MessageSquareText,
  AlertTriangle,
  Plus,
  Percent,
  Search,
  Star,
  Store,
  Upload
} from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { formatAddress } from '../../data/addressUtils'
import Alert from '../../components/common/Alert'
import ConfirmationDialog from '../../components/common/ConfirmationDialog'
import Modal from '../../components/common/Modal'
import PageLoader from '../../components/common/PageLoader'
import ConversationInbox from '../../components/messaging/ConversationInbox'
import { clearAuthSession, getAuthUser } from '../../utils/auth'
import './seller.css'

const categorySubcategories = {
  Agriculture: ['Rice', 'Vegetables', 'Fruits', 'Root crops', 'Eggs', 'Poultry', 'Livestock'],
  Pasalubong: ['Chicharon', 'Kakanin', 'Sweets', 'Pastries', 'Delicacies'],
  Handicrafts: ['Bamboo', 'Wood', 'Rattan', 'Woven', 'Pottery', 'Souvenirs'],
  'Local Livelihood': ['Handmade soaps', 'Candles', 'Bags', 'Home products'],
  'Native Products': ['Traditional kitchenware', 'Household items', 'Farming tools'],
  Gardening: ['Seeds', 'Seedlings', 'Fertilizer', 'Soil', 'Gardening tools'],
  'Processed Products': ['Dried goods', 'Bottled products', 'Preserved food'],
  'Agricultural Products': ['Rice', 'Vegetables', 'Fruits', 'Root crops', 'Eggs', 'Poultry', 'Livestock'],
  'Food & Beverages': ['Local delicacies', 'Beverages', 'Pastries', 'Preserved food'],
  'Local Delicacies': ['Chicharon', 'Kakanin', 'Sweets', 'Pastries', 'Delicacies'],
  'Poultry & Livestock': ['Eggs', 'Chicken', 'Poultry', 'Livestock']
}
const categories = Object.keys(categorySubcategories)
const makeVariationKey = options => JSON.stringify([...options].sort((left, right) => left.name.localeCompare(right.name)))
const makeVariationCombinations = (groups, existing = [], basePrice = '') => {
  if (!groups.length) return []
  const combinations = groups.reduce((prefixes, group) => prefixes.flatMap(prefix =>
    group.options.map(value => [...prefix, { name: group.name, value }])
  ), [[]])
  return combinations.map(options => {
    const saved = existing.find(item => makeVariationKey(item.options) === makeVariationKey(options))
    return {
      options,
      price: saved?.price ?? basePrice,
      stock: saved?.stock ?? 0,
      sku: saved?.sku ?? '',
      imageIndex: saved?.imageIndex ?? ''
    }
  })
}
const compressImage = async file => {
  const bitmap = await createImageBitmap(file)
  if (bitmap.width < 300 || bitmap.height < 300 || bitmap.width > 6000 || bitmap.height > 6000) {
    bitmap.close()
    throw new Error('Photos must be at least 300x300 and no larger than 6000x6000 pixels.')
  }
  if (file.size <= 1024 * 1024) {
    bitmap.close()
    return file
  }
  const scale = Math.min(1, 1920 / bitmap.width, 1920 / bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    throw new Error('Photo compression is unavailable in this browser.')
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const compressed = await new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob
      ? resolve(blob)
      : reject(new Error('The selected photo could not be compressed.')), 'image/webp', 0.82)
  })
  if (compressed.size > 5 * 1024 * 1024) {
    throw new Error('A photo is still larger than 5 MB after compression. Choose a smaller image.')
  }
  return new File([compressed], `${file.name.replace(/\.[^.]+$/, '')}.webp`, { type: 'image/webp', lastModified: file.lastModified })
}

const emptyProduct = {
  name: '',
  category: categories[0],
  description: '',
  price: '',
  unit: 'per piece',
  stock: '0',
  criticalStockLevel: '5',
  imageUrl: '',
  variations: [],
  variationCombinations: [],
  subcategory: '',
  sku: '',
  details: {
    productType: '',
    brand: '',
    originBarangay: '',
    barcode: '',
    weight: '',
    weightUnit: 'kg',
    dimensions: { length: '', width: '', height: '' },
    packagingType: '',
    minimumOrder: '1',
    maximumOrder: '',
    expirationDate: '',
    shelfLife: '',
    shippingNotes: '',
    producerName: '',
    productSource: '',
    locallyProduced: true,
    productionMethod: '',
    productStory: '',
    videoCoverIndex: ''
  },
  isActive: false
}

const sections = [
  ['overview', 'Dashboard', LayoutDashboard],
  ['products', 'My Products', Package],
  ['orders', 'Orders', ClipboardList],
  ['inventory', 'Inventory Management', Boxes],
  ['analytics', 'Sales and Analytics', BarChart3],
  ['messages', 'Messages', MessageSquareText],
  ['feedback', 'Customer Reviews', Star],
  ['discounts', 'Promotions / Discounts', Percent],
  ['settings', 'Store Profile', Store],
  ['orderRequests', 'Cancellations & Returns', AlertTriangle],
  ['wallet', 'Wallet', CircleDollarSign],
]

const formatPeso = amount => `₱${Number(amount || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`
const formatPesoFixed = amount => `₱${Number(amount || 0).toLocaleString('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`
const roundMoney = amount => Math.round((amount + Number.EPSILON) * 100) / 100
const publishPriceBreakdown = basePrice => {
  const base = Number(basePrice)
  const websiteFee = roundMoney(base * 0.007)
  const listingPrice = roundMoney(base + websiteFee)
  const commissionFee = roundMoney(listingPrice * 0.0612)

  return {
    base,
    websiteFee,
    listingPrice,
    commissionFee,
    payout: roundMoney(listingPrice - commissionFee)
  }
}
const formatStockQuantity = (stock, unit) => {
  const unitName = String(unit || 'unit').replace(/^per\s+/i, '').trim()
  const quantity = Number(stock || 0)
  const isMeasure = /^(kg|g|ml|l)$/i.test(unitName)
  const label = quantity === 1 || isMeasure ? unitName : `${unitName}s`

  return `${quantity.toLocaleString('en-PH')} ${label}`
}
const formatProductUpdatedAt = value => {
  const date = value ? new Date(value) : null

  return date && !Number.isNaN(date.getTime())
    ? `Last updated ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
    : 'Save your changes to update this product.'
}
const discountLabel = discount => {
  if (discount.type === 'fixed_amount') return `${formatPeso(discount.amount)} off`
  if (discount.type === 'minimum_spend') return `${formatPeso(discount.amount)} off on spends of ${formatPeso(discount.minimum_spend)} or more`
  return `${discount.percentage}% off`
}
const productStatus = product => {
  if (!product.isActive) return 'draft'
  if (Number(product.stock) <= 0) return 'out-of-stock'
  if (Number(product.stock) <= Number(product.criticalStockLevel ?? 5)) return 'critical'
  return 'active'
}

export default function SellerDashboard() {
  const { success: toastSuccess } = useToast()
  const navigate = useNavigate()
  const accountUser = getAuthUser()
  const [section, setSection] = useState('overview')
  const [dashboardDate] = useState(() => Date.now())
  const [dashboardSearch, setDashboardSearch] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [productCategoryFilter, setProductCategoryFilter] = useState('All categories')
  const [productStatusFilter, setProductStatusFilter] = useState('all')
  const [productPage, setProductPage] = useState(1)
  const [showProductForm, setShowProductForm] = useState(false)
  const [publishReviewOpen, setPublishReviewOpen] = useState(false)
  const [productSaveResult, setProductSaveResult] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [application, setApplication] = useState(null)
  const [sellerOrders, setSellerOrders] = useState([])
  const [orderRequests, setOrderRequests] = useState({ cancellations: [], returns: [] })
  const [discounts, setDiscounts] = useState([])
  const [promotionEligible, setPromotionEligible] = useState(false)
  const [reviews, setReviews] = useState([])
  const [productForm, setProductForm] = useState(emptyProduct)
  const [productImageFiles, setProductImageFiles] = useState([])
  const [producerImageFiles, setProducerImageFiles] = useState([])
  const [videoFile, setVideoFile] = useState(null)
  const [galleryDragIndex, setGalleryDragIndex] = useState(null)
  const [existingImages, setExistingImages] = useState([])
  const [existingProducerImages, setExistingProducerImages] = useState([])
  const [existingVideoUrl, setExistingVideoUrl] = useState('')
  const [mediaWarning, setMediaWarning] = useState('')
  const [editingProduct, setEditingProduct] = useState(null)
  const [discountForm, setDiscountForm] = useState({
    name: '',
    code: '',
    type: 'percentage',
    value: '',
    minimumSpend: '',
    maxUses: '',
    startsAt: '',
    endsAt: ''
  })
  const [reviewResponses, setReviewResponses] = useState({})
  const [trackingNumbers, setTrackingNumbers] = useState({})
  const [orderStatusFilter, setOrderStatusFilter] = useState('All')
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [orderSearch, setOrderSearch] = useState('')
  const [orderDateFilter, setOrderDateFilter] = useState('')
  const [orderPaymentFilter, setOrderPaymentFilter] = useState('All payment methods')
  const [showMoreOrderFilters, setShowMoreOrderFilters] = useState(false)
  const [orderPage, setOrderPage] = useState(1)
  const [shopForm, setShopForm] = useState(null)
  const [error, setError] = useState('')
  const [ordersRefreshError, setOrdersRefreshError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const productEditorFormRef = useRef(null)
  const productImageInputRef = useRef(null)
  const [pendingConfirmation, setPendingConfirmation] = useState(null)
  const [confirmingAction, setConfirmingAction] = useState(false)
  const productImagePreviews = useMemo(
    () => productImageFiles.map(file => URL.createObjectURL(file)),
    [productImageFiles]
  )
  const producerImagePreviews = useMemo(
    () => producerImageFiles.map(file => URL.createObjectURL(file)),
    [producerImageFiles]
  )
  const videoPreviewUrl = useMemo(
    () => videoFile ? URL.createObjectURL(videoFile) : '',
    [videoFile]
  )
  const priceBreakdown = publishPriceBreakdown(productForm.price)
  const publishStock = productForm.variations.length
    ? productForm.variationCombinations.reduce((total, combination) => total + Number(combination.stock || 0), 0)
    : Number(productForm.stock || 0)

  useEffect(() => () => {
    productImagePreviews.forEach(url => URL.revokeObjectURL(url))
    producerImagePreviews.forEach(url => URL.revokeObjectURL(url))
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl)
  }, [productImagePreviews, producerImagePreviews, videoPreviewUrl])

  const loadSellerData = useCallback(async () => {
    const [dashboardResponse, applicationResponse, ordersResponse, requestResponse, discountsResponse, reviewsResponse] = await Promise.all([
      api.get('/seller/dashboard'),
      api.get('/seller/application'),
      api.get('/seller/orders'),
      api.get('/seller/order-requests'),
      api.get('/seller/discounts'),
      api.get('/seller/reviews')
    ])
    setDashboard(dashboardResponse.data)
    setApplication(applicationResponse.data.data)
    setShopForm(applicationResponse.data.data?.details || {})
    setSellerOrders(ordersResponse.data.data)
    setOrderRequests(requestResponse.data.data)
    setDiscounts(discountsResponse.data.data)
    setPromotionEligible(discountsResponse.data.promotionEligible === true)
    setReviews(reviewsResponse.data.data)
  }, [])

  useEffect(() => {
    let active = true
    api.get('/seller/application')
      .then(async applicationResponse => {
        if (!active) return
        const sellerApplication = applicationResponse.data.data
        setApplication(sellerApplication)
        setShopForm(sellerApplication?.details || {})
        if (!sellerApplication) {
          setError('An approved seller account is required.')
          return
        }
        if (sellerApplication?.status !== 'approved') return

        const [dashboardResponse, ordersResponse, requestResponse, discountsResponse, reviewsResponse] = await Promise.all([
          api.get('/seller/dashboard'),
          api.get('/seller/orders'),
          api.get('/seller/order-requests'),
          api.get('/seller/discounts'),
          api.get('/seller/reviews')
        ])
        if (!active) return
        setDashboard(dashboardResponse.data)
        setSellerOrders(ordersResponse.data.data)
        setOrderRequests(requestResponse.data.data)
        setDiscounts(discountsResponse.data.data)
        setPromotionEligible(discountsResponse.data.promotionEligible === true)
        setReviews(reviewsResponse.data.data)
      })
      .catch(requestError => {
        if (active) {
          setError(requestError.response?.data?.message || 'We could not load your seller dashboard.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const respondToOrderRequest = async (type, item, decision) => {
    const explanation = window.prompt(
      decision === 'dispute' ? 'Explain why you dispute this request:' : 'Add a note for the buyer:',
      ''
    )
    if (explanation === null) return
    if (explanation.trim().length < 5) {
      setError('Please enter an explanation of at least five characters.')
      return
    }

    setSaving(true)
    setError('')
    try {
      await api.post(`/seller/order-requests/${type}/${item.id}`, {
        decision,
        explanation: explanation.trim()
      })
      await loadSellerData()
      toastSuccess('Response submitted', 'Your response was recorded for administrator review.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not save your response.')
    } finally {
      setSaving(false)
    }
  }

  const downloadRequestEvidence = async file => {
    try {
      const { data } = await api.get(`/admin/return-evidence/${file.id}`, { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `order-evidence-${file.id}`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not download the evidence file.')
    }
  }

  useEffect(() => {
    if (loading) return undefined

    let active = true
    let requestInFlight = false
    const refreshOrders = async () => {
      if (requestInFlight || document.visibilityState === 'hidden') return
      requestInFlight = true
      try {
        const { data } = await api.get('/seller/orders')
        if (active) {
          setSellerOrders(data.data)
          setOrdersRefreshError('')
        }
      } catch (requestError) {
        if (active) {
          setOrdersRefreshError(requestError.response?.data?.message || 'We could not refresh your seller orders.')
        }
      } finally {
        requestInFlight = false
      }
    }

    const intervalId = window.setInterval(refreshOrders, 3000)
    document.addEventListener('visibilitychange', refreshOrders)
    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', refreshOrders)
    }
  }, [loading])

  useEffect(() => {
    if (loading) return undefined

    let active = true
    const refreshInsights = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const [dashboardResponse, reviewsResponse] = await Promise.all([
          api.get('/seller/dashboard'),
          api.get('/seller/reviews')
        ])
        if (active) {
          setDashboard(dashboardResponse.data)
          setReviews(reviewsResponse.data.data)
        }
      } catch (requestError) {
        if (active) setOrdersRefreshError(requestError.response?.data?.message || 'We could not refresh seller reports.')
      }
    }

    const intervalId = window.setInterval(refreshInsights, 15000)
    document.addEventListener('visibilitychange', refreshInsights)
    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', refreshInsights)
    }
  }, [loading])

  const sales = dashboard?.metrics.revenue || 0
  const dashboardDateLabel = useMemo(
    () => new Date(dashboardDate).toISOString().slice(0, 10),
    [dashboardDate]
  )
  const weeklySalesData = useMemo(() => {
    const today = new Date(dashboardDate)
    today.setHours(0, 0, 0, 0)
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today)
      date.setDate(today.getDate() - (6 - index))
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      const revenue = sellerOrders.reduce((total, order) => {
        if (['cancelled', 'returned', 'refunded'].includes(String(order.status).toLowerCase())) return total
        const placedAt = new Date(order.placedAt)
        const placedDateKey = `${placedAt.getFullYear()}-${String(placedAt.getMonth() + 1).padStart(2, '0')}-${String(placedAt.getDate()).padStart(2, '0')}`
        if (Number.isNaN(placedAt.getTime()) || placedDateKey !== dateKey) return total

        return total + Math.max(0, Number(order.subtotal || 0) - Number(order.discountAmount || 0))
      }, 0)

      return {
        day: date.toLocaleDateString('en-US', { weekday: 'short' }),
        revenue
      }
    })

    return days
  }, [dashboardDate, sellerOrders])

  const clearFeedback = () => {
    setError('')
  }

  const handleDashboardSearch = event => {
    event.preventDefault()
    const query = dashboardSearch.trim().toLowerCase()
    if (!query) return

    const productMatch = (dashboard?.products || []).some(product =>
      `${product.name || ''} ${product.category || ''} ${product.sku || ''}`.toLowerCase().includes(query)
    )
    if (productMatch) {
      setSection('products')
    } else {
      setOrderSearch(dashboardSearch.trim())
      setOrderPage(1)
      setSection('orders')
    }
  }

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
    } catch (requestError) {
      if (requestError.response?.status !== 401) {
        setError('Unable to sign out. Please check your connection and try again.')
        return
      }
    }

    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const saveProduct = async (event, visibilityOverride) => {
    event?.preventDefault()
    setSaving(true)
    clearFeedback()
    const isNewProduct = !editingProduct
    const productVisibility = visibilityOverride || event?.nativeEvent.submitter?.value
    const payload = {
      ...productForm,
      price: Number(productForm.price),
      stock: Number(productForm.stock),
      criticalStockLevel: Number(productForm.criticalStockLevel),
      isActive: productVisibility ? productVisibility === 'publish' : productForm.isActive,
      variations: productForm.variations.filter(variation => variation.name && variation.options.length),
      variationCombinations: productForm.variationCombinations.map(combination => ({
        ...combination,
        price: Number(combination.price),
        stock: Number(combination.stock),
        imageIndex: combination.imageIndex === '' ? null : Number(combination.imageIndex)
      }))
    }
    let productCreated = false

    try {
      let productId = editingProduct?.id
      if (editingProduct) {
        await api.patch(`/seller/products/${editingProduct.id}`, payload)
      } else {
        const { data } = await api.post('/seller/products', payload)
        productId = data.data.id
        productCreated = true
        setEditingProduct(data.data)
      }
      if (productImageFiles.length) {
        const form = new FormData()
        productImageFiles.forEach((file, index) => form.append(`images[${index}]`, file))
        const { data } = await api.post(`/seller/products/${productId}/media`, form)
        setExistingImages(data.data.images)
        setProductImageFiles([])
      }
      if (producerImageFiles.length) {
        const form = new FormData()
        producerImageFiles.forEach((file, index) => form.append(`images[${index}]`, file))
        const { data } = await api.post(`/seller/products/${productId}/producer-media`, form)
        setExistingProducerImages(data.data.producerImages)
        setProducerImageFiles([])
      }
      if (videoFile) {
        const form = new FormData()
        form.append('video', videoFile)
        const { data } = await api.post(`/seller/products/${productId}/video`, form)
        setExistingVideoUrl(data.data.videoUrl || '')
        setVideoFile(null)
      }
      setEditingProduct(null)
      setProductForm(emptyProduct)
      setProductImageFiles([])
      setProducerImageFiles([])
      setVideoFile(null)
      setExistingImages([])
      setExistingProducerImages([])
      setExistingVideoUrl('')
      setMediaWarning('')
      let refreshMessage = ''
      try {
        await loadSellerData()
      } catch {
        refreshMessage = 'The product was saved, but the list could not be refreshed. Reload the page to see it.'
      }

      setShowProductForm(false)
      if (isNewProduct) {
        setProductSaveResult({
          status: 'success',
          title: 'Product added successfully',
          message: refreshMessage || 'Your product is now in your shop.'
        })
      } else {
        toastSuccess('Product saved', refreshMessage || 'Product updated.')
      }
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      const message = validationErrors
        ? Object.values(validationErrors).flat()[0]
        : requestError.response?.data?.message || requestError.message || 'We could not save this product.'
      if (isNewProduct) {
        setProductSaveResult({
          status: 'error',
          title: productCreated ? 'Product created with an issue' : 'Unable to add product',
          message: productCreated
            ? `The product record was created, but an additional upload failed. ${message}`
            : message
        })
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  const reviewPublish = () => {
    if (saving || !productEditorFormRef.current?.reportValidity()) return
    setPublishReviewOpen(true)
  }

  const confirmPublish = () => {
    setPublishReviewOpen(false)
    saveProduct(null, 'publish')
  }

  const editProduct = product => {
    setEditingProduct(product)
    setShowProductForm(true)
    setPublishReviewOpen(false)
    setProductForm({
      name: product.name,
      category: product.category,
      description: product.description,
      price: String(product.price),
      unit: product.unit,
      stock: String(product.stock),
      criticalStockLevel: String(product.criticalStockLevel ?? 5),
      imageUrl: product.imageUrl || '',
      variations: product.variations || [],
      variationCombinations: (product.variationCombinations || []).map(combination => ({
        ...combination,
        price: String(combination.price),
        stock: String(combination.stock),
        imageIndex: combination.imageIndex == null ? '' : String(combination.imageIndex)
      })),
      subcategory: product.subcategory || '',
      sku: product.sku || '',
      details: { ...emptyProduct.details, ...(product.details || {}) },
      isActive: product.isActive
    })
    setProductImageFiles([])
    setProducerImageFiles([])
    setVideoFile(null)
    setExistingImages(product.mediaCount ? product.images || [] : [])
    setExistingProducerImages(product.producerImages || [])
    setExistingVideoUrl(product.videoUrl || '')
    setSection('products')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const discardProductChanges = () => {
    setShowProductForm(false)
    setEditingProduct(null)
    setProductForm(emptyProduct)
    setProductImageFiles([])
    setProducerImageFiles([])
    setVideoFile(null)
    setExistingImages([])
    setExistingProducerImages([])
    setExistingVideoUrl('')
    setMediaWarning('')
    clearFeedback()
  }

  const uploadSelectedImages = async (event, mediaType, selectedFiles) => {
    const files = Array.from(selectedFiles || event?.target.files || [])
    const currentCount = mediaType === 'product' ? existingImages.length + productImageFiles.length : existingProducerImages.length + producerImageFiles.length
    const limit = 10
    try {
      const accepted = files.filter(file => /^image\/(jpeg|png|webp)$/.test(file.type))
      if (files.length !== accepted.length) {
        setMediaWarning('Only JPG, PNG, or WebP photos are accepted.')
      } else {
        setMediaWarning('')
      }
      const existingFiles = mediaType === 'product' ? productImageFiles : producerImageFiles
      const hashes = new Set(await Promise.all(existingFiles.map(async file =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
          .map(byte => byte.toString(16).padStart(2, '0')).join('')
      )))
      const uniqueFiles = []
      for (const file of accepted) {
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
          .map(byte => byte.toString(16).padStart(2, '0')).join('')
        if (hashes.has(hash)) {
          setMediaWarning('Duplicate photos were skipped.')
          continue
        }
        hashes.add(hash)
        uniqueFiles.push(await compressImage(file))
      }
      const availableSlots = Math.max(0, limit - currentCount)
      if (uniqueFiles.length > availableSlots) {
        setMediaWarning(`Only ${availableSlots} more photo(s) can be added; each gallery allows up to 10.`)
      }
      const nextFiles = uniqueFiles.slice(0, availableSlots)
      if (mediaType === 'product') {
        setProductImageFiles(current => [...current, ...nextFiles])
      } else {
        setProducerImageFiles(current => [...current, ...nextFiles])
      }
    } catch (requestError) {
      setError(requestError.message || 'We could not process the selected photos.')
    } finally {
      if (event?.target) event.target.value = ''
    }
  }

  const reorderProductImages = async (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return
    const order = existingImages.map((_, index) => index)
    const [moved] = order.splice(fromIndex, 1)
    order.splice(toIndex, 0, moved)
    try {
      const { data } = await api.patch(`/seller/products/${editingProduct.id}/media/order`, { order })
      setExistingImages(data.data.mediaCount ? data.data.images : [])
      await loadSellerData()
      toastSuccess('Photos updated', 'Product photo order updated.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not reorder product photos.')
    }
  }

  const removeProductImage = async index => {
    try {
      const { data } = await api.delete(`/seller/products/${editingProduct.id}/media/${index}`)
      setExistingImages(data.data.mediaCount ? data.data.images : [])
      await loadSellerData()
      toastSuccess('Photo removed', 'The product photo was removed.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not remove this photo.')
    }
  }

  const removeProducerImage = async index => {
    try {
      const { data } = await api.delete(`/seller/products/${editingProduct.id}/producer-media/${index}`)
      setExistingProducerImages(data.data.producerImages)
      await loadSellerData()
      toastSuccess('Photo removed', 'The producer gallery photo was removed.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not remove this producer photo.')
    }
  }

  const updateVariationGroups = value => {
    const groups = value.split('\n').flatMap(line => {
      const [name, ...options] = line.split(':')
      return name?.trim() && options.join(':').trim()
        ? [{ name: name.trim(), options: options.join(':').split(',').map(option => option.trim()).filter(Boolean) }]
        : []
    })
    setProductForm(current => ({
      ...current,
      variations: groups,
      variationCombinations: makeVariationCombinations(groups, current.variationCombinations, current.price)
    }))
  }

  const updateCombination = (index, field, value) => {
    setProductForm(current => ({
      ...current,
      variationCombinations: current.variationCombinations.map((combination, currentIndex) =>
        currentIndex === index ? { ...combination, [field]: value } : combination
      )
    }))
  }

  const removeProductVideo = async () => {
    try {
      await api.delete(`/seller/products/${editingProduct.id}/video`)
      setExistingVideoUrl('')
      setVideoFile(null)
      await loadSellerData()
      toastSuccess('Video removed', 'The product video was removed.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not remove this video.')
    }
  }

  const deleteProduct = product => {
    setPendingConfirmation({ type: 'remove-product', item: product })
  }

  const removeProduct = async product => {
    clearFeedback()
    try {
      await api.delete(`/seller/products/${product.id}`)
      toastSuccess('Product removed', 'The product was removed from your shop.')
      await loadSellerData()
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not remove this product.')
    }
  }

  const saveShop = async event => {
    event.preventDefault()
    setSaving(true)
    clearFeedback()
    try {
      const { data } = await api.patch('/seller/shop', {
        shopName: shopForm.shopName,
        category: shopForm.category,
        shopPhone: shopForm.shopPhone,
        shopEmail: shopForm.shopEmail,
        pickupAddress: shopForm.pickupAddress,
        pickupBarangay: shopForm.pickupBarangay,
        pickupCity: shopForm.pickupCity,
        pickupProvince: shopForm.pickupProvince,
        description: shopForm.description || '',
        logoUrl: shopForm.logoUrl || '',
        bannerUrl: shopForm.bannerUrl || '',
        shippingPolicy: shopForm.shippingPolicy || '',
        returnPolicy: shopForm.returnPolicy || '',
        payoutAccountName: shopForm.payoutAccountName || '',
        payoutBank: shopForm.payoutBank || '',
        payoutAccountNumber: shopForm.payoutAccountNumber || '',
        shippingFee: Number(shopForm.shippingFee ?? 60)
      })
      setApplication(data.data)
      setShopForm(data.data.details)
      toastSuccess('Shop settings saved', 'Your changes are now live.')
      await loadSellerData()
    } catch (requestError) {
      const validationErrors = requestError.response?.data?.errors
      setError(
        validationErrors ? Object.values(validationErrors).flat()[0] :
          requestError.response?.data?.message || 'We could not save your shop settings.'
      )
    } finally {
      setSaving(false)
    }
  }

  const advanceOrder = async order => {
    const stages = ['Order placed', 'Preparing', 'Ready to ship', 'Shipped', 'Out for delivery', 'Delivered']
    const next = stages[stages.indexOf(order.status) + 1]
    if (!next) return
    try {
      await api.patch(`/seller/orders/${order.id}/status`, {
        status: next,
        trackingNumber: trackingNumbers[order.id] || order.trackingNumber || ''
      })
      await loadSellerData()
      toastSuccess('Order updated', `Order ${order.id} was updated to ${next}.`)
      setError('')
    } catch (updateError) {
      setError(updateError.response?.data?.message || updateError.message)
    }
  }

  const cancelSellerOrder = order => {
    setPendingConfirmation({ type: 'cancel-order', item: order })
  }

  const cancelOrder = async order => {
    try {
      await api.patch(`/seller/orders/${order.id}/status`, { status: 'Cancelled' })
      await loadSellerData()
      toastSuccess('Order cancelled', `Order ${order.id} was cancelled.`)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not cancel this order.')
    }
  }

  const confirmPendingAction = async () => {
    if (!pendingConfirmation || confirmingAction) return
    setConfirmingAction(true)
    try {
      if (pendingConfirmation.type === 'remove-product') {
        await removeProduct(pendingConfirmation.item)
      } else if (pendingConfirmation.type === 'cancel-order') {
        await cancelOrder(pendingConfirmation.item)
      }
    } finally {
      setConfirmingAction(false)
      setPendingConfirmation(null)
    }
  }

  const saveDiscount = async event => {
    event.preventDefault()
    clearFeedback()
    if (!promotionEligible) {
      setError('Promotions are available only to sellers whose pickup address is in Sta. Maria, Bulacan.')
      return
    }
    try {
      await api.post('/seller/discounts', {
        name: discountForm.name,
        code: discountForm.code,
        type: discountForm.type,
        ...(discountForm.type === 'percentage'
          ? { percentage: Number(discountForm.value) }
          : { amount: Number(discountForm.value) }),
        ...(discountForm.type === 'minimum_spend' ? { minimumSpend: Number(discountForm.minimumSpend) } : {}),
        maxUses: discountForm.maxUses ? Number(discountForm.maxUses) : null,
        startsAt: discountForm.startsAt || null,
        endsAt: discountForm.endsAt || null
      })
      setDiscountForm({
        name: '',
        code: '',
        type: 'percentage',
        value: '',
        minimumSpend: '',
        maxUses: '',
        startsAt: '',
        endsAt: ''
      })
      await loadSellerData()
      toastSuccess('Discount created', 'Your discount code is ready to use.')
    } catch (requestError) {
      const validationMessage = Object.values(requestError.response?.data?.errors || {}).flat()[0]
      setError(validationMessage || requestError.response?.data?.message || 'We could not create this discount.')
    }
  }

  const deleteDiscount = async discount => {
    try {
      await api.delete(`/seller/discounts/${discount.id}`)
      await loadSellerData()
      toastSuccess('Discount deleted', `Discount ${discount.code} was deleted.`)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not delete this discount.')
    }
  }

  const respondToReview = async review => {
    const response = reviewResponses[review.id]?.trim()
    if (!response) return
    try {
      await api.post(`/seller/reviews/${review.id}/response`, { response })
      await loadSellerData()
      toastSuccess('Response posted', 'Your reply is now visible to the buyer.')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not post your response.')
    }
  }

  const downloadReport = async () => {
    try {
      const { data } = await api.get('/seller/reports/sales.csv', { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `seller-sales-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'We could not download the report.')
    }
  }

  if (loading) return <PageLoader label="Loading seller dashboard" />

  if (application && application.status !== 'approved') {
    const applicationIsPending = application.status === 'pending'
    return (
      <main className="seller-page seller-pending-dashboard">
        <section className="seller-status-card">
          <Store size={38} />
          <span className="seller-eyebrow">
            {applicationIsPending ? 'APPLICATION UNDER REVIEW' : 'APPLICATION NOT APPROVED'}
          </span>
          <h1>Seller tools are locked</h1>
          <p>
            {applicationIsPending
              ? 'Your shop, orders, and GCash payouts will unlock after your application is approved.'
              : 'Update your seller application to continue using seller tools.'}
          </p>
          <Link className="seller-primary-button" to="/buyer/become-seller">
            View application status
          </Link>
        </section>
      </main>
    )
  }

  if (error && !dashboard) {
    return (
      <main className="seller-page">
        <div className="seller-status-card">
          <Store size={38} />
          <h1>Seller dashboard unavailable</h1>
          <p>{error}</p>
          <Link className="seller-primary-button" to="/buyer/become-seller">View application</Link>
        </div>
      </main>
    )
  }

  const products = dashboard?.products || []
  const totalSales = sellerOrders.reduce((total, order) => {
    if (['cancelled', 'returned', 'refunded'].includes(String(order.status || '').toLowerCase())) return total
    return total + Number(order.subtotal || 0)
  }, 0)
  const productQuery = `${dashboardSearch} ${productSearch}`.trim().toLowerCase()
  const productCounts = {
    all: products.length,
    active: products.filter(product => product.isActive && Number(product.stock) > 0).length,
    outOfStock: products.filter(product => product.isActive && Number(product.stock) <= 0).length,
    draft: products.filter(product => !product.isActive).length
  }
  const productCategories = [...new Set(products.map(product => product.category).filter(Boolean))]
  const displayedProducts = products.filter(product => {
    const matchesQuery = !productQuery
      || `${product.name || ''} ${product.category || ''} ${product.sku || ''}`.toLowerCase().includes(productQuery)
    const matchesCategory = productCategoryFilter === 'All categories' || product.category === productCategoryFilter
    const status = productStatus(product)
    const matchesStatus = productStatusFilter === 'all'
      || (productStatusFilter === 'active' && product.isActive && status !== 'out-of-stock')
      || (productStatusFilter === 'out-of-stock' && status === 'out-of-stock')
      || (productStatusFilter === 'draft' && status === 'draft')
    return matchesQuery && matchesCategory && matchesStatus
  })
  const productPageCount = Math.max(1, Math.ceil(displayedProducts.length / 6))
  const visibleProductPage = Math.min(productPage, productPageCount)
  const paginatedProducts = displayedProducts.slice((visibleProductPage - 1) * 6, visibleProductPage * 6)
  const exportProducts = () => {
    const escapeCsv = value => `"${String(value ?? '').replace(/"/g, '""')}"`
    const rows = [
      ['Product', 'SKU', 'Category', 'Price', 'Stock', 'Status'],
      ...displayedProducts.map(product => [
        product.name,
        product.sku,
        product.category,
        product.price,
        product.stock,
        productStatus(product).replace('-', ' ')
      ])
    ]
    const content = `\uFEFF${rows.map(row => row.map(escapeCsv).join(',')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `seller-products-${dashboardDateLabel}.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  const getOrderTabStatus = order => {
    if (order.status === 'Cancelled') return 'Cancelled'
    if (order.status === 'Delivered') return 'Completed'
    if (['Shipped', 'Out for delivery'].includes(order.status)) return 'Shipped'
    if (['Preparing', 'Ready to ship'].includes(order.status)) return 'Processing'
    if (order.paymentMethod === 'GCash' && order.paymentStatus !== 'paid') return 'Pending'
    if (order.status === 'Order placed') return 'New'
    return order.status
  }
  const orderSearchQuery = orderSearch.trim().toLowerCase()
  const filteredOrders = sellerOrders.filter(order => {
    const customerName = order.customer?.fullName || order.buyer?.name || ''
    const matchesStatus = orderStatusFilter === 'All' || getOrderTabStatus(order) === orderStatusFilter
    const matchesSearch = !orderSearchQuery || `${order.id || ''} ${customerName} ${order.customer?.email || order.buyer?.email || ''}`.toLowerCase().includes(orderSearchQuery)
    const orderDate = new Date(order.placedAt)
    const matchesDate = !orderDateFilter || (!Number.isNaN(orderDate.getTime()) && orderDate.toISOString().slice(0, 10) === orderDateFilter)
    const matchesPayment = orderPaymentFilter === 'All payment methods' || order.paymentMethod === orderPaymentFilter
    return matchesStatus && matchesSearch && matchesDate && matchesPayment
  })
  const orderPageSize = 6
  const orderPageCount = Math.max(1, Math.ceil(filteredOrders.length / orderPageSize))
  const currentOrderPage = Math.min(orderPage, orderPageCount)
  const visibleOrders = filteredOrders.slice((currentOrderPage - 1) * orderPageSize, currentOrderPage * orderPageSize)
  const selectedOrder = sellerOrders.find(order => order.id === selectedOrderId)
  const activeSection = sections.find(([key]) => key === section)?.[1]
  const lowStockProducts = products.filter(product =>
    Number(product.stock) <= Number(product.criticalStockLevel ?? 5)
  )
  const pendingOrderCount = Number(dashboard?.metrics.pendingOrders || 0)
  const outstandingRequestCount = (orderRequests.cancellations?.length || 0) + (orderRequests.returns?.length || 0)
  const noticeCount = pendingOrderCount + lowStockProducts.length + outstandingRequestCount
  const bestSeller = (dashboard?.metrics.bestSellingProducts || []).find(product => Number(product.sold) > 0)
  const bestSellerDetails = bestSeller && products.find(product => product.name === bestSeller.name)
  const maximumDailyRevenue = Math.max(...weeklySalesData.map(day => day.revenue), 0)

  const getOrderTotal = order => Math.max(
    0,
    Number(order.subtotal || 0) - Number(order.discountAmount || 0) + Number(order.shippingFee || 0)
  )

  const exportOrders = () => {
    const escapeCsv = value => `"${String(value ?? '').replace(/"/g, '""')}"`
    const rows = [
      ['Order', 'Date', 'Customer', 'Items', 'Amount', 'Payment method', 'Status'],
      ...sellerOrders.map(order => [
        order.id,
        order.placedAt,
        order.customer?.fullName || order.buyer?.name,
        order.items.map(item => `${item.name} x ${item.quantity}`).join('; '),
        getOrderTotal(order),
        order.paymentMethod || 'Cash on delivery',
        order.status
      ])
    ]
    const content = `\uFEFF${rows.map(row => row.map(escapeCsv).join(',')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `seller-orders-${dashboardDateLabel}.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const getOrderProgressStep = order => {
    if (order.status === 'Delivered') return 4
    if (['Shipped', 'Out for delivery'].includes(order.status)) return 3
    if (['Preparing', 'Ready to ship'].includes(order.status)) return 2
    if (order.paymentMethod === 'GCash' && order.paymentStatus !== 'paid') return 0
    return order.paymentStatus === 'paid' ? 1 : 0
  }

  const getOrderStatusClass = status => {
    const normalizedStatus = String(status || '').toLowerCase()
    if (['delivered', 'completed'].includes(normalizedStatus)) return 'is-complete'
    if (['cancelled', 'returned', 'refunded'].includes(normalizedStatus)) return 'is-cancelled'
    return 'is-pending'
  }

  return (
    <main className="seller-dashboard-page">
      <header className="seller-dashboard-topbar">
        <Link to="/buyer" className="seller-topbar-brand">
          <img className="buyer-brand-image" src="/images/tuklas_navy.png" alt="Tuklas" />
        </Link>
        <form className="seller-topbar-search" onSubmit={handleDashboardSearch}>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search products, orders, or buyers"
            placeholder="Search products, orders, or buyers"
            value={dashboardSearch}
            onChange={event => setDashboardSearch(event.target.value)}
          />
        </form>
        <div className="seller-topbar-actions">
          <button
            type="button"
            className="seller-notification-button"
            aria-label={`${noticeCount} seller notifications`}
            onClick={() => setSection(outstandingRequestCount ? 'orderRequests' : 'orders')}
          >
            <Bell size={20} />
            <span>{noticeCount}</span>
          </button>
          <button type="button" className="seller-topbar-profile" onClick={() => setSection('settings')}>
            <span className="seller-profile-avatar">
              {shopForm?.logoUrl
                ? <img src={shopForm.logoUrl} alt="" />
                : (dashboard?.shop?.name || 'S').slice(0, 1).toUpperCase()}
            </span>
            <span className="seller-profile-copy">
              <strong>{dashboard?.shop?.name || 'Your shop'}</strong>
              <small>{accountUser?.name || 'Verified Store'}</small>
            </span>
            <ChevronDown size={16} />
          </button>
        </div>
      </header>

      <div className="seller-dashboard-layout">
        <aside className="seller-sidebar">
          <span className="seller-sidebar-heading">MANAGE YOUR STORE</span>
          <nav aria-label="Seller dashboard">
            {sections.map(([key, label, Icon]) => (
              <button key={key} className={section === key ? 'active' : ''} onClick={() => {
                setSection(key)
                clearFeedback()
              }}>
                <Icon size={17} /> <span>{label}</span>
                {key === 'orders' && pendingOrderCount > 0 && <small>{pendingOrderCount}</small>}
              </button>
            ))}
          </nav>
          <div className="seller-sidebar-bottom">
            <Link to="/buyer"><Store size={17} /><span>Switch to Buyer</span></Link>
            <button type="button" onClick={handleLogout}><LogOut size={17} /><span>Log out</span></button>
          </div>
        </aside>

        <section className="seller-dashboard-content">
          <div className="seller-content-title">
            <div>
              <h2>{section === 'overview'
                ? 'Your store at a glance'
                : section === 'orders' && selectedOrder
                  ? `Order #${selectedOrder.id}`
                : section === 'products' && showProductForm
                  ? editingProduct ? 'Edit Product' : 'Add New Product'
                  : activeSection}</h2>
              {section === 'overview' && <p>Track sales, fulfill orders, and grow your local business.</p>}
              {section === 'orders' && <p>{selectedOrder
                ? 'Review customer details and prepare this order for shipping.'
                : 'Keep every order moving, from checkout to doorstep.'}</p>}
              {section === 'products' && !showProductForm && <p>Manage your listings, pricing, and product availability.</p>}
              {section === 'products' && showProductForm && (
                <p>{editingProduct
                  ? 'Update product information, images, and availability.'
                  : 'Share your next local find with the TUKLAS community.'}</p>
              )}
            </div>
            {section === 'products' && (
              showProductForm
                ? <button type="button" className="seller-secondary-button" disabled={saving} onClick={() => setShowProductForm(false)}>Back to products</button>
                : <button type="button" className="seller-primary-button" onClick={() => {
                    setEditingProduct(null)
                    setProductForm(emptyProduct)
                    setProductImageFiles([])
                    setProducerImageFiles([])
                    setVideoFile(null)
                    setExistingImages([])
                    setExistingProducerImages([])
                    setExistingVideoUrl('')
                    setProductSaveResult(null)
                    setPublishReviewOpen(false)
                    setMediaWarning('')
                    clearFeedback()
                    setShowProductForm(true)
                  }}><Plus size={14} /> Add New Product</button>
            )}
            {section === 'orders' && (
              selectedOrder
                ? <button type="button" className="seller-secondary-button" onClick={() => setSelectedOrderId(null)}>Back to orders</button>
                : <button type="button" className="seller-secondary-button seller-orders-export" onClick={exportOrders}><Download size={14} /> Export orders</button>
            )}
          </div>

          {error && <Alert type="error">{error}</Alert>}
          {ordersRefreshError && <Alert type="error">{ordersRefreshError}</Alert>}

          {section === 'overview' && (
            <>
              <div className="seller-metric-grid">
                <article><span>Total Sales</span><strong>{formatPeso(totalSales)}</strong><CircleDollarSign size={20} /></article>
                <article><span>Total Orders</span><strong>{dashboard?.metrics.orders || 0}</strong><ClipboardList size={20} /></article>
                <article><span>Total Products</span><strong>{dashboard?.metrics.products || 0}</strong><Package size={20} /></article>
                <article><span>Total Revenue</span><strong>{formatPeso(sales)}</strong><CircleDollarSign size={20} /></article>
              </div>
              <div className="seller-overview-grid">
                <div className="seller-overview-main">
                  <article className="seller-panel seller-sales-chart">
                    <div className="seller-chart-heading">
                      <div><h3>Sales Performance</h3><p>Revenue from orders placed in the last 7 days</p></div>
                      <span className="seller-chart-period">Daily sales</span>
                    </div>
                    <div className="seller-weekly-chart" role="img" aria-label="Daily order revenue for the last seven days">
                      <div className="seller-chart-axis">
                        <span>{formatPeso(maximumDailyRevenue)}</span>
                        <span>{formatPeso(maximumDailyRevenue / 2)}</span>
                        <span>₱0</span>
                      </div>
                      <div className="seller-chart-plot">
                        {[0, 1, 2].map(line => <span className="seller-chart-gridline" key={line} />)}
                        {weeklySalesData.map((day, index) => (
                          <div className="seller-weekly-chart-day" key={day.day}>
                            <span className="seller-weekly-chart-value">{day.revenue ? formatPeso(day.revenue) : ''}</span>
                            <div
                              className={`seller-weekly-chart-bar${index === weeklySalesData.length - 1 ? ' is-today' : ''}`}
                              style={{ height: `${day.revenue ? Math.max(4, day.revenue / maximumDailyRevenue * 100) : 0}%` }}
                            />
                            <small>{day.day}</small>
                          </div>
                        ))}
                      </div>
                    </div>
                  </article>

                  <article className="seller-panel seller-transactions-panel">
                    <div className="seller-section-heading">
                      <h3>Recent Transactions</h3>
                      <button type="button" onClick={() => setSection('orders')}>View all orders</button>
                    </div>
                    {sellerOrders.length ? (
                      <>
                        <div className="seller-transactions-scroll">
                          <table className="seller-transactions-table">
                            <thead><tr><th>Order</th><th>Placed</th><th>Status</th><th>Total</th></tr></thead>
                            <tbody>
                              {sellerOrders.slice(0, 3).map(order => (
                                <tr key={order.id}>
                                  <td><button type="button" onClick={() => setSection('orders')}>{order.id}</button></td>
                                  <td>{new Date(order.placedAt).toLocaleDateString()}</td>
                                  <td><span className={`seller-transaction-status ${getOrderStatusClass(order.status)}`}>{order.status}</span></td>
                                  <td>{formatPeso(getOrderTotal(order))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <p className="seller-transactions-caption">Showing {Math.min(3, sellerOrders.length)} recent transactions</p>
                      </>
                    ) : <p className="seller-empty">Your transactions will appear here when you receive an order.</p>}
                  </article>
                </div>

                <aside className="seller-overview-aside">
                  <article className="seller-panel seller-attention-card">
                    <div className="seller-section-heading"><h3>Orders needing attention</h3></div>
                    <p className="seller-attention-summary">
                      <strong>{pendingOrderCount}</strong>
                      <span>{pendingOrderCount === 1 ? 'pending order' : 'pending orders'}</span>
                    </p>
                    <button className="seller-attention-link" onClick={() => setSection('orders')}>
                      {pendingOrderCount ? 'Review new orders' : 'View orders'} →
                    </button>
                    {outstandingRequestCount > 0 && (
                      <button className="seller-attention-link" onClick={() => setSection('orderRequests')}>
                        {outstandingRequestCount} cancellation or return request{outstandingRequestCount === 1 ? '' : 's'}
                      </button>
                    )}
                  </article>

                  <article className="seller-panel seller-announcements-card">
                    <div className="seller-section-heading"><h3>Notifications &amp; announcements</h3><span>{noticeCount}</span></div>
                    {lowStockProducts.slice(0, 2).map(product => (
                      <button className="seller-announcement-item" key={product.id} onClick={() => setSection('inventory')}>
                        <span className="seller-announcement-dot is-warning" />
                        <span><strong>Low stock: {product.name}</strong><small>{product.stock} remaining · Check inventory</small></span>
                      </button>
                    ))}
                    {outstandingRequestCount > 0 && (
                      <button className="seller-announcement-item" onClick={() => setSection('orderRequests')}>
                        <span className="seller-announcement-dot is-info" />
                        <span><strong>Order request needs review</strong><small>Open cancellations and returns</small></span>
                      </button>
                    )}
                    <div className="seller-announcement-item is-static">
                      <span className="seller-announcement-dot is-info" />
                      <span><strong>Seller tip</strong><small>Keep product availability and shop details up to date.</small></span>
                    </div>
                  </article>

                  <article className="seller-panel seller-best-seller-card">
                    <div className="seller-section-heading"><h3>Your best seller</h3><button type="button" onClick={() => setSection('analytics')}>View sales insights →</button></div>
                    {bestSeller ? (
                      <div className="seller-best-seller-product">
                        <img src={bestSellerDetails?.imageUrl || '/images/handwoven-basket.svg'} alt="" />
                        <div><strong>{bestSeller.name}</strong><span>{bestSeller.sold} sold</span><b>{formatPeso(bestSeller.revenue)}</b></div>
                      </div>
                    ) : <p className="seller-empty">Your best-selling product will appear here after your first sale.</p>}
                  </article>
                </aside>
              </div>
            </>
          )}

          {section === 'products' && (
            showProductForm ? (
              <form
                ref={productEditorFormRef}
                className={`seller-product-editor-form${editingProduct ? ' is-editing' : ''}`}
                onSubmit={saveProduct}
              >
                <div className="seller-product-editor-main">
                  <section className="seller-panel seller-product-editor-card">
                    <h3>Product information</h3>
                    <div className="seller-form-grid seller-product-core-grid">
                      <label>Product name *<input required maxLength={180} placeholder="Enter product name" value={productForm.name} onChange={event => setProductForm(current => ({ ...current, name: event.target.value }))} /><small>Use a clear, descriptive title.</small></label>
                      <label>Category *<select required value={productForm.category} onChange={event => setProductForm(current => ({ ...current, category: event.target.value, subcategory: '' }))}>{categories.map(category => <option key={category}>{category}</option>)}</select><small>Choose the best category.</small></label>
                    </div>
                    <label className="seller-description-field">Description *<textarea required maxLength={5000} rows="4" placeholder="Describe your product, ingredients, size, and what makes it special." value={productForm.description} onChange={event => setProductForm(current => ({ ...current, description: event.target.value }))} /><small>{productForm.description.length} / 5000 characters</small></label>
                    {editingProduct ? (
                      <div className="seller-form-grid seller-product-core-grid seller-product-edit-pricing-grid">
                        <label>Price (₱) *<input type="number" min="0.01" step="0.01" required value={productForm.price} onChange={event => setProductForm(current => ({ ...current, price: event.target.value }))} /><small>Price per pack, inclusive of tax.</small></label>
                        <label>Stock quantity *<input type="number" min="0" step="1" required disabled={productForm.variations.length > 0} value={productForm.stock} onChange={event => setProductForm(current => ({ ...current, stock: event.target.value }))} /><small>Number of available {formatStockQuantity(2, productForm.unit).replace(/^2\s+/, '')}.</small></label>
                      </div>
                    ) : (
                      <div className="seller-form-grid seller-product-core-grid seller-product-commerce-grid">
                        <label>Price (₱) *<input type="number" min="0.01" step="0.01" required value={productForm.price} onChange={event => setProductForm(current => ({ ...current, price: event.target.value }))} /><small>Price per pack, inclusive of tax.</small></label>
                        <label>Unit measurement *<select required value={productForm.unit} onChange={event => setProductForm(current => ({ ...current, unit: event.target.value }))}>{productForm.unit && !['per pack', 'per piece', 'per kg', 'per bundle', 'per dozen', 'per bottle'].includes(productForm.unit.toLowerCase()) && <option value={productForm.unit}>{productForm.unit}</option>}{['Per pack', 'Per piece', 'Per kg', 'Per bundle', 'Per dozen', 'Per bottle'].map(unit => <option key={unit} value={unit.toLowerCase()}>{unit}</option>)}</select><small>Standard selling unit.</small></label>
                        <label>Stock quantity *<input type="number" min="0" step="1" required disabled={productForm.variations.length > 0} value={productForm.stock} onChange={event => setProductForm(current => ({ ...current, stock: event.target.value }))} /><small>Number of available units.</small></label>
                        <label>Critical stock level *<input type="number" min="1" max="1000000" step="1" required value={productForm.criticalStockLevel} onChange={event => setProductForm(current => ({ ...current, criticalStockLevel: event.target.value }))} /><small>Alert when stock reaches this quantity.</small></label>
                      </div>
                    )}
                  </section>

                  <section className="seller-panel seller-product-editor-card">
                    <h3>Inventory &amp; delivery details</h3>
                    <div className="seller-form-grid seller-product-core-grid seller-product-inventory-grid">
                      <label>SKU<input maxLength={120} placeholder="e.g. GS-CH-001" value={productForm.sku} onChange={event => setProductForm(current => ({ ...current, sku: event.target.value }))} /><small>A unique code for this product.</small></label>
                      <label>Weight{editingProduct ? ` (${productForm.details.weightUnit})` : ''}<input type="number" min="0" step="0.01" value={productForm.details.weight} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, weight: event.target.value } }))} /><small>Used to calculate delivery rates.</small></label>
                      {editingProduct ? (
                        <label>Critical stock level *<input type="number" min="1" max="1000000" step="1" required value={productForm.criticalStockLevel} onChange={event => setProductForm(current => ({ ...current, criticalStockLevel: event.target.value }))} /><small>Alert at or below this stock.</small></label>
                      ) : (
                        <label>Weight unit<select value={productForm.details.weightUnit} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, weightUnit: event.target.value } }))}>{['g', 'kg', 'ml', 'L'].map(unit => <option key={unit}>{unit}</option>)}</select></label>
                      )}
                    </div>
                  </section>

                  <details className="seller-product-advanced">
                    <summary>Additional product details</summary>
                    <div className="seller-form-grid">
                      <label>Subcategory<select value={productForm.subcategory} onChange={event => setProductForm(current => ({ ...current, subcategory: event.target.value }))}><option value="">Choose a subcategory</option>{(categorySubcategories[productForm.category] || []).map(subcategory => <option key={subcategory}>{subcategory}</option>)}</select></label>
                      <label>Product type<select value={productForm.details.productType} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, productType: event.target.value } }))}><option value="">Choose a product type</option>{['Fresh', 'Processed', 'Handmade'].map(type => <option key={type}>{type}</option>)}</select></label>
                      <label>Product image URL (optional)<input type="url" maxLength={2048} value={productForm.imageUrl} onChange={event => setProductForm(current => ({ ...current, imageUrl: event.target.value }))} /></label>
                      <label>Brand / producer<input maxLength={120} value={productForm.details.brand} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, brand: event.target.value } }))} /></label>
                      <label>Barcode<input maxLength={120} value={productForm.details.barcode} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, barcode: event.target.value } }))} /></label>
                      <label>Packaging type<input maxLength={80} value={productForm.details.packagingType} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, packagingType: event.target.value } }))} /></label>
                      <label>Minimum order<input type="number" min="1" value={productForm.details.minimumOrder} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, minimumOrder: event.target.value } }))} /></label>
                      <label>Maximum order<input type="number" min="1" value={productForm.details.maximumOrder} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, maximumOrder: event.target.value } }))} /></label>
                      <label>Expiration date<input type="date" value={productForm.details.expirationDate} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, expirationDate: event.target.value } }))} /></label>
                      <label>Shelf life<input maxLength={120} value={productForm.details.shelfLife} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, shelfLife: event.target.value } }))} /></label>
                      <label>Origin barangay<input maxLength={120} value={productForm.details.originBarangay} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, originBarangay: event.target.value } }))} /></label>
                      <label>Producer name<input maxLength={180} value={productForm.details.producerName} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, producerName: event.target.value } }))} /></label>
                      <label>Product source<select value={productForm.details.productSource} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, productSource: event.target.value } }))}><option value="">Choose a source</option>{['Farmer', 'Cooperative', 'Home-based producer', 'Manufacturer', 'Artisan', 'Other'].map(source => <option key={source}>{source}</option>)}</select></label>
                      <label>Production method<input maxLength={1000} value={productForm.details.productionMethod} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, productionMethod: event.target.value } }))} /></label>
                      <label className="seller-checkbox-field"><input type="checkbox" checked={productForm.details.locallyProduced} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, locallyProduced: event.target.checked } }))} /> Locally produced</label>
                    </div>
                    <div className="seller-form-grid seller-dimensions-grid">
                      <label>Length<input type="number" min="0" step="0.01" value={productForm.details.dimensions.length} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, dimensions: { ...current.details.dimensions, length: event.target.value } } }))} /></label>
                      <label>Width<input type="number" min="0" step="0.01" value={productForm.details.dimensions.width} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, dimensions: { ...current.details.dimensions, width: event.target.value } } }))} /></label>
                      <label>Height<input type="number" min="0" step="0.01" value={productForm.details.dimensions.height} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, dimensions: { ...current.details.dimensions, height: event.target.value } } }))} /></label>
                    </div>
                    <label className="seller-description-field">Shipping notes<textarea maxLength={1000} rows="2" value={productForm.details.shippingNotes} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, shippingNotes: event.target.value } }))} /></label>
                    <label className="seller-description-field">Product story<textarea maxLength={3000} rows="3" value={productForm.details.productStory} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, productStory: event.target.value } }))} /></label>
                    <label className="seller-description-field">Variation groups (one per line, e.g. <code>Size: Small, Large</code>)<textarea rows="3" value={productForm.variations.map(variation => `${variation.name}: ${variation.options.join(', ')}`).join('\n')} onChange={event => updateVariationGroups(event.target.value)} /></label>
                    {productForm.variationCombinations.length > 0 && (
                      <section className="seller-combination-list">
                        <h4>Price, stock, SKU and photo for each variation</h4>
                        {productForm.variationCombinations.map((combination, index) => (
                          <div className="seller-combination-row" key={makeVariationKey(combination.options)}>
                            <strong>{combination.options.map(option => `${option.name}: ${option.value}`).join(' / ')}</strong>
                            <label>Price<input type="number" min="0.01" step="0.01" required value={combination.price} onChange={event => updateCombination(index, 'price', event.target.value)} /></label>
                            <label>Stock<input type="number" min="0" required value={combination.stock} onChange={event => updateCombination(index, 'stock', event.target.value)} /></label>
                            <label>Variant SKU<input maxLength={120} value={combination.sku} onChange={event => updateCombination(index, 'sku', event.target.value)} /></label>
                            <label>Photo<select value={combination.imageIndex} onChange={event => updateCombination(index, 'imageIndex', event.target.value)}><option value="">Default photo</option>{Array.from({ length: Math.min(10, existingImages.length + productImageFiles.length) }, (_, photoIndex) => <option key={photoIndex} value={photoIndex}>Photo {photoIndex + 1}</option>)}</select></label>
                          </div>
                        ))}
                      </section>
                    )}
                    <section className="seller-media-section">
                      <h4>Product video (optional)</h4>
                      <label className="seller-media-picker">Upload a video (MP4, MOV, WebM; up to 50 MB)<input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={event => {
                        const selected = event.target.files?.[0] || null
                        if (selected && selected.size > 50 * 1024 * 1024) {
                          setError('Product videos must be 50 MB or smaller.')
                        } else {
                          setVideoFile(selected)
                          setError('')
                        }
                        event.target.value = ''
                      }} /></label>
                      {(videoPreviewUrl || existingVideoUrl) && <div className="seller-video-preview"><video controls preload="metadata" src={videoPreviewUrl || existingVideoUrl} /><button type="button" className="seller-danger-button" onClick={videoPreviewUrl ? () => setVideoFile(null) : removeProductVideo}>{videoPreviewUrl ? 'Discard video' : 'Remove saved video'}</button></div>}
                      <label>Video cover photo<select value={productForm.details.videoCoverIndex} onChange={event => setProductForm(current => ({ ...current, details: { ...current.details, videoCoverIndex: event.target.value } }))}><option value="">Use default cover</option>{Array.from({ length: Math.min(10, existingImages.length + productImageFiles.length) }, (_, photoIndex) => <option key={photoIndex} value={photoIndex}>Photo {photoIndex + 1}</option>)}</select></label>
                    </section>
                    <section className="seller-media-section">
                      <h4>Producer and origin photos (up to 10)</h4>
                      <label className="seller-media-picker">Add producer photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple capture="environment" disabled={existingProducerImages.length + producerImageFiles.length >= 10} onChange={event => uploadSelectedImages(event, 'producer')} /></label>
                      <div className="seller-media-grid">
                        {existingProducerImages.map((image, index) => <figure key={`${image}-${index}`}><img src={image} alt={`Producer photo ${index + 1}`} /><figcaption>Producer photo {index + 1}</figcaption><button type="button" className="seller-danger-button" onClick={() => removeProducerImage(index)}>Remove</button></figure>)}
                        {producerImageFiles.map((file, index) => <figure key={`${file.name}-${file.lastModified}`}><img src={producerImagePreviews[index]} alt={`New producer photo ${index + 1}`} /><figcaption>New producer photo {index + 1}</figcaption><button type="button" className="seller-danger-button" onClick={() => setProducerImageFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}>Remove</button></figure>)}
                      </div>
                    </section>
                  </details>
                </div>

                <aside className="seller-product-editor-aside">
                  <section className={`seller-panel seller-product-editor-card seller-product-images-card${editingProduct ? ' is-editing' : ''}`}>
                    <h3>Product images</h3>
                    <p>Add up to 10 images. Your first image is the cover.</p>
                    {editingProduct ? (
                      <>
                        <div className="seller-product-image-previews is-editing">
                          {existingImages.map((image, index) => <figure className={index === 0 ? 'is-cover' : ''} key={`${image}-${index}`} draggable onDragStart={() => setGalleryDragIndex(index)} onDragOver={event => event.preventDefault()} onDrop={() => {
                            if (galleryDragIndex != null) reorderProductImages(galleryDragIndex, index)
                            setGalleryDragIndex(null)
                          }}><img src={image} alt={`Product photo ${index + 1}`} /><figcaption>{index === 0 ? 'Cover photo' : `Photo ${index + 1}`}</figcaption><button type="button" className="seller-danger-button" onClick={() => removeProductImage(index)}>Remove</button></figure>)}
                          {productImageFiles.map((file, index) => <figure className={existingImages.length + index === 0 ? 'is-cover' : ''} key={`${file.name}-${file.lastModified}`}><img src={productImagePreviews[index]} alt={`New product photo ${existingImages.length + index + 1}`} /><figcaption>{existingImages.length + index === 0 ? 'Cover photo' : `Photo ${existingImages.length + index + 1}`}</figcaption><button type="button" className="seller-danger-button" onClick={() => setProductImageFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}>Remove</button></figure>)}
                          <button type="button" className="seller-product-add-image" disabled={existingImages.length + productImageFiles.length >= 10} onClick={() => productImageInputRef.current?.click()}>
                            <Plus size={12} /> Add image
                          </button>
                        </div>
                        <input ref={productImageInputRef} className="seller-product-hidden-file-input" type="file" accept="image/jpeg,image/png,image/webp" multiple capture="environment" disabled={existingImages.length + productImageFiles.length >= 10} onChange={event => uploadSelectedImages(event, 'product')} />
                      </>
                    ) : (
                      <>
                        <label
                          className="seller-product-upload-area"
                          onDragOver={event => event.preventDefault()}
                          onDrop={event => {
                            event.preventDefault()
                            uploadSelectedImages(null, 'product', event.dataTransfer.files)
                          }}
                        >
                          <Upload size={19} aria-hidden="true" />
                          <strong>Drag photos here</strong>
                          <span>or browse images</span>
                          <small>JPG, PNG or WebP · Up to 5 MB each</small>
                          <input type="file" accept="image/jpeg,image/png,image/webp" multiple capture="environment" disabled={existingImages.length + productImageFiles.length >= 10} onChange={event => uploadSelectedImages(event, 'product')} />
                        </label>
                        <div className="seller-product-image-previews">
                          {existingImages.map((image, index) => <figure key={`${image}-${index}`} draggable onDragStart={() => setGalleryDragIndex(index)} onDragOver={event => event.preventDefault()} onDrop={() => {
                            if (galleryDragIndex != null) reorderProductImages(galleryDragIndex, index)
                            setGalleryDragIndex(null)
                          }}><img src={image} alt={`Product photo ${index + 1}`} /><figcaption>{index === 0 ? 'Cover' : `Photo ${index + 1}`}</figcaption><button type="button" className="seller-danger-button" onClick={() => removeProductImage(index)}>Remove</button></figure>)}
                          {productImageFiles.map((file, index) => <figure key={`${file.name}-${file.lastModified}`}><img src={productImagePreviews[index]} alt={`New product photo ${existingImages.length + index + 1}`} /><figcaption>{existingImages.length + index === 0 ? 'Cover' : `New photo ${index + 1}`}</figcaption><button type="button" className="seller-danger-button" onClick={() => setProductImageFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}>Remove</button></figure>)}
                        </div>
                      </>
                    )}
                    {mediaWarning && <p className="seller-media-warning" role="status">{mediaWarning}</p>}
                    <p className="seller-product-image-tip">Tip: use a well-lit photo with a simple background.</p>
                  </section>
                  <section className="seller-panel seller-product-editor-card seller-product-status-card">
                    <h3>Product status</h3>
                    {editingProduct ? (
                      <>
                        <span className={`seller-product-status-pill ${productForm.isActive ? 'is-published' : 'is-draft'}`}>
                          {productForm.isActive ? 'Active' : 'Draft'}
                        </span>
                        <p>{productForm.isActive ? 'Your listing is visible to buyers.' : 'Your listing is not visible to buyers.'}</p>
                        <h4 className="seller-product-listing-checklist-title">Listing checklist</h4>
                        <ul className="seller-product-listing-checklist">
                          <li>Product details</li>
                          <li>Price &amp; stock</li>
                          <li>Product photos</li>
                        </ul>
                      </>
                    ) : (
                      <>
                        <span className={`seller-product-status-pill ${productForm.isActive ? 'is-published' : 'is-draft'}`}>
                          {productForm.isActive ? 'Published' : 'Draft'}
                        </span>
                        <p>{productForm.isActive ? 'This product will be visible in your store.' : 'Save as a draft or publish when ready.'}</p>
                        <label className="seller-checkbox-field">
                          <input type="checkbox" checked={productForm.isActive} onChange={event => setProductForm(current => ({ ...current, isActive: event.target.checked }))} />
                          Show this listing in the marketplace
                        </label>
                      </>
                    )}
                  </section>
                </aside>

                <footer className="seller-product-editor-footer">
                  {editingProduct ? (
                    <>
                      <span>{formatProductUpdatedAt(editingProduct.updatedAt)}</span>
                      <div>
                        <button type="button" className="seller-secondary-button" disabled={saving} onClick={discardProductChanges}>Discard changes</button>
                        {editingProduct.isActive ? (
                          <button type="submit" className="seller-primary-button" disabled={saving}>
                            {saving ? 'Saving...' : 'Save Changes'}
                          </button>
                        ) : (
                          <>
                            <button type="submit" name="productVisibility" value="draft" className="seller-secondary-button" disabled={saving}>
                              {saving ? 'Saving...' : 'Save as Draft'}
                            </button>
                            <button type="button" className="seller-primary-button" disabled={saving} onClick={reviewPublish}>
                              {saving ? 'Saving...' : 'Publish Product'}
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <span>Your product will be reviewed before it goes live.</span>
                      <div>
                        <button type="submit" name="productVisibility" value="draft" className="seller-secondary-button" disabled={saving}>
                          {saving ? 'Saving...' : 'Save as Draft'}
                        </button>
                        <button type="button" className="seller-primary-button" disabled={saving} onClick={reviewPublish}>
                          {saving ? 'Saving...' : 'Publish Product'}
                        </button>
                      </div>
                    </>
                  )}
                </footer>
              </form>
            ) : (
              <section className="seller-panel seller-products-card">
                <div className="seller-product-tabs" role="tablist" aria-label="Filter products by status">
                  {[
                    ['all', `All products (${productCounts.all})`],
                    ['active', `Active (${productCounts.active})`],
                    ['out-of-stock', `Out of Stock (${productCounts.outOfStock})`],
                    ['draft', `Draft (${productCounts.draft})`]
                  ].map(([filter, label]) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={productStatusFilter === filter}
                      className={productStatusFilter === filter ? 'active' : ''}
                      key={filter}
                      onClick={() => {
                        setProductStatusFilter(filter)
                        setProductPage(1)
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="seller-products-toolbar">
                  <label className="seller-products-search">
                    <Search size={13} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search products by name or SKU"
                      placeholder="Search by product name or SKU"
                      value={productSearch}
                      onChange={event => {
                        setProductSearch(event.target.value)
                        setProductPage(1)
                      }}
                    />
                  </label>
                  <label className="seller-products-select">
                    <span className="sr-only">Filter products by category</span>
                    <select value={productCategoryFilter} onChange={event => {
                      setProductCategoryFilter(event.target.value)
                      setProductPage(1)
                    }}>
                      <option>All categories</option>
                      {productCategories.map(category => <option key={category}>{category}</option>)}
                    </select>
                  </label>
                  <label className="seller-products-select">
                    <span className="sr-only">Filter products by status</span>
                    <select value={productStatusFilter === 'all' ? 'all' : productStatusFilter} onChange={event => {
                      setProductStatusFilter(event.target.value)
                      setProductPage(1)
                    }}>
                      <option value="all">All statuses</option>
                      <option value="active">Active</option>
                      <option value="out-of-stock">Out of Stock</option>
                      <option value="draft">Draft</option>
                    </select>
                  </label>
                  <button type="button" className="seller-products-export" onClick={exportProducts}>Export CSV ↓</button>
                </div>

                {paginatedProducts.length ? (
                  <div className="seller-products-table-wrap">
                    <table className="seller-products-table">
                      <thead>
                        <tr><th>Product</th><th>SKU</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr>
                      </thead>
                      <tbody>
                        {paginatedProducts.map(product => {
                          const status = productStatus(product)
                          const statusLabel = status === 'out-of-stock'
                            ? 'Out of stock'
                            : status === 'critical' ? 'Critical' : status === 'draft' ? 'Draft' : 'Active'
                          return (
                            <tr key={product.id}>
                              <td>
                                <div className="seller-products-product-cell">
                                  <img src={product.imageUrl || '/images/handwoven-basket.svg'} alt="" />
                                  <span><strong>{product.name}</strong><small>{product.subcategory || product.category}</small></span>
                                </div>
                              </td>
                              <td>{product.sku || '—'}</td>
                              <td>{formatPeso(product.price)}<small className="seller-products-unit"> / {product.unit}</small></td>
                              <td className={status === 'critical' || status === 'out-of-stock' ? 'seller-products-low-stock' : ''}>
                                {status === 'draft' ? '—' : product.stock}
                              </td>
                              <td><span className={`seller-products-status ${status}`}>{statusLabel}</span></td>
                              <td>
                                <div className="seller-products-actions">
                                  <button type="button" onClick={() => editProduct(product)}>Edit</button>
                                  <button type="button" onClick={() => deleteProduct(product)}>Delete</button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="seller-empty seller-products-empty">{products.length ? 'No products match the selected filters.' : 'You have not listed any products yet.'}</p>}

                <div className="seller-products-pagination">
                  <span>Showing {displayedProducts.length ? (visibleProductPage - 1) * 6 + 1 : 0}–{Math.min(visibleProductPage * 6, displayedProducts.length)} of {displayedProducts.length} products</span>
                  <div>
                    <button type="button" aria-label="Previous products page" disabled={visibleProductPage <= 1} onClick={() => setProductPage(page => Math.max(1, page - 1))}><ChevronLeft size={13} /></button>
                    {Array.from({ length: productPageCount }, (_, index) => index + 1).map(page => (
                      <button type="button" aria-current={page === visibleProductPage ? 'page' : undefined} className={page === visibleProductPage ? 'active' : ''} key={page} onClick={() => setProductPage(page)}>{page}</button>
                    ))}
                    <button type="button" aria-label="Next products page" disabled={visibleProductPage >= productPageCount} onClick={() => setProductPage(page => Math.min(productPageCount, page + 1))}><ChevronRight size={13} /></button>
                  </div>
                </div>

                <aside className="seller-products-tip">
                  <strong>Keep your listings fresh</strong>
                  <span>Clear photos, accurate stock, and complete descriptions help buyers shop with confidence.</span>
                </aside>
              </section>
            )
          )}

          {section === 'inventory' && (
            <div className="seller-panel">
              <h3>Inventory</h3>
              {products.length ? (
                <div className="seller-inventory-list">{products.map(product => (
                  <div className="seller-inventory-row" key={product.id}>
                    <div><strong>{product.name}</strong><span>{product.isActive ? 'Active listing' : 'Hidden listing'}</span></div>
                    <label>Stock<input type="number" min="0" value={product.stock} disabled={product.variationCombinations?.length > 0} onChange={event => setDashboard(current => ({
                      ...current,
                      products: current.products.map(item => item.id === product.id ? { ...item, stock: Number(event.target.value) } : item)
                    }))} onBlur={async event => {
                      try {
                        await api.patch(`/seller/products/${product.id}`, { ...product, stock: Number(event.target.value), imageUrl: product.imageUrl || '' })
                        await loadSellerData()
                        toastSuccess('Inventory updated', `${product.name} stock was updated.`)
                      } catch (requestError) {
                        setError(requestError.response?.data?.message || 'Could not update inventory.')
                      }
                    }} />{product.variationCombinations?.length > 0 && <small>Edit variation combinations to adjust stock by option.</small>}</label>
                  </div>
                ))}</div>
              ) : <p className="seller-empty">Add products before managing stock.</p>}
            </div>
          )}

          {section === 'orders' && (
            selectedOrder ? (
              <div className="seller-order-review">
                <section className="seller-panel seller-order-progress">
                  <h3>Order progress</h3>
                  {selectedOrder.status === 'Cancelled' ? (
                    <p className="seller-order-cancelled-note">This order was cancelled.</p>
                  ) : (
                    <ol>
                      {['Order placed', 'Payment confirmed', 'Processing', 'Shipped', 'Completed'].map((step, index) => {
                        const progressStep = getOrderProgressStep(selectedOrder)
                        const isComplete = index < progressStep
                        return (
                          <li key={step} className={isComplete ? 'is-complete' : index === progressStep ? 'is-current' : ''}>
                            <span>{isComplete ? <CheckCircle2 size={15} /> : index + 1}</span>
                            <small>{step}</small>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                  {selectedOrder.paymentMethod === 'GCash' && selectedOrder.paymentStatus !== 'paid' && (
                    <p className="seller-order-payment-warning">Waiting for GCash payment confirmation. This order cannot be processed yet.</p>
                  )}
                </section>

                <div className="seller-order-review-grid">
                  <div className="seller-order-review-main">
                    <section className="seller-panel seller-order-items-panel">
                      <header>
                        <h3>Order items</h3>
                        <span className={`seller-order-status is-${getOrderTabStatus(selectedOrder).toLowerCase().replace(/\s+/g, '-')}`}>
                          {getOrderTabStatus(selectedOrder)}
                        </span>
                      </header>
                      <div className="seller-order-items">
                        {selectedOrder.items.map((item, index) => (
                          <article className="seller-order-item" key={`${item.id}-${index}`}>
                            <div className="seller-order-item-image">
                              {item.imageUrl || item.image
                                ? <img src={item.imageUrl || item.image} alt="" />
                                : <Package size={20} aria-hidden="true" />}
                            </div>
                            <div className="seller-order-item-copy">
                              <strong>{item.name}</strong>
                              <span>{item.sku || item.category || item.variations?.map(variation => `${variation.name}: ${variation.value}`).join(' · ') || `${item.quantity} item${item.quantity === 1 ? '' : 's'}`}</span>
                              <small>{formatPeso(item.price)} × {item.quantity}</small>
                            </div>
                            <b>{formatPeso(item.price * item.quantity)}</b>
                          </article>
                        ))}
                      </div>
                      <div className="seller-order-totals">
                        <div><span>Subtotal</span><strong>{formatPeso(selectedOrder.subtotal)}</strong></div>
                        {Number(selectedOrder.discountAmount) > 0 && <div><span>Discount{selectedOrder.discountCode ? ` (${selectedOrder.discountCode})` : ''}</span><strong>−{formatPeso(selectedOrder.discountAmount)}</strong></div>}
                        <div><span>Shipping fee (paid by buyer)</span><strong>{formatPeso(selectedOrder.shippingFee)}</strong></div>
                        <div className="is-total"><span>Buyer payment · {selectedOrder.paymentMethod || 'Cash on delivery'}</span><strong>{formatPeso(getOrderTotal(selectedOrder))}</strong></div>
                      </div>
                    </section>

                    <section className="seller-panel seller-order-shipping-panel">
                      <h3>Shipping &amp; status update</h3>
                      <div className="seller-order-tracking-fields">
                        {selectedOrder.trackingNumber && <p>Current tracking number: <strong>{selectedOrder.trackingNumber}</strong></p>}
                        {['Preparing', 'Ready to ship', 'Shipped', 'Out for delivery'].includes(selectedOrder.status) && (
                          <label className="seller-tracking-input">Tracking number
                            <input
                              value={trackingNumbers[selectedOrder.id] ?? selectedOrder.trackingNumber ?? ''}
                              onChange={event => setTrackingNumbers(current => ({ ...current, [selectedOrder.id]: event.target.value }))}
                              placeholder="Enter tracking number"
                            />
                          </label>
                        )}
                      </div>
                      <p className="seller-order-payment-status">
                        {selectedOrder.paymentMethod === 'GCash'
                          ? `Payment ${selectedOrder.paymentStatus === 'paid' ? 'confirmed' : 'pending'} · ${new Date(selectedOrder.placedAt).toLocaleString()}`
                          : `Cash on delivery · ${selectedOrder.status === 'Delivered' ? 'Collected on delivery' : 'Payment due on delivery'}`}
                      </p>
                      {selectedOrder.status !== 'Delivered' && !['Cancelled', 'Returned', 'Refunded'].includes(selectedOrder.status) && (
                        <div className="seller-order-review-actions">
                          <button
                            type="button"
                            className="seller-primary-button"
                            disabled={selectedOrder.paymentMethod === 'GCash' && selectedOrder.paymentStatus !== 'paid'}
                            onClick={() => advanceOrder(selectedOrder)}
                          >
                            {selectedOrder.status === 'Order placed' ? 'Accept & Process' : selectedOrder.status === 'Preparing' ? 'Mark ready to ship' : selectedOrder.status === 'Ready to ship' ? 'Mark shipped' : selectedOrder.status === 'Shipped' ? 'Out for delivery' : 'Mark delivered'}
                          </button>
                          {['Order placed', 'Preparing', 'Ready to ship'].includes(selectedOrder.status)
                            && !(selectedOrder.paymentMethod === 'GCash' && selectedOrder.paymentStatus !== 'paid') && (
                            <button type="button" className="seller-danger-button" onClick={() => cancelSellerOrder(selectedOrder)}>Cancel order</button>
                          )}
                        </div>
                      )}
                    </section>
                  </div>

                  <aside className="seller-order-review-aside">
                    <section className="seller-panel seller-order-customer-panel">
                      <h3>Customer information</h3>
                      <strong>{selectedOrder.customer?.fullName || selectedOrder.buyer?.name || 'Buyer'}</strong>
                      <p>{selectedOrder.customer?.email || selectedOrder.buyer?.email || 'No email provided'}<br />
                        {selectedOrder.customer?.phone || selectedOrder.buyer?.phone || 'No phone provided'}</p>
                    </section>
                    <section className="seller-panel seller-order-address-panel">
                      <h3>Shipping address</h3>
                      <p>{formatAddress(selectedOrder.customer || {}) || 'No shipping address provided.'}</p>
                    </section>
                    <section className="seller-panel seller-order-activity-panel">
                      <h3>Order activity</h3>
                      {selectedOrder.trackingHistory?.length ? (
                        <ol>
                          {[...selectedOrder.trackingHistory].reverse().map((activity, index) => (
                            <li key={`${activity.status}-${activity.at}-${index}`}>
                              <strong>{activity.status}</strong>
                              <span>{activity.note}</span>
                              <small>{new Date(activity.at).toLocaleString()}</small>
                            </li>
                          ))}
                        </ol>
                      ) : <p>Order placed · {new Date(selectedOrder.placedAt).toLocaleString()}</p>}
                    </section>
                  </aside>
                </div>
              </div>
            ) : (
              <div className="seller-orders-page">
                <div className="seller-order-summary-grid">
                  <article><span>New orders</span><strong>{sellerOrders.filter(order => order.status === 'Order placed').length}</strong></article>
                  <article><span>Pending payment</span><strong>{sellerOrders.filter(order => order.paymentMethod === 'GCash' && order.paymentStatus !== 'paid').length}</strong></article>
                  <article><span>To process</span><strong>{sellerOrders.filter(order => ['Preparing', 'Ready to ship'].includes(order.status)).length}</strong></article>
                  <article><span>Ready to ship</span><strong>{sellerOrders.filter(order => order.status === 'Ready to ship').length}</strong></article>
                </div>
                <section className="seller-panel seller-orders-panel">
                  <div className="seller-order-tabs" role="tablist" aria-label="Filter orders by status">
                    {['All', 'New', 'Pending', 'Processing', 'Shipped', 'Completed', 'Cancelled'].map(status => (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={orderStatusFilter === status}
                        className={orderStatusFilter === status ? 'active' : ''}
                        key={status}
                        onClick={() => {
                          setOrderStatusFilter(status)
                          setOrderPage(1)
                        }}
                      >
                        {status === 'All' ? 'All orders' : status}
                      </button>
                    ))}
                  </div>
                  <div className="seller-order-toolbar">
                    <label className="seller-order-search">
                      <Search size={14} aria-hidden="true" />
                      <input
                        type="search"
                        aria-label="Search order number or customer"
                        placeholder="Search order number or customer name"
                        value={orderSearch}
                        onChange={event => {
                          setOrderSearch(event.target.value)
                          setOrderPage(1)
                        }}
                      />
                    </label>
                    <label className="seller-order-date-filter">
                      <span className="seller-visually-hidden">Filter by order date</span>
                      <input type="date" value={orderDateFilter} onChange={event => {
                        setOrderDateFilter(event.target.value)
                        setOrderPage(1)
                      }} />
                    </label>
                    <button type="button" className="seller-order-more-filters" aria-expanded={showMoreOrderFilters} onClick={() => setShowMoreOrderFilters(value => !value)}>
                      More filters <ChevronDown size={13} />
                    </button>
                    {showMoreOrderFilters && (
                      <label className="seller-order-payment-filter">
                        <span>Payment method</span>
                        <select value={orderPaymentFilter} onChange={event => {
                          setOrderPaymentFilter(event.target.value)
                          setOrderPage(1)
                        }}>
                          {['All payment methods', 'Cash on delivery', 'GCash'].map(method => <option key={method}>{method}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="seller-orders-table-wrap">
                    <table className="seller-orders-table">
                      <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
                      <tbody>
                        {visibleOrders.map(order => {
                          const customerName = order.customer?.fullName || order.buyer?.name || 'Buyer'
                          const status = getOrderTabStatus(order)
                          const itemSummary = order.items.map(item => `${item.quantity} × ${item.name}`).join(', ')
                          const actionLabel = status === 'New' || status === 'Pending' ? 'Review' : status === 'Processing' ? 'Prepare' : status === 'Shipped' ? 'Track' : 'View'
                          return (
                            <tr key={order.id}>
                              <td><strong>#{order.id}</strong><small>{new Date(order.placedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</small></td>
                              <td>{customerName}</td>
                              <td>{itemSummary}</td>
                              <td>{formatPeso(getOrderTotal(order))}<small>{order.paymentMethod || 'Cash on delivery'}</small></td>
                              <td><span className={`seller-order-status is-${status.toLowerCase()}`}>{status}</span></td>
                              <td><button type="button" className="seller-order-open-button" onClick={() => setSelectedOrderId(order.id)}>{actionLabel} <span aria-hidden="true">→</span></button></td>
                            </tr>
                          )
                        })}
                        {!visibleOrders.length && <tr><td className="seller-orders-empty" colSpan="6">{sellerOrders.length ? 'No orders match your search and filters.' : 'New buyer orders for your shop will appear here.'}</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <footer className="seller-orders-pagination">
                    <span>Showing {filteredOrders.length ? (currentOrderPage - 1) * orderPageSize + 1 : 0}–{Math.min(currentOrderPage * orderPageSize, filteredOrders.length)} of {filteredOrders.length} orders</span>
                    <nav aria-label="Order pages">
                      <button type="button" disabled={currentOrderPage <= 1} onClick={() => setOrderPage(Math.max(1, currentOrderPage - 1))}>‹</button>
                      {Array.from({ length: orderPageCount }, (_, index) => index + 1)
                        .filter(page => page === 1 || page === orderPageCount || Math.abs(page - currentOrderPage) <= 1)
                        .map((page, index, pages) => (
                          <span className="seller-order-page-entry" key={page}>
                            {index > 0 && page - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
                            <button type="button" aria-current={page === currentOrderPage ? 'page' : undefined} onClick={() => setOrderPage(page)}>{page}</button>
                          </span>
                        ))}
                      <button type="button" disabled={currentOrderPage >= orderPageCount} onClick={() => setOrderPage(Math.min(orderPageCount, currentOrderPage + 1))}>›</button>
                    </nav>
                  </footer>
                </section>
              </div>
            )
          )}

          {section === 'messages' && (
            <ConversationInbox mode="seller" />
          )}

          {section === 'orderRequests' && (
            <div className="seller-panel">
              <h3>Cancellation and return/refund requests</h3>
              <p className="seller-panel-intro">Respond with context or dispute a request for administrator review. Sellers cannot make the final refund decision.</p>
              {orderRequests.cancellations.map(item => (
                <article className="seller-order-card" key={`cancel-${item.id}`}>
                  <div className="seller-order-heading">
                    <div><strong>Cancellation · Order {item.order?.id}</strong><span>{item.order?.paymentMethod} · {item.order?.paymentStatus} · {item.reason}</span></div>
                    <b>{item.status}</b>
                  </div>
                  {item.description && <p>{item.description}</p>}
                  {item.sellerResponse && <p>Seller response: {item.sellerResponse}</p>}
                  {item.status === 'pending' && (
                    <div className="seller-order-footer">
                      <button className="seller-primary-button" disabled={saving} onClick={() => respondToOrderRequest('cancellation', item, 'accept')}>Accept request</button>
                      <button className="seller-danger-button" disabled={saving} onClick={() => respondToOrderRequest('cancellation', item, 'dispute')}>Dispute for admin review</button>
                    </div>
                  )}
                </article>
              ))}
              {orderRequests.returns.map(item => (
                <article className="seller-order-card" key={`return-${item.id}`}>
                  <div className="seller-order-heading">
                    <div><strong>Return/refund · Order {item.order?.id}</strong><span>{item.order?.paymentMethod} · {item.reason} · {formatPeso(item.requestedAmount)}</span></div>
                    <b>{item.status} / refund {item.refundStatus}</b>
                  </div>
                  <p>{item.description}</p>
                  <p>Requested resolution: {item.resolutionType?.replaceAll('_', ' ')} · {item.refundType} refund</p>
                  {item.evidence?.map(file => (
                    <button className="seller-secondary-button" type="button" key={file.id} onClick={() => downloadRequestEvidence(file)}>Download {file.mimeType.startsWith('video/') ? 'video' : 'photo'} evidence</button>
                  ))}
                  {item.sellerResponse && <p>Seller response: {item.sellerResponse}</p>}
                  {['pending', 'under_review'].includes(item.status) && (
                    <div className="seller-order-footer">
                      <button className="seller-primary-button" disabled={saving} onClick={() => respondToOrderRequest('return', item, 'accept')}>Accept request</button>
                      <button className="seller-danger-button" disabled={saving} onClick={() => respondToOrderRequest('return', item, 'dispute')}>Dispute for admin review</button>
                    </div>
                  )}
                </article>
              ))}
              {!orderRequests.cancellations.length && !orderRequests.returns.length && <p className="seller-empty">No cancellation or return/refund requests.</p>}
            </div>
          )}

          {section === 'discounts' && (
            <div className="seller-panel">
              <h3>Create a discount code</h3>
              <p className="seller-panel-intro">Codes apply to eligible items from this shop. Choose a percentage, fixed amount, or minimum-spend promotion.</p>
              {!promotionEligible && <p className="seller-alert" role="status">Promotions are available only to sellers whose pickup address is in Sta. Maria, Bulacan. Update your pickup city and province in Shop Settings to become eligible.</p>}
              <form className="seller-form-grid seller-discount-form" onSubmit={saveDiscount}>
                <label>Promotion name<input required maxLength={120} value={discountForm.name} onChange={event => setDiscountForm(current => ({ ...current, name: event.target.value }))} placeholder="e.g. Weekend Farm Savings" /></label>
                <label>Code<input required maxLength={40} pattern="[A-Za-z0-9_-]+" value={discountForm.code} onChange={event => setDiscountForm(current => ({ ...current, code: event.target.value.toUpperCase() }))} /></label>
                <label>Promotion type<select value={discountForm.type} onChange={event => setDiscountForm(current => ({ ...current, type: event.target.value, value: '', minimumSpend: '' }))}>
                  <option value="percentage">Percentage discount</option>
                  <option value="fixed_amount">Fixed amount discount</option>
                  <option value="minimum_spend">Discount by minimum spend</option>
                </select></label>
                <label>{discountForm.type === 'percentage' ? 'Discount (%)' : 'Discount amount (₱)'}<input type="number" min="0.01" max={discountForm.type === 'percentage' ? '90' : '99999999.99'} step="0.01" required value={discountForm.value} onChange={event => setDiscountForm(current => ({ ...current, value: event.target.value }))} /></label>
                {discountForm.type === 'minimum_spend' && <label>Minimum spend (₱)<input type="number" min="0.01" max="99999999.99" step="0.01" required value={discountForm.minimumSpend} onChange={event => setDiscountForm(current => ({ ...current, minimumSpend: event.target.value }))} /></label>}
                <label>Usage limit (optional)<input type="number" min="1" value={discountForm.maxUses} onChange={event => setDiscountForm(current => ({ ...current, maxUses: event.target.value }))} /></label>
                <label>Starts at (optional)<input type="datetime-local" value={discountForm.startsAt} onChange={event => setDiscountForm(current => ({ ...current, startsAt: event.target.value }))} /></label>
                <label>Ends at (optional)<input type="datetime-local" value={discountForm.endsAt} onChange={event => setDiscountForm(current => ({ ...current, endsAt: event.target.value }))} /></label>
                <button className="seller-primary-button" type="submit" disabled={!promotionEligible}>Create code</button>
              </form>
              {discounts.length ? discounts.map(discount => (
                <article className="seller-order-row" key={discount.id}>
                  <div><strong>{discount.name || discount.code} · {discount.code} · {discountLabel(discount)}</strong><span>{discount.uses} used{discount.max_uses ? ` / ${discount.max_uses}` : ''} · {discount.starts_at ? `Starts ${new Date(discount.starts_at).toLocaleString()}` : 'Available now'}{discount.ends_at ? ` · Ends ${new Date(discount.ends_at).toLocaleString()}` : ''}</span></div>
                  <button className="seller-danger-button" onClick={() => deleteDiscount(discount)}>Delete</button>
                </article>
              )) : <p className="seller-empty">You have not created discount codes.</p>}
            </div>
          )}

          {section === 'feedback' && (
            <div className="seller-panel">
              <h3>Customer reviews and feedback</h3>
              {reviews.length ? reviews.map(review => (
                <article className="seller-review-card" key={review.id}>
                  <div><strong>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} · {review.product}</strong><span>{review.buyer} · {new Date(review.createdAt).toLocaleDateString()}</span></div>
                  {review.title && <h4>{review.title}</h4>}
                  <p>{review.body}</p>
                  {review.sellerResponse && <p className="seller-review-response"><strong>Your response:</strong> {review.sellerResponse}</p>}
                  {!review.sellerResponse && <div className="seller-review-reply"><textarea aria-label={`Reply to review by ${review.buyer}`} value={reviewResponses[review.id] || ''} onChange={event => setReviewResponses(current => ({ ...current, [review.id]: event.target.value }))} maxLength={2000} placeholder="Write a public reply" /><button className="seller-primary-button" onClick={() => respondToReview(review)}>Reply</button></div>}
                </article>
              )) : <p className="seller-empty">Customer reviews will appear after a delivered order is rated.</p>}
            </div>
          )}

          {section === 'wallet' && (
            <div className="seller-panel seller-wallet-panel">
              <CircleDollarSign size={35} />
              <h3>Seller earnings</h3>
              <strong>{formatPeso(sales)}</strong>
              <div className="seller-finance-grid">
                <span>Pending COD collection<strong>{formatPeso(dashboard?.metrics.pendingPayments)}</strong></span>
                <span>Available balance<strong>{formatPeso(dashboard?.metrics.availableBalance)}</strong></span>
                <span>Completed payouts<strong>{formatPeso(dashboard?.metrics.completedPayouts)}</strong></span>
                <span>Platform fees<strong>{formatPeso(dashboard?.metrics.platformFees)}</strong></span>
              </div>
              <p>Orders currently use cash on delivery. Payment processor, platform fees, payout transfers, and transaction statuses are not connected, so payout figures stay at zero and the values above are estimates, not withdrawable funds.</p>
              <span>Registered payout account: {application?.details?.payoutBank || 'Not available'}</span>
              <button className="seller-secondary-button" onClick={downloadReport}>Download transactions report (CSV)</button>
            </div>
          )}

          {section === 'analytics' && (
            <>
              <div className="seller-metric-grid seller-analytics-grid">
                <article><span>Daily sales</span><strong>{formatPeso(dashboard?.metrics.dailySales)}</strong><BarChart3 size={20} /></article>
                <article><span>Weekly sales</span><strong>{formatPeso(dashboard?.metrics.weeklySales)}</strong><BarChart3 size={20} /></article>
                <article><span>Monthly sales</span><strong>{formatPeso(dashboard?.metrics.currentMonthSales)}</strong><BarChart3 size={20} /></article>
                <article><span>Average order value</span><strong>{formatPeso(dashboard?.metrics.averageOrderValue)}</strong><CircleDollarSign size={20} /></article>
                <article><span>Customers</span><strong>{dashboard?.metrics.customers || 0}</strong><Store size={20} /></article>
                <article><span>Total revenue</span><strong>{formatPeso(sales)}</strong><CircleDollarSign size={20} /></article>
              </div>
              <div className="seller-panel seller-analytics-columns">
                <div>
                  <h3>Best-selling products</h3>
                  {(dashboard?.metrics.bestSellingProducts || []).length
                    ? dashboard.metrics.bestSellingProducts.map(product => <p key={product.name}>{product.name} · {product.sold} sold</p>)
                    : <p className="seller-analytics-empty">Sales data will appear here after your first order.</p>}
                </div>
                <div>
                  <h3>Least-selling products</h3>
                  {(dashboard?.metrics.leastSellingProducts || []).length
                    ? dashboard.metrics.leastSellingProducts.map(product => <p key={product.name}>{product.name} · {product.sold} sold</p>)
                    : <p className="seller-analytics-empty">There are no products to compare yet.</p>}
                </div>
              </div>
            </>
          )}

          {section === 'settings' && shopForm && (
            <form className="seller-panel seller-settings-form" onSubmit={saveShop}>
              <h3>Shop information</h3>
              <div className="seller-form-grid">
                <label>Shop name<input required value={shopForm.shopName || ''} onChange={event => setShopForm(current => ({ ...current, shopName: event.target.value }))} /></label>
                <label>Main category<select value={shopForm.category || categories[0]} onChange={event => setShopForm(current => ({ ...current, category: event.target.value }))}>{categories.map(category => <option key={category}>{category}</option>)}</select></label>
                <label>Shop phone<input required value={shopForm.shopPhone || ''} onChange={event => setShopForm(current => ({ ...current, shopPhone: event.target.value }))} /></label>
                <label>Shop email<input type="email" required value={shopForm.shopEmail || ''} onChange={event => setShopForm(current => ({ ...current, shopEmail: event.target.value }))} /></label>
                <label>Pickup address<input required value={shopForm.pickupAddress || ''} onChange={event => setShopForm(current => ({ ...current, pickupAddress: event.target.value }))} /></label>
                <label>Pickup barangay<input required value={shopForm.pickupBarangay || ''} onChange={event => setShopForm(current => ({ ...current, pickupBarangay: event.target.value }))} /></label>
                <label>Pickup city<input required value={shopForm.pickupCity || ''} onChange={event => setShopForm(current => ({ ...current, pickupCity: event.target.value }))} /></label>
                <label>Pickup province<input required value={shopForm.pickupProvince || ''} onChange={event => setShopForm(current => ({ ...current, pickupProvince: event.target.value }))} /></label>
                <label>Flat shipping fee (₱)<input type="number" min="0" max="99999" step="0.01" value={shopForm.shippingFee ?? 60} onChange={event => setShopForm(current => ({ ...current, shippingFee: event.target.value }))} /></label>
                <label>Store logo URL<input type="url" value={shopForm.logoUrl || ''} onChange={event => setShopForm(current => ({ ...current, logoUrl: event.target.value }))} /></label>
                <label>Store banner URL<input type="url" value={shopForm.bannerUrl || ''} onChange={event => setShopForm(current => ({ ...current, bannerUrl: event.target.value }))} /></label>
                <label>Payout account name<input value={shopForm.payoutAccountName || ''} onChange={event => setShopForm(current => ({ ...current, payoutAccountName: event.target.value }))} /></label>
                <label>Bank or wallet<input value={shopForm.payoutBank || ''} onChange={event => setShopForm(current => ({ ...current, payoutBank: event.target.value }))} /></label>
                <label>Account number<input value={shopForm.payoutAccountNumber || ''} onChange={event => setShopForm(current => ({ ...current, payoutAccountNumber: event.target.value }))} /></label>
              </div>
              <label className="seller-description-field">Store description<textarea rows="3" maxLength={2000} value={shopForm.description || ''} onChange={event => setShopForm(current => ({ ...current, description: event.target.value }))} /></label>
              <label className="seller-description-field">Shipping policy<textarea rows="3" maxLength={2000} value={shopForm.shippingPolicy || ''} onChange={event => setShopForm(current => ({ ...current, shippingPolicy: event.target.value }))} /></label>
              <label className="seller-description-field">Returns policy<textarea rows="3" maxLength={2000} value={shopForm.returnPolicy || ''} onChange={event => setShopForm(current => ({ ...current, returnPolicy: event.target.value }))} /></label>
              <button className="seller-primary-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save shop settings'}</button>
            </form>
          )}
        </section>
      </div>
      <Modal
        isOpen={publishReviewOpen}
        onClose={() => setPublishReviewOpen(false)}
        className="seller-product-publish-modal"
        title="Review product before publishing"
        cancelLabel="Back to edit"
        confirmLabel={saving ? 'Publishing...' : 'Confirm & publish'}
        confirmDisabled={saving}
        onConfirm={confirmPublish}
      >
        <p className="seller-product-publish-intro">
          Confirm your product details and final listing price after fees.
        </p>
        <section className="seller-product-publish-summary">
          <strong>{productForm.name}</strong>
          <span>
            {productForm.category}
            {productForm.sku ? ` · ${productForm.sku}` : ''}
          </span>
          <small>
            {formatStockQuantity(publishStock, productForm.unit)}
            {' · '}
            Critical at ≤{Number(productForm.criticalStockLevel || 0).toLocaleString('en-PH')}
          </small>
        </section>
        <section className="seller-product-publish-fees">
          <h3>Listing price breakdown</h3>
          <div className="seller-product-publish-row">
            <span>Base price</span>
            <strong>{formatPesoFixed(priceBreakdown.base)}</strong>
          </div>
          <div className="seller-product-publish-row">
            <span>Website fee (0.70%)</span>
            <strong>+{formatPesoFixed(priceBreakdown.websiteFee)}</strong>
          </div>
          <div className="seller-product-publish-row is-total">
            <span>Listing price (after fees)</span>
            <strong>{formatPesoFixed(priceBreakdown.listingPrice)}</strong>
          </div>
        </section>
        <section className="seller-product-publish-fees">
          <h3>Successful Transaction</h3>
          <div className="seller-product-publish-row">
            <span>Base price</span>
            <strong>{formatPesoFixed(priceBreakdown.listingPrice)}</strong>
          </div>
          <div className="seller-product-publish-row">
            <span>Commission fee (6.12%)</span>
            <strong>-{formatPesoFixed(priceBreakdown.commissionFee)}</strong>
          </div>
          <div className="seller-product-publish-row is-total">
            <span>Payout</span>
            <strong>{formatPesoFixed(priceBreakdown.payout)}</strong>
          </div>
        </section>
      </Modal>
      <Modal
        isOpen={Boolean(productSaveResult)}
        onClose={() => setProductSaveResult(null)}
        className="seller-product-result-modal"
        title={productSaveResult?.title || 'Product status'}
      >
        <div className={`seller-product-result-content ${productSaveResult?.status || ''}`}>
          {productSaveResult?.status === 'success'
            ? <CheckCircle2 size={26} aria-hidden="true" />
            : <AlertTriangle size={26} aria-hidden="true" />}
          <p>{productSaveResult?.message}</p>
          <button type="button" className="seller-primary-button" onClick={() => setProductSaveResult(null)}>
            {productSaveResult?.status === 'success' ? 'Done' : 'Return to form'}
          </button>
        </div>
      </Modal>
      <ConfirmationDialog
        isOpen={Boolean(pendingConfirmation)}
        onCancel={() => {
          if (!confirmingAction) setPendingConfirmation(null)
        }}
        onConfirm={confirmPendingAction}
        title={pendingConfirmation?.type === 'cancel-order' ? 'Cancel this order?' : 'Delete product?'}
        description={
          pendingConfirmation?.type === 'cancel-order'
            ? `Order ${pendingConfirmation.item.id} will be cancelled and its inventory returned to stock.`
            : `Are you sure you want to delete “${pendingConfirmation?.item.name || 'this product'}”? This action cannot be undone.`
        }
        confirmLabel={pendingConfirmation?.type === 'cancel-order' ? 'Cancel order' : 'Delete product'}
        cancelLabel={pendingConfirmation?.type === 'cancel-order' ? 'Keep order' : 'Keep product'}
        busy={confirmingAction}
      />
    </main>
  )
}
