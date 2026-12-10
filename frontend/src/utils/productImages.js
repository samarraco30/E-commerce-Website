const DEFAULT_PRODUCT_IMAGE = '/images/product-image-unavailable.svg'

const PRODUCT_IMAGE_FALLBACKS = {
  agricultural: '/images/landing-fresh-produce.jpg',
  'food & beverages': '/images/sample-kakanin-house.jpg',
  'local delicacies': '/images/sample-kakanin-house.jpg',
  handicrafts: '/images/handwoven-basket.jpg',
  pasalubong: '/images/sample-kakanin-house.jpg'
}

const PRODUCT_IMAGE_OVERRIDES = {
  'small-batch ground coffee - 250 g': '/images/products/local-product-bundle.jpg',
  'premium white rice - 5 kg': '/images/products/puto-rice-cakes.jpg',
  'handwoven natural-fiber market tote': '/images/products/natural-fiber-market-tote.jpg',
  'fresh brown eggs - 30-piece tray': '/images/products/fresh-brown-eggs-tray.jpg',
  'chicharon ala bulacan': '/images/products/chicharon-ala-bulacan.jpg',
  'assorted kakanin celebration box': '/images/products/assorted-kakanin-box.jpg'
}

export function getProductImageFallback(category = '') {
  const normalizedCategory = category.toLowerCase()

  return Object.entries(PRODUCT_IMAGE_FALLBACKS).find(([name]) =>
    normalizedCategory.includes(name)
  )?.[1] || DEFAULT_PRODUCT_IMAGE
}

export function normalizeMarketplaceProduct(product) {
  const fallbackImage = getProductImageFallback(product.category)
  const productImage =
    PRODUCT_IMAGE_OVERRIDES[product.name?.trim().toLowerCase()]
  const listingImages = [product.imageUrl, ...(product.images || [])]
    .filter(image => image && image !== '/images/handwoven-basket.svg')
  const image = productImage || listingImages[0] || fallbackImage

  return {
    ...product,
    images: productImage ? [productImage] : listingImages.length ? listingImages : [image],
    image,
    fallbackImage,
    unit: product.unit || 'per item'
  }
}
