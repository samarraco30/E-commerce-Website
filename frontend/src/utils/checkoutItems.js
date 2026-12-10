export function createCheckoutItems(entries) {
  return entries.map(({ product, quantity }) => {
    const selectedVariations = product.selectedVariations || []
    const stock = Number(product.stock ?? 99)
    const productMinOrder = Math.max(1, Number(product.details?.minimumOrder || 1))

    return {
      id: product.id,
      cartKey: `${product.id}:${JSON.stringify(selectedVariations)}`,
      name: product.name,
      category: product.category || '',
      price: Number(product.price),
      image: product.images?.[0] || product.image || '',
      seller: product.seller || '',
      sellerId: product.sellerId || null,
      shippingFee: Number(product.shippingFee ?? 60),
      unit: product.unit || '',
      selectedVariations,
      variantSku: product.variantSku || null,
      variationImageIndex: product.variationImageIndex ?? null,
      quantity: Number(quantity),
      stock,
      minOrder: selectedVariations.length ? 1 : productMinOrder,
      productMinOrder,
      maxOrder: Math.min(
        stock,
        Number(product.details?.maximumOrder || stock)
      )
    }
  })
}
