import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  BadgeCheck,
  Clock3,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  Star,
  Store,
  Truck
} from 'lucide-react'
import ProductCard from '../../components/buyer/ProductCard'
import PageLoader from '../../components/common/PageLoader'
import api from '../../services/api'
import { normalizeMarketplaceProduct } from '../../utils/productImages'
import { useWishlist } from '../../context/useWishlist'
import '../../styles/buyer/buyer-dashboard.css'
import '../../styles/buyer/buyer-storefront.css'

const formatRating = rating => Number(rating).toFixed(1)

function StoreRating({ rating }) {
  return (
    <span className="seller-storefront-rating-stars" aria-label={`${formatRating(rating)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(star => (
        <Star
          key={star}
          size={14}
          fill={star <= Math.round(rating) ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}

export default function SellerStorefrontPage({ sellerId }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const resolvedSellerId = String(sellerId ?? id ?? '')
  const { productIds: wishlist, toggleProduct } = useWishlist()
  const [products, setProducts] = useState([])
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [productsLoading, setProductsLoading] = useState(true)
  const [productsError, setProductsError] = useState('')

  useEffect(() => {
    let active = true

    api.get('/marketplace/products')
      .then(({ data }) => {
        if (!active) return
        setProducts(data.data.map(normalizeMarketplaceProduct))
      })
      .catch(requestError => {
        if (active) {
          setProductsError(
            requestError.response?.data?.message ||
            'This shop could not be loaded. Please try again.'
          )
        }
      })
      .finally(() => {
        if (active) setProductsLoading(false)
      })

    return () => {
      active = false
    }
  }, [resolvedSellerId])

  const sellerProducts = useMemo(() => products.filter(product =>
    String(product.sellerId) === resolvedSellerId
  ), [products, resolvedSellerId])
  const shop = sellerProducts[0]
  const storefront = shop?.storefront || {}
  const categories = useMemo(() => [
    'All',
    ...new Set(sellerProducts.map(product => product.category).filter(Boolean))
  ], [sellerProducts])
  const visibleProducts = selectedCategory === 'All'
    ? sellerProducts
    : sellerProducts.filter(product => product.category === selectedCategory)
  const reviewCount = sellerProducts.reduce(
    (total, product) => total + Number(product.reviews || 0),
    0
  )
  const averageRating = reviewCount
    ? sellerProducts.reduce(
        (total, product) => total + Number(product.rating || 0) * Number(product.reviews || 0),
        0
      ) / reviewCount
    : 0

  const handleChat = () => {
    if (!shop) return
    navigate(
      `/buyer/messages?seller=${encodeURIComponent(shop.sellerId)}&shop=${encodeURIComponent(shop.seller || '')}`
    )
  }

  if (productsLoading) {
    return <PageLoader label="Loading shop" />
  }

  if (productsError || !shop) {
    return (
      <div className="seller-storefront-state" role={productsError ? 'alert' : 'status'}>
        <h1>{productsError ? 'Shop unavailable' : 'Shop not found'}</h1>
        <p>{productsError || 'This shop has no active products right now.'}</p>
        <Link to="/buyer/products">Browse all products</Link>
      </div>
    )
  }

  return (
    <div className="seller-storefront-page">
      <Link className="seller-storefront-back" to="/buyer/products">
        <span aria-hidden="true">←</span> All products
      </Link>

      <section className="seller-storefront-profile" aria-label={`${shop.seller} storefront`}>
        <div
          className={`seller-storefront-cover ${storefront.bannerUrl ? 'has-cover-image' : ''}`}
          style={storefront.bannerUrl ? { backgroundImage: `url("${storefront.bannerUrl}")` } : undefined}
          role={storefront.bannerUrl ? 'img' : undefined}
          aria-label={storefront.bannerUrl ? `${shop.seller} shop banner` : undefined}
        >
          {!storefront.bannerUrl && <Store size={42} aria-hidden="true" />}
        </div>

        <div className="seller-storefront-heading">
          <div className="seller-storefront-logo">
            {storefront.logoUrl
              ? <img src={storefront.logoUrl} alt={`${shop.seller} logo`} />
              : <Store size={25} aria-hidden="true" />}
          </div>
          <div className="seller-storefront-identity">
            <h1>
              {shop.seller}
              <BadgeCheck size={17} aria-label="Verified seller" />
            </h1>
            <p>
              <MapPin size={13} />
              {shop.location || 'Sta. Maria, Bulacan'}
              <span>Local shop</span>
            </p>
            {storefront.storeHours && (
              <p className="seller-storefront-hours">
                <Clock3 size={13} />
                {storefront.storeHours}
              </p>
            )}
          </div>
          <button type="button" className="seller-storefront-chat" onClick={handleChat}>
            <MessageCircle size={15} />
            Chat with seller
          </button>
        </div>

        <div className="seller-storefront-stats">
          <div><strong>{sellerProducts.length}</strong><span>Products</span></div>
          <div>
            <strong>{reviewCount ? `${formatRating(averageRating)}★` : '—'}</strong>
            <span>Rating</span>
          </div>
          <div>
            <strong>{categories.length - 1}</strong>
            <span>Categories</span>
          </div>
        </div>
      </section>

      <section className="seller-storefront-products" aria-labelledby="seller-products-heading">
        <div className="seller-storefront-section-heading">
          <div>
            <span className="seller-storefront-eyebrow">SHOP LOCAL</span>
            <h2 id="seller-products-heading">Products</h2>
          </div>
          <span>{sellerProducts.length} items</span>
        </div>

        <div className="seller-storefront-category-filters" aria-label="Filter by product category">
          {categories.map(category => (
            <button
              type="button"
              key={category}
              className={selectedCategory === category ? 'is-selected' : ''}
              onClick={() => setSelectedCategory(category)}
              aria-pressed={selectedCategory === category}
            >
              {category}
            </button>
          ))}
        </div>

        {visibleProducts.length ? (
          <div className="buyer-product-grid seller-storefront-product-grid">
            {visibleProducts.map(product => (
              <ProductCard
                key={product.id}
                product={product}
                wishlist={wishlist}
                onToggleWishlist={toggleProduct}
                onQuickView={item => navigate(`/buyer/products/${item.id}`)}
              />
            ))}
          </div>
        ) : (
          <p className="seller-storefront-empty">No products in this category.</p>
        )}
      </section>

      <section className="seller-storefront-about" aria-labelledby="seller-about-heading">
        <h2 id="seller-about-heading">About the Seller</h2>
        <p>
          {storefront.description || 'This seller has not added a shop introduction yet.'}
        </p>
      </section>

      <section className="seller-storefront-reviews" aria-labelledby="seller-reviews-heading">
        <h2 id="seller-reviews-heading">Customer Reviews</h2>
        <div className="seller-storefront-rating-summary">
          {reviewCount ? (
            <>
              <strong>{formatRating(averageRating)}</strong>
              <StoreRating rating={averageRating} />
              <span>{reviewCount} {reviewCount === 1 ? 'review' : 'reviews'} across this shop</span>
            </>
          ) : (
            <span>This shop has no customer reviews yet.</span>
          )}
        </div>
      </section>

      <section className="seller-storefront-information" aria-labelledby="seller-information-heading">
        <h2 id="seller-information-heading">Shop Information</h2>
        <div className="seller-storefront-information-grid">
          <div><MapPin size={15} /><span><strong>Shop location</strong>{shop.location || 'Sta. Maria, Bulacan'}</span></div>
          {storefront.shopPhone && (
            <div><Phone size={15} /><span><strong>Phone</strong>{storefront.shopPhone}</span></div>
          )}
          {storefront.shopEmail && (
            <div><Mail size={15} /><span><strong>Email</strong>{storefront.shopEmail}</span></div>
          )}
          {storefront.shippingPolicy && (
            <div><Truck size={15} /><span><strong>Shipping policy</strong>{storefront.shippingPolicy}</span></div>
          )}
          {storefront.returnPolicy && (
            <div><RotateCcw size={15} /><span><strong>Returns</strong>{storefront.returnPolicy}</span></div>
          )}
        </div>
      </section>
    </div>
  )
}
