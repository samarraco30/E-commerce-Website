
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import ProductCard from '../../components/buyer/ProductCard'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import EmptyState from '../../components/common/EmptyState'
import Alert from '../../components/common/Alert'
import { normalizeMarketplaceProduct } from '../../utils/productImages'
import { useWishlist } from '../../context/useWishlist'
import '../../styles/buyer/buyer-products.css'
import '../seller/seller.css'

const categories = [
  'All',
  'Agricultural Products',
  'Food & Beverages',
  'Local Delicacies',
  'Handicrafts',
  'Poultry & Chicken',
  'Pasalubong'
]

const sortOptions = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'newest', label: 'Newest' },
  { value: 'popular', label: 'Most Popular' },
  { value: 'price-low', label: 'Price ↑', ariaLabel: 'Price: Low to High' },
  { value: 'price-high', label: 'Price ↓', ariaLabel: 'Price: High to Low' }
]

export default function Products({ searchTerm = '' }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { error: toastError } = useToast()

  const [category, setCategory] = useState('All')
  const [sortBy, setSortBy] = useState('recommended')
  const [minPrice, setMinPrice] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [appliedMinPrice, setAppliedMinPrice] = useState('')
  const [appliedMaxPrice, setAppliedMaxPrice] = useState('')
  const { productIds: wishlist, toggleProduct } = useWishlist()
  const [sellerProducts, setSellerProducts] = useState([])
  const [sellerProductsError, setSellerProductsError] = useState('')
  const [sellerProductsLoading, setSellerProductsLoading] = useState(true)

  const localSearch = searchParams.get('q') || ''

  const activeSearch = searchTerm || localSearch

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

  const filteredProducts = useMemo(() => {
    let result = sellerProducts.filter(product => {
      const keyword = activeSearch.toLowerCase()

      const matchesSearch =
        !keyword ||
        `${product.name} ${product.category} ${product.seller} ${product.tag}`
          .toLowerCase()
          .includes(keyword)

      const matchesCategory =
        category === 'All' || product.category === category

      const matchesMin =
        appliedMinPrice === '' || product.price >= Number(appliedMinPrice)

      const matchesMax =
        appliedMaxPrice === '' || product.price <= Number(appliedMaxPrice)

      return (
        matchesSearch &&
        matchesCategory &&
        matchesMin &&
        matchesMax
      )
    })

    if (sortBy === 'price-low') {
      result.sort((a, b) => a.price - b.price)
    } else if (sortBy === 'price-high') {
      result.sort((a, b) => b.price - a.price)
    } else if (sortBy === 'newest') {
      result.sort(
        (a, b) =>
          new Date(b.dateAdded) - new Date(a.dateAdded)
      )
    } else if (sortBy === 'popular') {
      result.sort((a, b) => b.sold - a.sold)
    }

    return result
  }, [activeSearch, category, appliedMinPrice, appliedMaxPrice, sortBy, sellerProducts])

  const clearFilters = () => {
    setCategory('All')
    setMinPrice('')
    setMaxPrice('')
    setAppliedMinPrice('')
    setAppliedMaxPrice('')
    setSortBy('recommended')
    setSearchParams({})
  }

  const openProduct = product => {
    navigate(`/buyer/products/${product.id}`)
  }

  return (
    <div className="buyer-products-page">
      <div className="buyer-products-heading">
        <div>
          <span className="buyer-eyebrow">TUKLAS MARKETPLACE</span>
          <h1>Explore Products</h1>
          <p>
            Discover products offered by local businesses in
            Sta. Maria, Bulacan.
          </p>
        </div>
      </div>

      <div className="buyer-products-content">
        <aside className="buyer-filter-sidebar">
          <div className="buyer-filter-heading">
            <h3>
              <SlidersHorizontal size={17} />
              Filters
            </h3>

            <button type="button" onClick={clearFilters}>Clear all</button>
          </div>

          <div className="buyer-filter-group buyer-category-filter-group">
            <h4>Categories</h4>

            {categories.map(item => (
              <button
                key={item}
                type="button"
                className={
                  category === item ? 'selected' : ''
                }
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="buyer-filter-group">
            <h4>Price Range</h4>

            <div className="buyer-price-inputs">
              <input
                type="number"
                min="0"
                placeholder="Min"
                value={minPrice}
                onChange={event => setMinPrice(event.target.value)}
              />

              <span>—</span>

              <input
                type="number"
                min="0"
                placeholder="Max"
                value={maxPrice}
                onChange={event => setMaxPrice(event.target.value)}
              />
            </div>

            <button
              type="button"
              className="buyer-apply-filter"
              onClick={() => {
                setAppliedMinPrice(minPrice)
                setAppliedMaxPrice(maxPrice)
              }}
            >
              Apply Price
            </button>
          </div>
        </aside>

        <section className="buyer-products-results">
          <div className="buyer-results-toolbar">
            <div>
              <h2>
                {activeSearch
                  ? `Results for "${activeSearch}"`
                  : category === 'All'
                    ? 'All Products'
                    : category}
              </h2>

              <p aria-live="polite">{filteredProducts.length} products found</p>
            </div>

            <div className="buyer-sort-options" role="group" aria-label="Sort products">
              {sortOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={sortBy === option.value ? 'selected' : ''}
                  aria-label={option.ariaLabel || option.label}
                  aria-pressed={sortBy === option.value}
                  onClick={() => setSortBy(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {sellerProductsLoading ? (
            <div className="skeleton-grid" aria-label="Loading products">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="skeleton-card">
                  <div className="skeleton-image" />
                  <div className="skeleton-text title" />
                  <div className="skeleton-text body" />
                  <div className="skeleton-text body" style={{ width: '55%' }} />
                </div>
              ))}
            </div>
          ) : sellerProductsError ? (
            <Alert type="error" title="Unable to load listings">
              {sellerProductsError}
            </Alert>
          ) : filteredProducts.length > 0 ? (
            <div className="buyer-product-grid">
              {filteredProducts.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                  wishlist={wishlist}
                  onToggleWishlist={toggleProduct}
                  onQuickView={openProduct}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              kind="products"
              title="No products found"
              message="Try another keyword or adjust your filters."
              action={clearFilters}
              actionLabel="Clear Filters"
            />
          )}

            </section>
          </div>
    </div>
  )
}
