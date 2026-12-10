import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from './ToastContext'
import { getAuthSessionChangedEventName, getAuthUser } from '../utils/auth'
import { WishlistContext } from './wishlist-context'

const STORAGE_KEY = 'tuklas.wishlist'

function getStorageKey(userId) {
  return `${STORAGE_KEY}:${userId ?? 'guest'}`
}

function readWishlist(userId) {
  try {
    const stored = JSON.parse(window.localStorage.getItem(getStorageKey(userId)) || '[]')
    return Array.isArray(stored)
      ? stored.filter(product =>
          product &&
          (typeof product.id === 'number' || typeof product.id === 'string') &&
          typeof product.name === 'string'
        )
      : []
  } catch (error) {
    console.error('Unable to read the saved wishlist.', error)
    return []
  }
}

export function WishlistProvider({ children }) {
  const navigate = useNavigate()
  const { success: toastSuccess, info: toastInfo } = useToast()
  const [userId, setUserId] = useState(() => getAuthUser()?.id ?? null)
  const userIdRef = useRef(userId)
  const [products, setProducts] = useState(() => readWishlist(userId))

  useEffect(() => {
    try {
      window.localStorage.setItem(getStorageKey(userId), JSON.stringify(products))
    } catch (error) {
      console.error('Unable to save the wishlist.', error)
    }
  }, [products, userId])

  useEffect(() => {
    const syncUser = () => {
      const nextUserId = getAuthUser()?.id ?? null
      if (userIdRef.current === nextUserId) return
      userIdRef.current = nextUserId
      setUserId(nextUserId)
      setProducts(readWishlist(nextUserId))
    }

    const syncStorage = event => {
      if (
        event.key === 'altf4.auth.token' ||
        event.key === 'altf4.auth.user'
      ) {
        syncUser()
      } else if (event.key === getStorageKey(userIdRef.current)) {
        setProducts(readWishlist(userIdRef.current))
      }
    }

    const authEvent = getAuthSessionChangedEventName()
    window.addEventListener(authEvent, syncUser)
    window.addEventListener('storage', syncStorage)
    return () => {
      window.removeEventListener(authEvent, syncUser)
      window.removeEventListener('storage', syncStorage)
    }
  }, [])

  const toggleProduct = useCallback(product => {
    if (!product || product.id == null || !product.name) {
      throw new Error('A valid product is required to update the wishlist.')
    }

    const alreadySaved = products.some(item => String(item.id) === String(product.id))
    setProducts(current => alreadySaved
      ? current.filter(item => String(item.id) !== String(product.id))
      : [...current, product])
    if (alreadySaved) {
      toastInfo('Removed from wishlist', `${product.name} was removed from your wishlist.`)
    } else {
      toastSuccess(
        'Added to wishlist',
        `${product.name} was saved to your wishlist.`,
        undefined,
        { label: 'View wishlist', onClick: () => navigate('/buyer/wishlist') }
      )
    }
  }, [navigate, products, toastInfo, toastSuccess])

  const removeProduct = useCallback(productId => {
    const removedProduct = products.find(product => String(product.id) === String(productId))
    setProducts(current =>
      current.filter(product => String(product.id) !== String(productId))
    )
    if (removedProduct) {
      toastInfo(
        'Removed from wishlist',
        `${removedProduct.name} was removed from your wishlist.`
      )
    }
  }, [products, toastInfo])

  const productIds = useMemo(() => products.map(product => product.id), [products])
  const isWishlisted = useCallback(
    productId => productIds.some(id => String(id) === String(productId)),
    [productIds]
  )

  const value = useMemo(() => ({
    products,
    productIds,
    count: products.length,
    isWishlisted,
    toggleProduct,
    removeProduct
  }), [products, productIds, isWishlisted, toggleProduct, removeProduct])

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  )
}
