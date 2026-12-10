import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  MapPin,
  Maximize2,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Truck,
  X,
  ZoomIn
} from 'lucide-react'
import { useCart } from '../../context/useCart'
import { requireLogin } from '../../utils/auth'
import api from '../../services/api'
import { normalizeMarketplaceProduct } from '../../utils/productImages'
import { useWishlist } from '../../context/useWishlist'
import PageLoader from '../../components/common/PageLoader'
import ConversationInbox from '../../components/messaging/ConversationInbox'
import '../../styles/buyer/buyer-product-details.css'

const formatPrice = price => `₱${Number(price).toLocaleString('en-PH', {
  minimumFractionDigits: Number(price) % 1 ? 2 : 0,
  maximumFractionDigits: 2
})}`

function RatingStars({ rating, size = 15 }) {
  return (
    <span className="product-rating-stars" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(star => (
        <Star
          key={star}
          size={size}
          fill={star <= Math.round(rating) ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}

function maskReviewerName(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)

  if (!words.length) return 'Verified buyer'

  return words
    .map(word => `${Array.from(word)[0]}${'*'.repeat(Math.max(0, Array.from(word).length - 1))}`)
    .join(' ')
}

function ProductReview({ review }) {
  const reviewer = maskReviewerName(review.buyer || review.reviewer)
  const createdAt = review.createdAt
    ? new Date(review.createdAt).toLocaleDateString('en-PH', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      })
    : ''

  return (
    <article className="product-review-card">
      <div className="product-review-avatar" aria-hidden="true">
        {reviewer.trim().charAt(0).toUpperCase()}
      </div>
      <div className="product-review-body">
        <div className="product-review-heading">
          <div>
            <strong>{reviewer}</strong>
            {createdAt && <span>{createdAt}</span>}
          </div>
          <RatingStars rating={review.rating} size={14} />
        </div>
        {review.title && <h3>{review.title}</h3>}
        <p>{review.body}</p>
        {review.sellerResponse && (
          <div className="product-review-response">
            <strong>Seller response</strong>
            <p>{review.sellerResponse}</p>
          </div>
        )}
      </div>
    </article>
  )
}

export default function ProductDetails({ productId }) {
  const { addItem, addItems } = useCart()
  const navigate = useNavigate()
  const { id } = useParams()
  const resolvedId = String(productId ?? id ?? '')
  const normalizedId = resolvedId.replace(/^seller-/, '')
  const marketplaceProductId = resolvedId.startsWith('seller-')
    ? resolvedId
    : `seller-${resolvedId}`

  const [sellerProduct, setSellerProduct] = useState(null)
  const [marketplaceProducts, setMarketplaceProducts] = useState([])
  const [productLoading, setProductLoading] = useState(true)
  const [productError, setProductError] = useState('')
  const [reviews, setReviews] = useState([])
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [reviewsError, setReviewsError] = useState('')
  const [selectedImage, setSelectedImage] = useState(0)
  const [isZoomed, setIsZoomed] = useState(false)
  const [isGalleryOpen, setIsGalleryOpen] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [cartError, setCartError] = useState('')
  const [added, setAdded] = useState(false)
  const [selectedVariations, setSelectedVariations] = useState({})
  const [variantQuantities, setVariantQuantities] = useState({})
  const [ratingFilter, setRatingFilter] = useState(0)
  const [activeInfoTab, setActiveInfoTab] = useState('description')
  const [chatOpen, setChatOpen] = useState(false)
  const [showPurchaseDock, setShowPurchaseDock] = useState(false)
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => window.matchMedia('(max-width: 900px)').matches
  )
  const inlinePurchaseActionsRef = useRef(null)
  const product = sellerProduct
  const { isWishlisted, toggleProduct } = useWishlist()
  const wishlisted = product ? isWishlisted(product.id) : false

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [resolvedId])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 900px)')
    const updateViewport = event => setIsCompactViewport(event.matches)

    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  useEffect(() => {
    const purchaseActions = inlinePurchaseActionsRef.current
    if (!purchaseActions) return undefined
    if (isCompactViewport) return undefined
    if (!window.IntersectionObserver) {
      const updateVisibility = () => {
        const bounds = purchaseActions.getBoundingClientRect()
        setShowPurchaseDock(
          bounds.bottom <= 0 ||
          bounds.top >= window.innerHeight - 88
        )
      }
      const initialFrame = window.requestAnimationFrame(updateVisibility)
      window.addEventListener('scroll', updateVisibility, { passive: true })
      window.addEventListener('resize', updateVisibility)

      return () => {
        window.cancelAnimationFrame(initialFrame)
        window.removeEventListener('scroll', updateVisibility)
        window.removeEventListener('resize', updateVisibility)
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      setShowPurchaseDock(!entry.isIntersecting)
    }, {
      rootMargin: '0px 0px -88px 0px',
      threshold: 0.1
    })

    observer.observe(purchaseActions)
    return () => observer.disconnect()
  }, [isCompactViewport, product])

  const toggleWishlist = () => {
    if (product) toggleProduct(product)
  }

  useEffect(() => {
    let active = true
    api.get('/marketplace/products')
      .then(({ data }) => {
        if (!active) return
        const normalizedProducts = data.data.map(normalizeMarketplaceProduct)
        setMarketplaceProducts(normalizedProducts)
        const foundProduct = normalizedProducts.find(item =>
          String(item.id).replace(/^seller-/, '') === normalizedId
        )
        if (!foundProduct) {
          setProductError('This product is no longer available.')
          return
        }
        setSellerProduct({
          ...foundProduct,
          details: foundProduct.details || {},
          variations: foundProduct.variations || [],
          variationCombinations: foundProduct.variationCombinations || []
        })
      })
      .catch(requestError => {
        if (active) {
          setProductError(
            requestError.response?.data?.message ||
            'We could not load this product. Please try again.'
          )
        }
      })
      .finally(() => {
        if (active) setProductLoading(false)
      })

    return () => {
      active = false
    }
  }, [normalizedId])

  const effectiveVariations = Object.fromEntries(
    (product?.variations || []).map(group => [
      group.name,
      group.options?.includes(selectedVariations[group.name])
        ? selectedVariations[group.name]
        : group.options?.[0] || ''
    ])
  )
  const images = useMemo(
    () => product?.images?.length ? product.images.slice(0, 5) : [],
    [product]
  )

  useEffect(() => {
    if (!isGalleryOpen) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = event => {
      if (event.key === 'Escape') setIsGalleryOpen(false)
      if (event.key === 'ArrowLeft') {
        setSelectedImage(index => (index - 1 + images.length) % images.length)
      }
      if (event.key === 'ArrowRight') {
        setSelectedImage(index => (index + 1) % images.length)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [images.length, isGalleryOpen])

  useEffect(() => {
    if (!product) return undefined

    let active = true
    api.get(`/marketplace/products/${encodeURIComponent(marketplaceProductId)}/reviews`)
      .then(({ data }) => {
        if (active) setReviews(data.data)
      })
      .catch(requestError => {
        if (active) {
          setReviewsError(
            requestError.response?.data?.message ||
            'Customer reviews could not be loaded.'
          )
        }
      })
      .finally(() => {
        if (active) setReviewsLoading(false)
      })

    return () => {
      active = false
    }
  }, [marketplaceProductId, product])

  const variationCombination = useMemo(() => (
    product?.variationCombinations?.find(combination =>
      (combination.options || []).every(
        option => effectiveVariations[option.name] === option.value
      )
    )
  ), [product, effectiveVariations])

  const variationGroups = product?.variations || []
  const quantityVariation = variationGroups.at(-1)
  const selectableVariations = variationGroups.slice(0, -1)
  const variantRows = useMemo(() => {
    if (!quantityVariation) return []

    return (quantityVariation.options || []).map(value => {
      const options = [
        ...selectableVariations.map(group => ({
          name: group.name,
          value: effectiveVariations[group.name]
        })),
        { name: quantityVariation.name, value }
      ]
      const combination = product.variationCombinations?.find(candidate =>
        options.length === (candidate.options || []).length &&
        options.every(option => candidate.options.some(candidateOption =>
          candidateOption.name === option.name &&
          candidateOption.value === option.value
        ))
      )
      const key = JSON.stringify(options)

      return {
        key,
        options,
        combination,
        quantity: variantQuantities[key] || 0,
        stock: Number(combination?.stock || 0),
        price: Number(combination?.price ?? product.price ?? 0),
        image: images[combination?.imageIndex ?? selectedImage] || images[0]
      }
    })
  }, [
    effectiveVariations,
    images,
    product,
    quantityVariation,
    selectableVariations,
    selectedImage,
    variantQuantities
  ])

  const selectedStock = variationCombination?.stock ?? product?.stock ?? 0
  const selectedPrice = Number(variationCombination?.price ?? product?.price ?? 0)
  const originalPrice = Number(
    variationCombination?.originalPrice ??
    product?.originalPrice ??
    product?.compareAtPrice ??
    0
  )
  const variantUnitCount = variantRows.reduce((total, row) => total + row.quantity, 0)
  const variantSubtotal = variantRows.reduce((total, row) => total + row.quantity * row.price, 0)
  const variantPriceRange = variantRows.length
    ? [
        Math.min(...variantRows.map(row => row.price)),
        Math.max(...variantRows.map(row => row.price))
      ]
    : [selectedPrice, selectedPrice]
  const minimumOrder = Math.max(1, Number(product?.details?.minimumOrder || 1))
  const purchaseSubtotal = quantityVariation
    ? variantSubtotal
    : selectedPrice * quantity
  const averageRating = reviews.length
    ? reviews.reduce((total, review) => total + Number(review.rating), 0) / reviews.length
    : Number(product?.rating || 0)
  const reviewCounts = useMemo(() => (
    Object.fromEntries([5, 4, 3, 2, 1].map(rating => [
      rating,
      reviews.filter(review => Number(review.rating) === rating).length
    ]))
  ), [reviews])
  const visibleReviews = ratingFilter
    ? reviews.filter(review => Number(review.rating) === ratingFilter)
    : reviews
  const relatedProducts = useMemo(() => {
    return marketplaceProducts
      .filter(item => String(item.id).replace(/^seller-/, '') !== normalizedId)
      .sort((left, right) =>
        Number(right.category === product?.category) -
        Number(left.category === product?.category)
      )
      .slice(0, 5)
  }, [marketplaceProducts, normalizedId, product?.category])

  const setVariation = (name, value) => {
    setSelectedVariations(current => ({ ...current, [name]: value }))
    setAdded(false)
  }

  const handlePurchase = ({ goToCheckout = false } = {}) => {
    setCartError('')
    if (!requireLogin(navigate, `/buyer/products/${resolvedId}`)) return

    try {
      let checkoutCartKeys = []
      if (quantityVariation) {
        if (variantUnitCount < minimumOrder) {
          setCartError(`Choose at least ${minimumOrder} ${product.unit} in total.`)
          return
        }

        const selectedRows = variantRows.filter(row => row.quantity > 0)
        const invalidRow = selectedRows.find(row => !row.combination || row.quantity > row.stock)
        if (invalidRow) {
          setCartError('One or more selected variations are no longer available.')
          return
        }

        const entries = selectedRows.map(row => ({
          product: {
            ...product,
            price: row.price,
            stock: row.stock,
            productStock: product.stock,
            selectedVariations: row.options,
            variantSku: row.combination.sku,
            variationImageIndex: row.combination.imageIndex
          },
          quantity: row.quantity
        }))
        checkoutCartKeys = entries.map(({ product: cartProduct }) => (
          `${cartProduct.id}:${JSON.stringify(cartProduct.selectedVariations || [])}`
        ))
        const wasAdded = addItems(entries, { showNotice: !goToCheckout })
        if (!wasAdded) {
          setCartError('Sign in before adding this product to your cart.')
          return
        }
      } else {
        const maximumOrder = Math.min(
          selectedStock,
          Number(product.details?.maximumOrder || selectedStock)
        )
        if (quantity < minimumOrder) {
          setCartError(`Choose at least ${minimumOrder} ${product.unit}.`)
          return
        }
        if (quantity > maximumOrder) {
          setCartError(`The maximum order for this product is ${maximumOrder}.`)
          return
        }

        const cartProduct = {
          ...product,
          stock: selectedStock,
          selectedVariations: Object.entries(effectiveVariations)
            .filter(([, value]) => value)
            .map(([name, value]) => ({ name, value })),
          variantSku: variationCombination?.sku
        }
        checkoutCartKeys = [
          `${cartProduct.id}:${JSON.stringify(cartProduct.selectedVariations || [])}`
        ]
        const wasAdded = addItem(cartProduct, quantity, { showNotice: !goToCheckout })
        if (!wasAdded) {
          setCartError('Sign in before adding this product to your cart.')
          return
        }
      }
      setAdded(true)
      if (goToCheckout) {
        navigate('/buyer/cart', {
          state: {
            checkoutDetailsOpen: true,
            openCheckoutForm: true,
            selectedCartKeys: checkoutCartKeys
          }
        })
      }
    } catch (error) {
      setCartError(error.message || 'This product could not be added to your cart.')
    }
  }

  const handleMessageSeller = () => {
    const messagesPath = `/buyer/messages?seller=${encodeURIComponent(product.sellerId)}&shop=${encodeURIComponent(product.seller || '')}`
    if (!requireLogin(navigate, messagesPath)) return
    setChatOpen(true)
  }

  if (productLoading) {
    return <PageLoader label="Loading product details" />
  }

  if (!product) {
    return (
      <div className="buyer-product-state buyer-product-not-found" role="alert">
        <h1>Product not found</h1>
        <p>{productError || 'This product may have been removed or does not exist.'}</p>
        <Link to="/buyer/products">Browse all products</Link>
      </div>
    )
  }

  const details = product.details || {}
  const specifications = [
    ['Category', product.category],
    ['Unit', product.unit],
    ['SKU', variationCombination?.sku || product.sku],
    ['Brand', details.brand],
    ['Origin', details.originBarangay],
    ['Weight', details.weight ? `${details.weight} ${details.weightUnit || ''}`.trim() : ''],
    ['Packaging', details.packagingType],
    ['Producer', details.producerName],
    ['Production method', details.productionMethod],
    ['Minimum order', details.minimumOrder ? `${details.minimumOrder} ${product.unit}` : '']
  ].filter(([, value]) => value)

  return (
    <div className="buyer-product-details-page">
      <nav className="product-breadcrumbs" aria-label="Breadcrumb">
        <Link to="/buyer/products">Shop All</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/buyer/products?category=${encodeURIComponent(product.category || '')}`}>
          {product.category || 'Products'}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <section className="product-main-layout" aria-label="Product details">
        <div className="product-gallery">
          <div className="product-thumbnails" aria-label="Product images">
            {images.map((image, index) => (
              <button
                key={`${image}-${index}`}
                type="button"
                className={`product-thumbnail ${selectedImage === index ? 'is-selected' : ''}`}
                onClick={() => {
                  setSelectedImage(index)
                  setIsZoomed(false)
                }}
                aria-label={`Show product image ${index + 1}`}
                aria-pressed={selectedImage === index}
              >
                <img
                  src={image}
                  alt=""
                  data-fallback-src={product.fallbackImage}
                />
              </button>
            ))}
          </div>
          <div className="product-gallery-stage">
            <button
              type="button"
              className={`product-main-image ${isZoomed ? 'is-zoomed' : ''}`}
              onClick={() => setIsZoomed(value => !value)}
              aria-label={isZoomed ? 'Zoom out of product image' : 'Zoom in on product image'}
            >
              {images[selectedImage] && (
                <img
                  src={images[selectedImage]}
                  alt={product.name}
                  data-fallback-src={product.fallbackImage}
                />
              )}
              <span className="product-image-zoom-hint">
                <ZoomIn size={15} />
                {isZoomed ? 'Click to zoom out' : 'Click to zoom'}
              </span>
            </button>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  className="product-gallery-arrow product-gallery-previous"
                  onClick={() => {
                    setSelectedImage(index => (index - 1 + images.length) % images.length)
                    setIsZoomed(false)
                  }}
                  aria-label="Previous product image"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  className="product-gallery-arrow product-gallery-next"
                  onClick={() => {
                    setSelectedImage(index => (index + 1) % images.length)
                    setIsZoomed(false)
                  }}
                  aria-label="Next product image"
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}
            {images.length > 0 && (
              <button
                type="button"
                className="product-gallery-expand"
                onClick={() => setIsGalleryOpen(true)}
                aria-label="Open full-screen product image"
              >
                <Maximize2 size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="product-purchase-panel">
          <div className="product-eyebrow">{product.category}</div>
          <h1>{product.name}</h1>

          <button
            type="button"
            className="product-rating-summary"
            onClick={() => {
              setActiveInfoTab('reviews')
              document.getElementById('customer-reviews')?.scrollIntoView({
                behavior: 'smooth',
                block: 'start'
              })
            }}
          >
            <RatingStars rating={averageRating} />
            <strong>{averageRating ? averageRating.toFixed(1) : 'New'}</strong>
            <span>({reviews.length} reviews)</span>
            {selectedStock > 0 && <span className="product-rating-stock">{selectedStock} available</span>}
          </button>

          <div className="product-price-block">
            <strong>
              {quantityVariation && variantPriceRange[0] !== variantPriceRange[1]
                ? `${formatPrice(variantPriceRange[0])}–${formatPrice(variantPriceRange[1])}`
                : formatPrice(quantityVariation ? variantPriceRange[0] : selectedPrice)}
            </strong>
            {!quantityVariation && originalPrice > selectedPrice && (
              <del>{formatPrice(originalPrice)}</del>
            )}
            <span>{product.unit}</span>
          </div>

          {selectableVariations.map(group => (
            <fieldset className="product-variation" key={group.name}>
              <legend>
                {group.name}
                <strong>{effectiveVariations[group.name]}</strong>
              </legend>
              <div className="product-variation-options">
                {group.options?.map(option => (
                  <button
                    key={option}
                    type="button"
                    className={effectiveVariations[group.name] === option ? 'is-selected' : ''}
                    onClick={() => setVariation(group.name, option)}
                    aria-pressed={effectiveVariations[group.name] === option}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}

          {quantityVariation ? (
            <section className="product-variant-quantity-list">
              <div className="product-variant-list-heading">
                <h2>{quantityVariation.name}</h2>
                <span>Choose quantities for each option</span>
              </div>
              {variantRows.map(row => (
                <div className="product-variant-quantity-row" key={row.key}>
                  <img
                    src={row.image || product.fallbackImage}
                    alt=""
                    data-fallback-src={product.fallbackImage}
                    className="product-variant-image"
                  />
                  <div className="product-variant-description">
                    <strong>{row.options.at(-1)?.value}</strong>
                    <span>{row.stock > 0 ? `${row.stock} available` : 'Out of stock'}</span>
                    <b>{formatPrice(row.price)}</b>
                  </div>
                  <div className="product-quantity-control product-variant-quantity-control">
                    <button
                      type="button"
                      aria-label={`Decrease ${row.options.at(-1)?.value} quantity`}
                      onClick={() => setVariantQuantities(current => ({
                        ...current,
                        [row.key]: Math.max(0, (current[row.key] || 0) - 1)
                      }))}
                      disabled={row.quantity <= 0}
                    >
                      <Minus size={14} />
                    </button>
                    <output aria-live="polite">{row.quantity}</output>
                    <button
                      type="button"
                      aria-label={`Increase ${row.options.at(-1)?.value} quantity`}
                      onClick={() => {
                        setVariantQuantities(current => ({
                          ...current,
                          [row.key]: Math.min(row.stock, (current[row.key] || 0) + 1)
                        }))
                        setAdded(false)
                      }}
                      disabled={row.quantity >= row.stock}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <strong className="product-variant-line-total">
                    {formatPrice(row.quantity * row.price)}
                  </strong>
                </div>
              ))}
              <div className="product-variant-summary">
                <span>
                  Total quantity
                  {minimumOrder > 1 && <small>Minimum order: {minimumOrder} {product.unit}</small>}
                </span>
                <strong>{variantUnitCount} {product.unit}</strong>
              </div>
            </section>
          ) : (
            <>
              <div className="product-stock-line">
                <span className={selectedStock > 0 ? 'is-in-stock' : 'is-out-of-stock'}>
                  {selectedStock > 0 ? 'In stock' : 'Out of stock'}
                </span>
                {selectedStock > 0 && <span>{selectedStock} available</span>}
              </div>
              <div className="product-quantity-row">
                <span>Quantity</span>
                <div className="product-quantity-control">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity(value => Math.max(1, value - 1))}
                    disabled={quantity <= 1}
                  >
                    <Minus size={15} />
                  </button>
                  <output aria-live="polite">{quantity}</output>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQuantity(value => Math.min(selectedStock, value + 1))}
                    disabled={quantity >= selectedStock}
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="product-inline-purchase-actions" ref={inlinePurchaseActionsRef}>
            <button
              type="button"
              className="product-add-to-cart"
              onClick={() => handlePurchase()}
              disabled={quantityVariation ? variantUnitCount < 1 : selectedStock < 1}
            >
              <ShoppingCart size={17} />
              {added ? 'Added to Cart' : 'Add to Cart'}
            </button>
            <button
              type="button"
              className="product-buy-now"
              onClick={() => handlePurchase({ goToCheckout: true })}
              disabled={quantityVariation ? variantUnitCount < 1 : selectedStock < 1}
            >
              Buy Now
            </button>
            {cartError && !showPurchaseDock && (
              <p className="product-cart-error" role="alert">{cartError}</p>
            )}
          </div>

          <div className="product-seller">
            <span className="product-seller-icon"><Store size={20} /></span>
            <span className="product-seller-info">
              <small>Sold by</small>
              <strong>
                {product.seller || 'Tuklas local seller'}
                <Check size={13} aria-label="Marketplace seller" />
              </strong>
              <small><MapPin size={12} />{product.location || 'Sta. Maria, Bulacan'}</small>
            </span>
            <span className="product-seller-actions">
              {product.sellerId && (
                <button
                  type="button"
                  className="product-message-seller"
                  onClick={handleMessageSeller}
                >
                  <MessageCircle size={14} />
                  Chat Now
                </button>
              )}
              {product.seller && (
                <Link
                  className="product-visit-store"
                  to={`/buyer/store/${encodeURIComponent(product.sellerId)}`}
                >
                  Visit Store
                </Link>
              )}
            </span>
          </div>
        </div>
      </section>

      <section className="product-information-layout" id="customer-reviews" aria-label="More about this product">
        <div className="product-information-main">
          <div className="product-information-tabs">
            <div className="product-information-tab-list" role="tablist" aria-label="Product information">
              <button
                type="button"
                id="product-description-tab"
                role="tab"
                aria-selected={activeInfoTab === 'description'}
                aria-controls="product-information-panel"
                className={activeInfoTab === 'description' ? 'is-active' : ''}
                onClick={() => setActiveInfoTab('description')}
              >
                Description
              </button>
              <button
                type="button"
                id="product-reviews-tab"
                role="tab"
                aria-selected={activeInfoTab === 'reviews'}
                aria-controls="product-information-panel"
                className={activeInfoTab === 'reviews' ? 'is-active' : ''}
                onClick={() => setActiveInfoTab('reviews')}
              >
                Reviews ({reviews.length})
              </button>
            </div>
            <button
              type="button"
              className={`product-wishlist product-tabs-wishlist ${wishlisted ? 'is-active' : ''}`}
              onClick={toggleWishlist}
              aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              aria-pressed={wishlisted}
            >
              <Heart size={17} fill={wishlisted ? 'currentColor' : 'none'} />
            </button>
          </div>

          <div
            id="product-information-panel"
            className="product-information-panel"
            role="tabpanel"
            aria-labelledby={activeInfoTab === 'description' ? 'product-description-tab' : 'product-reviews-tab'}
          >
            {activeInfoTab === 'description' ? (
              <article className="product-info-card product-description-card">
                <h2>Product description</h2>
                <p>{product.description || 'The seller has not added a product description yet.'}</p>
                {details.productStory && <p>{details.productStory}</p>}
                <div className="product-description-highlights">
                  {(details.originBarangay || details.producerName || product.location) && (
                    <article>
                      <h3>
                        {details.originBarangay || details.producerName
                          ? 'Product origin'
                          : 'Seller location'}
                      </h3>
                      <p>
                        {[details.originBarangay, details.producerName, product.location]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </article>
                  )}
                  {(details.productionMethod || details.packagingType || details.shelfLife) && (
                    <article>
                      <h3>Product details</h3>
                      <p>
                        {[details.productionMethod, details.packagingType, details.shelfLife]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </article>
                  )}
                </div>
                {specifications.length > 0 && (
                  <dl className="product-specifications">
                    {specifications.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </article>
            ) : (
              <section className="product-info-card product-reviews-section">
          <div className="product-reviews-header">
            <div>
              <span className="product-section-eyebrow">From the community</span>
              <h2>Customer reviews</h2>
            </div>
            <div className="product-reviews-average">
              <strong>{averageRating ? averageRating.toFixed(1) : '—'}</strong>
              <RatingStars rating={averageRating} />
              <span>{reviews.length} verified {reviews.length === 1 ? 'review' : 'reviews'}</span>
            </div>
          </div>

          {reviewsLoading && <p className="product-review-message" role="status">Loading reviews…</p>}
          {reviewsError && <p className="product-review-message is-error" role="alert">{reviewsError}</p>}

          {!reviewsLoading && !reviewsError && (
            <div className="product-reviews-layout">
              <div className="product-rating-filters" aria-label="Filter reviews by rating">
                <button
                  type="button"
                  className={ratingFilter === 0 ? 'is-active' : ''}
                  onClick={() => setRatingFilter(0)}
                  aria-pressed={ratingFilter === 0}
                >
                  All reviews <span>{reviews.length}</span>
                </button>
                {[5, 4, 3, 2, 1].map(rating => (
                  <button
                    type="button"
                    key={rating}
                    className={ratingFilter === rating ? 'is-active' : ''}
                    onClick={() => setRatingFilter(rating)}
                    aria-pressed={ratingFilter === rating}
                  >
                    <span>{rating} <Star size={13} fill="currentColor" /></span>
                    <span>{reviewCounts[rating]}</span>
                  </button>
                ))}
              </div>

              <div className="product-review-list">
                {visibleReviews.length ? visibleReviews.map(review => (
                  <ProductReview key={review.id} review={review} />
                )) : (
                  <p className="product-review-empty">
                    {reviews.length
                      ? `There are no ${ratingFilter}-star reviews yet.`
                      : 'No customer reviews yet. Be the first to share your experience after your order is delivered.'}
                  </p>
                )}
              </div>
            </div>
          )}
              </section>
            )}
          </div>
        </div>

        <aside className="product-delivery-card" aria-label="Delivery timeline and seller information">
          <h2><Truck size={17} /> Delivery Timeline</h2>
          <div className="product-delivery-item">
            <MapPin size={15} />
            <span><strong>Shipping from</strong>{product.location || 'Seller location not provided'}</span>
          </div>
          <div className="product-delivery-item">
            <Truck size={15} />
            <span>
              <strong>Delivery estimate</strong>
              {details.shippingNotes || product.storefront?.shippingPolicy || 'Shipping options and estimated delivery are shown at checkout.'}
            </span>
          </div>
          <div className="product-delivery-item">
            <RotateCcw size={15} />
            <span>
              <strong>Returns &amp; refunds</strong>
              {product.storefront?.returnPolicy || 'Contact the seller if there is an issue with your order.'}
            </span>
          </div>
          <div className="product-delivery-assurance">
            <ShieldCheck size={16} />
            Product details are provided by the seller.
          </div>
        </aside>
      </section>

      {relatedProducts.length > 0 && (
        <section className="product-related-section">
          <div className="product-related-heading">
            <div>
              <span className="product-section-eyebrow">Made for you</span>
              <h2>You may also like</h2>
            </div>
            <Link to="/buyer/products">Shop all <ArrowRight size={15} /></Link>
          </div>
          <div className="product-related-grid">
            {relatedProducts.map(related => (
              <Link
                className="product-related-card"
                key={related.id}
                to={`/buyer/products/${related.id}`}
              >
                <img
                  src={related.images?.[0]}
                  alt={related.name}
                  data-fallback-src={related.fallbackImage}
                />
                <span>{related.category}</span>
                <strong>{related.name}</strong>
                <span className="product-related-price">{formatPrice(related.price)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {chatOpen && (
        <div
          className="product-chat-popup"
          role="dialog"
          aria-modal="false"
          aria-label={`Chat with ${product.seller || 'seller'}`}
        >
          <ConversationInbox
            mode="buyer"
            initialSellerId={String(product.sellerId)}
            initialSellerName={product.seller || ''}
            compact
            onClose={() => setChatOpen(false)}
          />
        </div>
      )}

      <div
        className={`product-purchase-dock ${showPurchaseDock || isCompactViewport ? 'is-visible' : ''}`}
        aria-hidden={!(showPurchaseDock || isCompactViewport)}
      >
        <div className="product-purchase-dock-summary" aria-live="polite">
          <span className="product-purchase-dock-label">Total price</span>
          <strong className="product-purchase-dock-value">{formatPrice(purchaseSubtotal)}</strong>
        </div>
        <div className="product-purchase-dock-actions">
          <button
            type="button"
            className="product-add-to-cart"
            onClick={() => handlePurchase()}
            disabled={quantityVariation ? variantUnitCount < 1 : selectedStock < 1}
            tabIndex={showPurchaseDock || isCompactViewport ? 0 : -1}
          >
            <ShoppingCart size={17} />
            {added ? 'Added to Cart' : 'Add to Cart'}
          </button>
          <button
            type="button"
            className="product-buy-now"
            onClick={() => handlePurchase({ goToCheckout: true })}
            disabled={quantityVariation ? variantUnitCount < 1 : selectedStock < 1}
            tabIndex={showPurchaseDock || isCompactViewport ? 0 : -1}
          >
            Buy Now
          </button>
        </div>
        {(showPurchaseDock || isCompactViewport) && cartError && (
          <p className="product-purchase-dock-error" role="alert">{cartError}</p>
        )}
      </div>

      {isGalleryOpen && (
        <div
          className="product-image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Product image preview"
          onClick={event => {
            if (event.target === event.currentTarget) setIsGalleryOpen(false)
          }}
        >
          <button
            type="button"
            className="product-lightbox-close"
            onClick={() => setIsGalleryOpen(false)}
            aria-label="Close image preview"
          >
            <X size={22} />
          </button>
          {images.length > 1 && (
            <button
              type="button"
              className="product-lightbox-arrow product-lightbox-previous"
              onClick={() => setSelectedImage(index => (index - 1 + images.length) % images.length)}
              aria-label="Previous product image"
            >
              <ChevronLeft size={26} />
            </button>
          )}
          <img
            className="product-lightbox-image"
            src={images[selectedImage]}
            alt={product.name}
            data-fallback-src={product.fallbackImage}
          />
          {images.length > 1 && (
            <button
              type="button"
              className="product-lightbox-arrow product-lightbox-next"
              onClick={() => setSelectedImage(index => (index + 1) % images.length)}
              aria-label="Next product image"
            >
              <ChevronRight size={26} />
            </button>
          )}
          <span className="product-lightbox-count">
            {selectedImage + 1} / {images.length}
          </span>
        </div>
      )}
    </div>
  )
}
