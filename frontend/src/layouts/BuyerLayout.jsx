import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { FaFacebookF, FaInstagram, FaTiktok } from 'react-icons/fa'
import BuyerNavbar from '../components/buyer/BuyerNavbar'
import api from '../services/api'
import { hasAuthToken } from '../utils/auth'
import '../styles/buyer/buyer-layout.css'

const currentYear = new Date().getFullYear()

export default function BuyerLayout({ children }) {
  const [searchTerm, setSearchTerm] = useState('')
  const [sellerApplicationStatus, setSellerApplicationStatus] = useState(null)
  const [sellerStatusKnown, setSellerStatusKnown] = useState(() => !hasAuthToken())

  const isSeller = sellerApplicationStatus === 'approved'

  useEffect(() => {
    let active = true
    let requestId = 0

    const loadSellerApplication = async () => {
      const currentRequestId = ++requestId

      if (!hasAuthToken()) {
        setSellerApplicationStatus(null)
        setSellerStatusKnown(true)
        return
      }

      try {
        const { data } = await api.get('/seller/application')
        if (!active || currentRequestId !== requestId) return
        setSellerApplicationStatus(data.data?.status || null)
      } catch (requestError) {
        if (!active || currentRequestId !== requestId) return

        if (requestError.response?.status === 401) {
          setSellerApplicationStatus(null)
        }
      } finally {
        if (active && currentRequestId === requestId) setSellerStatusKnown(true)
      }
    }

    loadSellerApplication()
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="buyer-layout">
      <BuyerNavbar onSearch={setSearchTerm} />

      <main className="buyer-main-content">
        {typeof children === 'function'
          ? children(searchTerm, { isSeller, sellerStatusKnown })
          : children}
      </main>

      <footer className="buyer-dashboard-footer">
        <div className="buyer-footer-container">
          <div className={`buyer-footer-main${sellerStatusKnown && !isSeller ? ' has-seller-cta' : ''}`}>
            <div className="buyer-footer-brand">
              <Link to="/buyer" className="buyer-footer-brand-link">
                <img
                  className="buyer-footer-logo"
                  src="/images/tuklas_navy.png"
                  alt="Tuklas"
                />
              </Link>

              <p>
                Discover Local. Support Local. Shop Local. We are committed to empowering
                local businesses in Sta. Maria and surrounding communities.
              </p>

              <div className="buyer-footer-socials">
                <a href="/buyer#buyer-sellers" aria-label="Facebook">
                  <FaFacebookF size={13} />
                </a>
                <a href="/buyer#buyer-sellers" aria-label="Instagram">
                  <FaInstagram size={13} />
                </a>
                <a href="/buyer#buyer-sellers" aria-label="TikTok">
                  <FaTiktok size={13} />
                </a>
              </div>
            </div>

            <div className="buyer-footer-col">
              <b>Marketplace</b>
              <Link to="/buyer/products">All Products</Link>
              <a href="/buyer#buyer-sellers">Local Sellers</a>
              <a href="/buyer#buyer-products">Featured Finds</a>
              <a href="/buyer#buyer-new-arrivals">New Arrivals</a>
            </div>

            <div className="buyer-footer-col">
              <b>Support</b>
              <Link to="/#how">Help Center</Link>
              <Link to="/terms">Shipping Policy</Link>
              <Link to="/buyer/orders">Return &amp; Refunds</Link>
              <a href="mailto:hello@altf4.local">Contact Us</a>
            </div>

            {sellerStatusKnown && !isSeller && (
              <div className="buyer-footer-col">
                <b>Become a Seller</b>
                <p className="buyer-footer-seller-copy">
                  Start your digital storefront with Tuklas and reach local customers faster.
                </p>
                <Link to="/buyer/become-seller" className="buyer-footer-seller-cta">
                  Register as a Seller <ChevronRight size={14} />
                </Link>
              </div>
            )}
          </div>

          <div className="buyer-footer-bottom">
            <span>© {currentYear} Tuklas Local Marketplace. All rights reserved.</span>
            <div className="buyer-footer-legal-links">
              <Link to="/privacy">Privacy Policy</Link>
              <Link to="/terms">Terms of Service</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
