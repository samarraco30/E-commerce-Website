import { lazy, Suspense, useEffect, useId, useMemo, useState } from 'react'
import api from '../../services/api'
import '../../styles/buyer/philippine-locations.css'

const AddressPinMap = lazy(() => import('./AddressPinMap'))

function SearchableLocationSelect({
  label,
  value,
  options,
  loading,
  disabled,
  onSelect,
  error,
  placeholderPrefix = 'Search',
  required = false
}) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const selected = options.find(option => option.code === value)
  const filteredOptions = useMemo(() => {
    const search = query.trim().toLocaleLowerCase()
    return search
      ? options.filter(option => (option.label || option.name).toLocaleLowerCase().includes(search)).slice(0, 100)
      : options.slice(0, 100)
  }, [options, query])

  return (
    <div className={`buyer-location-field${required ? ' is-required' : ''}`}>
      <label htmlFor={listId}>{label}</label>
      <div className="buyer-location-combobox">
        <input
          id={listId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${listId}-options`}
          autoComplete="off"
          required={required && !disabled && !selected}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${listId}-error` : undefined}
          value={open ? query : selected?.label || selected?.name || ''}
          placeholder={loading ? 'Loading...' : `${placeholderPrefix} ${label.toLocaleLowerCase()}`}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={event => {
            setQuery(event.target.value)
            setOpen(true)
            if (value) onSelect(null)
          }}
        />
        {loading && <span className="buyer-location-spinner" role="status">Loading</span>}
        {open && !disabled && (
          <div className="buyer-location-options" id={`${listId}-options`} role="listbox" aria-label={label}>
            {loading ? (
              <p>Loading locations...</p>
            ) : filteredOptions.length ? filteredOptions.map(option => (
              <button
                type="button"
                role="option"
                aria-selected={option.code === value}
                key={option.code}
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  onSelect(option)
                  setQuery('')
                  setOpen(false)
                }}
              >
                {option.label || option.name}
              </button>
            )) : <p>No matching locations.</p>}
            {!loading && options.length > 100 && !query && <small>Type to narrow the list.</small>}
          </div>
        )}
      </div>
      {error && <small className="buyer-address-field-error" id={`${listId}-error`} role="alert">{error}</small>}
    </div>
  )
}

const emptyLocation = {
  regionCode: '',
  region: '',
  provinceCode: '',
  province: '',
  independentCitySelected: false,
  cityMunicipalityCode: '',
  city: '',
  submunicipalityCode: '',
  submunicipality: '',
  barangayCode: '',
  barangay: '',
  postalCode: '',
  latitude: '',
  longitude: ''
}

