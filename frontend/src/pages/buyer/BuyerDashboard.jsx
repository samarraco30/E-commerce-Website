import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  ShoppingCart,
  Heart,
  Star,
  Sprout,
  Utensils,
  Package,
  Palette,
  Drumstick,
  Gift,
  MapPin,
  X,
  ChevronLeft,
  ChevronRight
} from 'lucide-react'
import { useCart } from '../../context/useCart'
import { requireLogin } from '../../utils/auth'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import EmptyState from '../../components/common/EmptyState'
import Alert from '../../components/common/Alert'
import { normalizeMarketplaceProduct } from '../../utils/productImages'
import { useWishlist } from '../../context/useWishlist'
import '../../styles/buyer/buyer-dashboard.css'

const categories = [
  { name: 'Agricultural Products', icon: Sprout },
  { name: 'Food & Beverages', icon: Utensils },
  { name: 'Local Delicacies', icon: Package },
  { name: 'Handicrafts', icon: Palette },
  { name: 'Poultry & Chicken', icon: Drumstick },
  { name: 'Pasalubong', icon: Gift }
]

const heroSlides = [
  {
    eyebrow: 'FROM STA. MARIA, BULACAN',
    title: 'Discover the best of Sta. Maria.',
    description:
      'Explore locally produced products, discover unique finds, and support the hardworking entrepreneurs of our community.',
    image: '/images/landing-farm.jpg',
    label: 'Explore local products',
    link: '#buyer-products'
  },
  {
    eyebrow: 'SUPPORT LOCAL ENTREPRENEURS',
    title: 'Every local product has a story.',
    description:
      'Meet the people behind the products and discover the creativity, passion, and hard work of local businesses.',
    image: '/images/landing-local-business.jpg',
    label: 'Meet our local sellers',
    link: '#buyer-sellers'
  },
  {
    eyebrow: 'FRESH FINDS, LOCAL FLAVORS',
    title: 'Bring local goodness closer to home.',
    description:
      'From agricultural products to local delicacies, find something special from the community.',
    image: '/images/landing-fresh-produce.jpg',
    label: 'Discover the marketplace',
    link: '#buyer-categories'
  }
]
const HERO_FALLBACK_IMAGE = '/images/landing-farm.jpg'
const MAX_SECTION_PRODUCTS = categories.length

