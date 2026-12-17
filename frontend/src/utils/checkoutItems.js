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
      freeShippingMinimum: Number(product.freeShippingMinimum ?? 0),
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

export function getShippingBySeller(items) {
  const sellerTotals = new Map()
  for (const item of items) {
    const sellerId = item.sellerId ?? item.seller ?? 'sample'
    const sellerTotal = sellerTotals.get(sellerId) || {
      shippingFee: Number(item.shippingFee ?? 60),
      freeShippingMinimum: Number(item.freeShippingMinimum ?? 0),
      subtotal: 0
    }
    sellerTotal.shippingFee = Number(item.shippingFee ?? sellerTotal.shippingFee)
    sellerTotal.freeShippingMinimum = Math.max(
      sellerTotal.freeShippingMinimum,
      Number(item.freeShippingMinimum ?? 0)
    )
    sellerTotal.subtotal += Number(item.price || 0) * Number(item.quantity || 0)
    sellerTotals.set(sellerId, sellerTotal)
  }

  return new Map([...sellerTotals].map(([sellerId, sellerTotal]) => [
    sellerId,
    sellerTotal.freeShippingMinimum > 0 && sellerTotal.subtotal >= sellerTotal.freeShippingMinimum
      ? 0
      : sellerTotal.shippingFee
  ]))
}
