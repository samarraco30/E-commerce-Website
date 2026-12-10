import { Link, useNavigate } from 'react-router-dom'
import { Heart } from 'lucide-react'
import ProductCard from '../../components/buyer/ProductCard'
import EmptyState from '../../components/common/EmptyState'
import { useWishlist } from '../../context/useWishlist'
import '../../styles/buyer/buyer-dashboard.css'
import '../../styles/buyer/buyer-products.css'

export default function WishlistPage() {
  const { products, productIds, removeProduct } = useWishlist()
  const navigate = useNavigate()

  return (
    <main className="buyer-wishlist-page buyer-products-page">
      <header className="buyer-products-heading">
        <span className="buyer-eyebrow">YOUR SAVED FINDS</span>
        <h1>My Wishlist</h1>
        <p>Products you have saved to come back to later.</p>
      </header>

      {products.length ? (
        <div className="buyer-product-grid">
          {products.map(product => (
            <ProductCard
              key={product.id}
              product={product}
              wishlist={productIds}
              onToggleWishlist={() => removeProduct(product.id)}
              onQuickView={() => navigate(`/buyer/products/${product.id}`)}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          kind="products"
          icon={Heart}
          title="Your wishlist is empty"
          message="Tap the heart on a product to save it here."
          action={() => navigate('/buyer/products')}
          actionLabel="Browse products"
        />
      )}
      {products.length > 0 && (
        <Link className="buyer-wishlist-back-link" to="/buyer/products">
          Continue browsing products
        </Link>
      )}
    </main>
  )
}