function DashboardProductCard({
  product,
  isWishlisted,
  onOpen,
  onToggleWishlist,
  onAddToCart,
  formatPrice
}) {
  const filledStars = Math.round(Number(product.rating) || 0)
  const reviewCount = Number(product.reviews) || 0

  return (
    <article
      className="buyer-product-card buyer-clickable-product"
      onClick={event => {
        if (
          event.target instanceof Element &&
          event.target.closest('button, a')
        ) return
        onOpen(product)
      }}
      onKeyDown={event => {
        if (
          event.target instanceof Element &&
          event.target.closest('button, a')
        ) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(product)
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`View ${product.name}`}
    >
      <div className="buyer-product-image">
        <img
          src={product.image}
          alt={product.name}
          data-fallback-src={product.fallbackImage}
        />

        <button
          type="button"
          className={`buyer-wishlist-button ${isWishlisted ? 'liked' : ''}`}
          onClick={event => {
            event.stopPropagation()
            onToggleWishlist(product)
          }}
          aria-label={
            isWishlisted
              ? `Remove ${product.name} from wishlist`
              : `Add ${product.name} to wishlist`
          }
          aria-pressed={isWishlisted}
        >
          <Heart
            size={16}
            fill={isWishlisted ? 'currentColor' : 'none'}
          />
        </button>
      </div>

      <div className="buyer-product-info">
        <span className="buyer-product-category">
          {product.category}
        </span>

        <h3>{product.name}</h3>

        <p className="buyer-product-seller">
          {product.seller}
        </p>

        <div className="buyer-product-rating" aria-label={`Rated ${Number(product.rating || 0).toFixed(1)} out of 5, ${reviewCount} reviews`}>
          <span className="buyer-rating-stars" aria-hidden="true">
            {[0, 1, 2, 3, 4].map(index => (
              <Star
                key={index}
                size={12}
                className={index < filledStars ? 'filled' : 'muted'}
                fill="currentColor"
              />
            ))}
          </span>
          <span className="buyer-rating-count">({reviewCount})</span>
        </div>

        <div className="buyer-product-bottom">
          <div>
            <strong>{formatPrice(product.price)}</strong>
            <small>{product.unit}</small>
          </div>

          <button
            type="button"
            className="buyer-add-cart"
            onClick={event => onAddToCart(event, product)}
            aria-label={`Add ${product.name} to cart`}
            title={`Add ${product.name} to cart`}
          >
            <ShoppingCart size={16} />
          </button>
        </div>
      </div>
    </article>
  )
}

function ProductGridSkeleton() {
  return (
    <div className="skeleton-grid buyer-skeleton-grid" aria-label="Loading products">
      {[...Array(MAX_SECTION_PRODUCTS)].map((_, index) => (
        <div key={index} className="skeleton-card">
          <div className="skeleton-image" />
          <div className="skeleton-text title" />
          <div className="skeleton-text body" />
          <div className="skeleton-text body" style={{ width: '55%' }} />
        </div>
      ))}
    </div>
  )
}

export default function BuyerDashboard({ searchTerm = '', isSeller = false, sellerStatusKnown = true }) {
  const { addItem } = useCart()
  const { error: toastError } = useToast()
  const navigate = useNavigate()
  const prefersReducedMotion = useReducedMotion()
  const [selectedCategory, setSelectedCategory] = useState('All')
  const { productIds: wishlist, toggleProduct } = useWishlist()
  const [currentSlide, setCurrentSlide] = useState(0)
  const featuredProductsRef = useRef(null)
  const localFavoritesRef = useRef(null)
  const newArrivalsRef = useRef(null)
  const [sellerProducts, setSellerProducts] = useState([])
  const [sellerProductsError, setSellerProductsError] = useState('')
  const [sellerProductsLoading, setSellerProductsLoading] = useState(true)

  useEffect(() => {
    if (prefersReducedMotion) return undefined

    const interval = window.setInterval(() => {
      setCurrentSlide(previous => (previous + 1) % heroSlides.length)
    }, 3000)

    return () => window.clearInterval(interval)
  }, [prefersReducedMotion])

  useEffect(() => {
    let active = true

    api.get('/marketplace/products')
      .then(({ data }) => {
        if (!active) return
        setSellerProducts(data.data.map(normalizeMarketplaceProduct))
      })
      .catch(requestError => {
        if (active) {
          const message =
            requestError.response?.data?.message ||
            'Seller listings could not be loaded. Please refresh to try again.'
          setSellerProductsError(message)
          toastError('Unable to load listings', message)
        }
      })
      .finally(() => {
        if (active) setSellerProductsLoading(false)
      })

    return () => {
      active = false
    }
  }, [toastError])

  const searchFilteredProducts = useMemo(() => {
    const search = searchTerm.trim().toLowerCase()
    if (!search) return sellerProducts

    return sellerProducts.filter(product =>
      `${product.name} ${product.category} ${product.seller} ${product.tag}`
        .toLowerCase()
        .includes(search)
    )
  }, [sellerProducts, searchTerm])

  const filteredProducts = useMemo(() => {
    return searchFilteredProducts.filter(product =>
      selectedCategory === 'All' || product.category === selectedCategory
    )
  }, [searchFilteredProducts, selectedCategory])

  const featuredProducts = useMemo(
    () => categories.flatMap(category => {
      const product = filteredProducts.find(item => item.category === category.name)
      return product ? [product] : []
    }),
    [filteredProducts]
  )

  const localFavorites = useMemo(() => {
    return [...searchFilteredProducts]
      .sort(
        (a, b) =>
          (Number(b.rating) || 0) - (Number(a.rating) || 0) ||
          (Number(b.reviews) || 0) - (Number(a.reviews) || 0) ||
          (Number(b.sold) || 0) - (Number(a.sold) || 0)
      )
      .slice(0, MAX_SECTION_PRODUCTS)
  }, [searchFilteredProducts])

  const newArrivals = useMemo(
    () => searchFilteredProducts.slice(0, MAX_SECTION_PRODUCTS),
    [searchFilteredProducts]
  )

  const formatPrice = price =>
    `₱${Number(price).toLocaleString('en-PH')}`

  const openProduct = product => navigate(`/buyer/products/${product.id}`)

  const addProductToCart = (event, product) => {
    event.stopPropagation()
    if (!requireLogin(navigate, `/buyer/products/${product.id}`)) return
    addItem(product)
  }

  const scrollProductCarousel = (carouselRef, direction) => {
    const carousel = carouselRef.current
    if (!carousel) return

    carousel.scrollBy({
      left: carousel.clientWidth * direction,
      behavior: 'smooth'
    })
  }

  const renderProductGrid = (items, className = '') => (
    <div className={`buyer-product-grid ${className}`.trim()}>
      {items.map(product => (
        <DashboardProductCard
          key={product.id}
          product={product}
          isWishlisted={wishlist.includes(product.id)}
          onOpen={openProduct}
          onToggleWishlist={toggleProduct}
          onAddToCart={addProductToCart}
          formatPrice={formatPrice}
        />
      ))}
    </div>
  )

  return (
    <div className="buyer-dashboard">

      {/* HERO BANNER */}
      <section className="buyer-hero" aria-label="Marketplace highlights">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentSlide}
            className="buyer-hero-slide"
            style={{
              backgroundImage: `linear-gradient(90deg, rgba(4, 12, 35, 0.88) 0%, rgba(4, 12, 35, 0.65) 48%, rgba(4, 12, 35, 0.12) 100%), url("${heroSlides[currentSlide].image}"), url("${HERO_FALLBACK_IMAGE}")`
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.8 }}
            aria-hidden="true"
          />
        </AnimatePresence>

        <div className="buyer-hero-content">
          <span className="buyer-hero-label">
            <MapPin size={15} />
            {heroSlides[currentSlide].eyebrow}
          </span>

          <AnimatePresence mode="wait">
            <motion.div
              key={`hero-content-${currentSlide}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.35 }}
            >
              <h1>{heroSlides[currentSlide].title}</h1>
              <p>{heroSlides[currentSlide].description}</p>
              <a
                href={heroSlides[currentSlide].link}
                className="btn btn-accent buyer-hero-cta"
              >
                {heroSlides[currentSlide].label}
                <ArrowRight size={17} />
              </a>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="buyer-hero-indicators" aria-hidden="true">
          {heroSlides.map((slide, index) => (
            <span
              key={slide.eyebrow}
              className={index === currentSlide ? 'active' : ''}
            />
          ))}
        </div>
      </section>

      {/* CATALOG BAND: CATEGORIES, FEATURED PRODUCTS, LOCAL FAVORITES */}
      <div className="buyer-home-catalog">
        {/* CATEGORY SECTION */}
        <section className="buyer-section" id="buyer-categories">
          <div className="buyer-section-heading">
            <div>
              <span className="buyer-eyebrow">EXPLORE THE MARKETPLACE</span>
              <h2>Shop by Category</h2>
              <p>Find something you love from local businesses.</p>
            </div>
          </div>

          <div className="buyer-category-grid">
            {categories.map(category => {
              const Icon = category.icon
              const isSelected = selectedCategory === category.name

              return (
                <button
                  type="button"
                  key={category.name}
                  className={`buyer-category-card ${isSelected ? 'selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedCategory(prev =>
                      prev === category.name ? 'All' : category.name
                    )

                    document.getElementById('buyer-products')?.scrollIntoView({
                      behavior: 'smooth'
                    })
                  }}
                >
                  <span className="buyer-category-icon">
                    <Icon size={24} strokeWidth={1.8} />
                  </span>

                  <strong>{category.name}</strong>
                </button>
              )
            })}
          </div>
        </section>

        {/* FEATURED PRODUCTS */}
        <section className="buyer-section buyer-products-section" id="buyer-products">
          <div className="buyer-section-heading">
            <div className="buyer-product-section-heading-copy">
              <span className="buyer-eyebrow">DISCOVER LOCAL FINDS</span>
              <h2>Featured Products</h2>
              <div className="buyer-section-description-row">
                <p>Explore locally crafted quality goods from Sta. Maria, Bulacan.</p>
                <Link to="/buyer/products" className="buyer-section-link">
                  View more <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </div>

            {selectedCategory !== 'All' && (
              <button
                type="button"
                className="buyer-active-category-chip"
                onClick={() => setSelectedCategory('All')}
              >
                {selectedCategory}
                <X size={14} />
              </button>
            )}
          </div>

          {sellerProductsLoading ? (
            <ProductGridSkeleton />
          ) : sellerProductsError ? (
            <Alert type="error" title="Unable to load listings">
              {sellerProductsError}
            </Alert>
          ) : featuredProducts.length > 0 ? (
            <div className="buyer-product-carousel-shell">
              <button
                type="button"
                aria-label="Previous featured products"
                onClick={() => scrollProductCarousel(featuredProductsRef, -1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <div className="buyer-product-carousel" ref={featuredProductsRef}>
                {renderProductGrid(featuredProducts, 'buyer-product-carousel-track')}
              </div>
              <button
                type="button"
                aria-label="Next featured products"
                onClick={() => scrollProductCarousel(featuredProductsRef, 1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <EmptyState
              kind="products"
              title="No products found"
              message="Try a different search keyword or category."
              action={() => setSelectedCategory('All')}
              actionLabel="Clear category filter"
            />
          )}
        </section>

        {/* LOCAL FAVORITES */}
        {(sellerProductsLoading || (!sellerProductsError && localFavorites.length > 0)) && (
          <section className="buyer-section buyer-products-section" id="buyer-local-favorites">
            <div className="buyer-section-heading">
              <div className="buyer-product-section-heading-copy">
                <span className="buyer-eyebrow">LOVED BY BUYERS</span>
                <h2>Local Favorites</h2>
                <div className="buyer-section-description-row">
                  <p>Discover the most loved and top-selling goods from Sta. Maria, Bulacan.</p>
                  <Link to="/buyer/products" className="buyer-section-link">
                    View more <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>

            {sellerProductsLoading ? (
              <ProductGridSkeleton />
            ) : (
              <div className="buyer-product-carousel-shell">
                <button
                  type="button"
                  aria-label="Previous local favorites"
                  onClick={() => scrollProductCarousel(localFavoritesRef, -1)}
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <div className="buyer-product-carousel" ref={localFavoritesRef}>
                  {renderProductGrid(localFavorites, 'buyer-product-carousel-track')}
                </div>
                <button
                  type="button"
                  aria-label="Next local favorites"
                  onClick={() => scrollProductCarousel(localFavoritesRef, 1)}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* WHITE BAND SEPARATOR */}
      <div className="buyer-home-spacer" aria-hidden="true" />

      {/* LOWER BAND: NEW ARRIVALS & SELLER BANNER */}
      <div className="buyer-new-arrivals-band">
        {(sellerProductsLoading || (!sellerProductsError && newArrivals.length > 0)) && (
          <section className="buyer-section buyer-products-section" id="buyer-new-arrivals">
            <div className="buyer-section-heading buyer-new-arrivals-heading">
              <div className="buyer-new-arrivals-heading-copy">
                <span className="buyer-eyebrow">FRESH FINDS</span>
                <h2>New Arrivals</h2>
                <div className="buyer-new-arrivals-meta">
                  <p>Explore the newest locally crafted products from Sta. Maria sellers.</p>
                  <Link to="/buyer/products" className="buyer-section-link">
                    View more <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>

            {sellerProductsLoading ? (
              <ProductGridSkeleton />
            ) : (
              <div className="buyer-product-carousel-shell">
                <button
                  type="button"
                  aria-label="Previous new arrivals"
                  onClick={() => scrollProductCarousel(newArrivalsRef, -1)}
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <div className="buyer-product-carousel" ref={newArrivalsRef}>
                  {renderProductGrid(newArrivals, 'buyer-product-carousel-track')}
                </div>
                <button
                  type="button"
                  aria-label="Next new arrivals"
                  onClick={() => scrollProductCarousel(newArrivalsRef, 1)}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            )}
          </section>
        )}

        {/* LOCAL SELLER SECTION */}
        {sellerStatusKnown && !isSeller && <section className="buyer-seller-banner" id="buyer-sellers">
          <div>
            <span className="buyer-eyebrow">FOR LOCAL ENTREPRENEURS</span>
            <h2>Have products to share?</h2>
            <p>
              Bring your local business online and introduce your products to more people
              in Sta. Maria. Start sharing your craft with local buyers today.
            </p>
          </div>

          <Link to="/buyer/become-seller">
            Start Selling <ArrowRight size={16} />
          </Link>
        </section>}
      </div>

    </div>
  )
}
