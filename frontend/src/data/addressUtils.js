export function addressToCheckoutDetails(address) {
  return {
    fullName: address.fullName,
    email: address.email || '',
    phone: address.phone,
    address: address.address || '',
    houseNumber: address.houseNumber || '',
    street: address.street || '',
    buildingSubdivision: address.buildingSubdivision || '',
    barangay: address.barangay || '',
    city: address.city,
    province: address.province || '',
    regionCode: address.regionCode || '',
    region: address.region || '',
    provinceCode: address.provinceCode || '',
    independentCitySelected: !address.provinceCode && Boolean(address.cityMunicipalityCode),
    cityMunicipalityCode: address.cityMunicipalityCode || '',
    submunicipalityCode: address.submunicipalityCode || '',
    submunicipality: address.submunicipality || '',
    barangayCode: address.barangayCode || '',
    postalCode: address.postalCode || '',
    country: address.country || 'Philippines',
    deliveryNotes: address.deliveryNotes || '',
    latitude: address.latitude ?? '',
    longitude: address.longitude ?? '',
    locationAccuracy: address.locationAccuracy || (address.latitude != null && address.longitude != null ? 'manual' : ''),
    locationConfirmed: address.latitude != null && address.longitude != null
  }
}

export function formatAddress(address) {
  const streetAddress = [
    address.houseNumber,
    address.buildingSubdivision,
    address.street
  ].filter(Boolean).join(', ') || address.address

  return [
    streetAddress,
    address.barangay,
    address.submunicipality,
    address.city,
    address.province,
    address.region,
    address.postalCode,
    address.country || 'Philippines'
  ].filter(Boolean).join(', ')
}