export default function PhilippineLocationFields({
  value,
  onChange,
  mapInstanceKey = 'address',
  mapLayout = false,
  showPostalCode = true,
  showMap = true,
  placeholderPrefix = 'Search',
  fieldErrors = {},
  onProvinceRequirementChange
}) {
  const [regions, setRegions] = useState([])
  const [provinces, setProvinces] = useState([])
  const [independentCities, setIndependentCities] = useState([])
  const [cities, setCities] = useState([])
  const [submunicipalities, setSubmunicipalities] = useState([])
  const [barangays, setBarangays] = useState([])
  const [postalCodes, setPostalCodes] = useState([])
  const [loading, setLoading] = useState(() => ({
    regions: true,
    provinces: Boolean(value.regionCode),
    independentCities: Boolean(value.regionCode),
    cities: Boolean(value.cityMunicipalityCode),
    submunicipalities: Boolean(value.cityMunicipalityCode),
    barangays: Boolean(value.cityMunicipalityCode),
    postalCodes: Boolean(value.cityMunicipalityCode)
  }))
  const [error, setError] = useState('')
  const [regionLoadError, setRegionLoadError] = useState(false)

  useEffect(() => {
    let active = true
    api.get('/locations/regions')
      .then(({ data }) => {
        if (!active) return
        if (!Array.isArray(data.data) || data.data.length !== 18) {
          setError('The local database does not contain all 18 Philippine regions. Run php artisan migrate --seed, then retry.')
          setRegionLoadError(true)
          return
        }
        setRegions(data.data)
      })
      .catch(() => {
        if (active) {
          setError('Philippine location data is unavailable from the local database. Run php artisan migrate --seed, then retry.')
          setRegionLoadError(true)
        }
      })
      .finally(() => {
        if (active) setLoading(current => ({ ...current, regions: false }))
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!value.regionCode) {
      return undefined
    }
    let active = true
    Promise.all([
      api.get(`/locations/regions/${encodeURIComponent(value.regionCode)}/provinces`),
      api.get(`/locations/regions/${encodeURIComponent(value.regionCode)}/independent-cities`)
    ])
      .then(([provinceResponse, cityResponse]) => {
        if (!active) return
        setProvinces(provinceResponse.data.data)
        setIndependentCities(cityResponse.data.data)
      })
      .catch(() => {
        if (active) setError('The selected region could not be loaded from the local database. Please retry.')
      })
      .finally(() => {
        if (active) setLoading(current => ({ ...current, provinces: false, independentCities: false }))
      })

    return () => {
      active = false
    }
  }, [value.regionCode])

  useEffect(() => {
    if (!value.regionCode || loading.provinces || loading.regions) {
      onProvinceRequirementChange?.(false)
      return
    }
    onProvinceRequirementChange?.(provinces.length > 0)
  }, [loading.provinces, loading.regions, onProvinceRequirementChange, provinces.length, value.regionCode])

  useEffect(() => {
    if (!value.regionCode || (provinces.length > 0 && !value.provinceCode && !value.independentCitySelected)) {
      return undefined
    }
    let active = true
    const endpoint = value.provinceCode
      ? `/locations/provinces/${encodeURIComponent(value.provinceCode)}/cities`
      : `/locations/regions/${encodeURIComponent(value.regionCode)}/independent-cities`
    api.get(endpoint)
      .then(({ data }) => {
        if (active) setCities(data.data)
      })
      .catch(() => {
        if (active) setError('Cities and municipalities for this selection could not be loaded. Please retry.')
      })
      .finally(() => {
        if (active) setLoading(current => ({ ...current, cities: false }))
      })

    return () => {
      active = false
    }
  }, [value.regionCode, value.provinceCode, value.independentCitySelected, provinces.length, independentCities])

  useEffect(() => {
    if (!value.cityMunicipalityCode) {
      return undefined
    }
    let active = true
    const cityCode = encodeURIComponent(value.cityMunicipalityCode)
    const loadCityChildren = async () => {
      try {
        const [submunicipalityResponse, postalCodeResponse] = await Promise.all([
          api.get(`/locations/cities/${cityCode}/submunicipalities`),
          api.get(`/locations/cities/${cityCode}/postal-codes`, {
            params: value.barangayCode ? { barangay: value.barangayCode } : {}
          })
        ])
        if (!active) return
        const availableSubmunicipalities = submunicipalityResponse.data.data
        setSubmunicipalities(availableSubmunicipalities)
        setPostalCodes(postalCodeResponse.data.data)

        if (availableSubmunicipalities.length > 0 && !value.submunicipalityCode) {
          setBarangays([])
          return
        }

        const barangayResponse = await api.get(`/locations/cities/${cityCode}/barangays`, {
          params: value.submunicipalityCode
            ? { submunicipality: value.submunicipalityCode }
            : {}
        })
        if (!active) return
        setBarangays(barangayResponse.data.data)
        const codes = postalCodeResponse.data.data
        if (codes.length === 1) {
          onChange(current => current.postalCode
            ? current
            : { ...current, postalCode: codes[0].code })
        }
      } catch {
        if (active) setError('The selected city, submunicipality, barangays, or postal codes could not be loaded from the local database. Please retry.')
      } finally {
        if (active) setLoading(current => ({
          ...current,
          submunicipalities: false,
          barangays: false,
          postalCodes: false
        }))
      }
    }

    loadCityChildren()

    return () => {
      active = false
    }
  }, [value.cityMunicipalityCode, value.submunicipalityCode, value.barangayCode, onChange])

  const update = changes => {
    setError('')
    const hierarchyChanged = Object.keys(changes).some(key => [
      'regionCode', 'provinceCode', 'cityMunicipalityCode',
      'submunicipalityCode', 'barangayCode'
    ].includes(key))
    const fieldsToClear = hierarchyChanged
      ? ['regionCode', 'provinceCode', 'cityMunicipalityCode', 'barangayCode', 'postalCode', 'deliveryLocation']
      : Object.keys(changes).filter(key => key === 'postalCode')
    onChange(current => ({
      ...current,
      ...changes,
      ...(hierarchyChanged
        ? {
            latitude: '',
            longitude: '',
            locationAccuracy: '',
            locationConfirmed: false
          }
        : {})
    }), fieldsToClear)
  }

  const selectRegion = region => {
    setProvinces([])
    setIndependentCities([])
    setCities([])
    setSubmunicipalities([])
    setBarangays([])
    setPostalCodes([])
    setLoading(current => ({
      ...current,
      provinces: Boolean(region),
      independentCities: Boolean(region),
      cities: false,
      submunicipalities: false,
      barangays: false,
      postalCodes: false
    }))
    update({
      ...emptyLocation,
      regionCode: region?.code || '',
      region: region?.name || ''
    })
  }

  const selectProvince = province => {
    setCities([])
    setBarangays([])
    setSubmunicipalities([])
    setPostalCodes([])
    setLoading(current => ({
      ...current,
      cities: Boolean(province?.code === '__independent__' || province?.code),
      submunicipalities: false,
      barangays: false,
      postalCodes: false
    }))
    update({
      provinceCode: province?.code === '__independent__' ? '' : province?.code || '',
      province: province?.code === '__independent__' ? '' : province?.name || '',
      independentCitySelected: province?.code === '__independent__',
      cityMunicipalityCode: '',
      city: '',
      submunicipalityCode: '',
      submunicipality: '',
      barangayCode: '',
      barangay: '',
      postalCode: ''
    })
  }

  const selectCity = city => {
    setBarangays([])
    setSubmunicipalities([])
    setPostalCodes([])
    setLoading(current => ({
      ...current,
      cities: false,
      submunicipalities: Boolean(city),
      barangays: Boolean(city),
      postalCodes: Boolean(city)
    }))
    update({
      cityMunicipalityCode: city?.code || '',
      city: city?.name || '',
      submunicipalityCode: '',
      submunicipality: '',
      barangayCode: '',
      barangay: '',
      postalCode: ''
    })
  }

  const selectSubmunicipality = submunicipality => {
    setBarangays([])
    setLoading(current => ({ ...current, barangays: Boolean(submunicipality) }))
    update({
      submunicipalityCode: submunicipality?.code || '',
      submunicipality: submunicipality?.name || '',
      barangayCode: '',
      barangay: '',
      postalCode: ''
    })
  }

  const selectBarangay = barangay => {
    setPostalCodes([])
    setLoading(current => ({ ...current, postalCodes: Boolean(value.cityMunicipalityCode) }))
    update({
      barangayCode: barangay?.code || '',
      barangay: barangay?.name || '',
      postalCode: ''
    })
  }

  const selectedRegion = regions.find(region => region.code === value.regionCode)
  const regionHasProvinces = provinces.length > 0
  const provinceOptions = regionHasProvinces && independentCities.length
    ? [...provinces, {
        code: '__independent__',
        name: independentCities.some(city => city.classification === 'special_geographic_area')
          ? 'Independent city / BARMM SGA (no province)'
          : 'Independent city (no province)'
      }]
    : provinces

  return (
    <div className={mapLayout ? 'buyer-address-location-layout' : 'buyer-location-fields-group'}>
      {regionLoadError && <p className="buyer-checkout-error buyer-checkout-full" role="alert">{error}</p>}
      {!regionLoadError && error && <p className="buyer-checkout-error buyer-checkout-full" role="alert">{error}</p>}
      <div className="buyer-philippine-location-grid">
        <SearchableLocationSelect
          label="Region"
          value={value.regionCode}
          options={regions}
          loading={loading.regions}
          disabled={false}
          onSelect={selectRegion}
          placeholderPrefix={placeholderPrefix}
          required
          error={fieldErrors.regionCode}
        />
        {selectedRegion && regionHasProvinces && (
          <SearchableLocationSelect
            label="Province"
            value={value.provinceCode || (value.independentCitySelected ? '__independent__' : '')}
            options={provinceOptions}
            loading={loading.provinces || loading.independentCities}
            disabled={false}
            onSelect={selectProvince}
            placeholderPrefix={placeholderPrefix}
            required
            error={fieldErrors.provinceCode}
          />
        )}
        {selectedRegion && !regionHasProvinces && !loading.provinces && (
          <p className="buyer-location-no-province">This region has no provinces. Choose a city or municipality directly.</p>
        )}
        <SearchableLocationSelect
          label="City / Municipality"
          value={value.cityMunicipalityCode}
          options={cities}
          loading={loading.cities || loading.provinces || loading.independentCities}
          disabled={!selectedRegion || (regionHasProvinces && !value.provinceCode && independentCities.length === 0)}
          onSelect={selectCity}
          placeholderPrefix={placeholderPrefix}
          required
          error={fieldErrors.cityMunicipalityCode}
        />
        {(submunicipalities.length > 0 || loading.submunicipalities) && (
          <SearchableLocationSelect
            label="Manila submunicipality"
            value={value.submunicipalityCode}
            options={submunicipalities}
            loading={loading.submunicipalities}
            disabled={!value.cityMunicipalityCode || submunicipalities.length === 0}
            onSelect={selectSubmunicipality}
            placeholderPrefix={placeholderPrefix}
          />
        )}
        <SearchableLocationSelect
          label="Barangay"
          value={value.barangayCode}
          options={barangays}
          loading={loading.barangays}
          disabled={!value.cityMunicipalityCode
            || loading.submunicipalities
            || (submunicipalities.length > 0 && !value.submunicipalityCode)}
          onSelect={selectBarangay}
          placeholderPrefix={placeholderPrefix}
          required
          error={fieldErrors.barangayCode}
        />
        {showPostalCode && <label className="buyer-location-field">
          ZIP Code <span>(optional; auto-filled when there’s one match)</span>
          <input
            autoComplete="postal-code"
            list={postalCodes.length > 1 ? 'buyer-philippine-postal-codes' : undefined}
            value={value.postalCode || ''}
            aria-invalid={Boolean(fieldErrors.postalCode)}
            aria-describedby={fieldErrors.postalCode ? 'buyer-postal-code-error' : undefined}
            onChange={event => update({ postalCode: event.target.value })}
            maxLength={20}
          />
          {fieldErrors.postalCode && <small className="buyer-address-field-error" id="buyer-postal-code-error" role="alert">{fieldErrors.postalCode}</small>}
          {postalCodes.length > 1 && (
            <datalist id="buyer-philippine-postal-codes">
              {postalCodes.map(postalCode => <option key={postalCode.code} value={postalCode.code} />)}
            </datalist>
          )}
          {loading.postalCodes && <small role="status">Checking available ZIP codes...</small>}
          {postalCodes.length > 1 && <small>More than one ZIP code is available. Choose the correct one or enter it manually.</small>}
          {!loading.postalCodes && postalCodes.length === 0 && value.cityMunicipalityCode && value.barangayCode && (
            <small>No ZIP code is listed for this barangay. Enter it manually if you know it.</small>
          )}
        </label>}
      </div>
      {showMap && value.regionCode && value.cityMunicipalityCode && value.barangayCode && (
        <Suspense fallback={<p className="buyer-address-pin-required" role="status">Loading map...</p>}>
          <AddressPinMap
            key={[
              mapInstanceKey,
              value.regionCode,
              value.provinceCode || '',
              value.cityMunicipalityCode,
              value.submunicipalityCode || '',
              value.barangayCode
            ].join(':')}
            value={value}
            onPin={location => onChange(
              current => ({ ...current, ...location }),
              location.locationConfirmed ? ['deliveryLocation'] : []
            )}
            locationError={fieldErrors.deliveryLocation}
          />
        </Suspense>
      )}
    </div>
  )
}
