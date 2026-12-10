import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { Check, MapPin } from 'lucide-react'
import api from '../../services/api'
import 'leaflet/dist/leaflet.css'
import '../../styles/buyer/address-pin-map.css'

const philippinesCenter = [12.8797, 121.774]

const addressPinIcon = L.divIcon({
  className: 'buyer-address-pin-icon',
  html: '<span></span>',
  iconSize: [32, 42],
  iconAnchor: [16, 40]
})

function MapClickHandler({ onPin }) {
  useMapEvents({
    click(event) {
      onPin({ latitude: event.latlng.lat, longitude: event.latlng.lng })
    }
  })

  return null
}

function MapViewUpdater({ center, zoom }) {
  const map = useMap()

  useEffect(() => {
    map.setView(center, zoom, { animate: true })
  }, [center, map, zoom])

  return null
}

export default function AddressPinMap({ value, onPin, locationError = '' }) {
  const hasPin = value.latitude !== '' && value.latitude !== null &&
    value.longitude !== '' && value.longitude !== null &&
    Number.isFinite(Number(value.latitude)) &&
    Number.isFinite(Number(value.longitude))
  const initialCenter = hasPin
    ? [Number(value.latitude), Number(value.longitude)]
    : philippinesCenter
  const [center, setCenter] = useState(initialCenter)
  const [zoom, setZoom] = useState(hasPin ? 16 : 5)
  const [candidates, setCandidates] = useState([])
  const [selectedCandidate, setSelectedCandidate] = useState('')
  const [status, setStatus] = useState(hasPin ? 'ready' : 'loading')
  const [error, setError] = useState('')
  const requestRef = useRef(null)
  const onPinRef = useRef(onPin)
  useEffect(() => {
    onPinRef.current = onPin
  }, [onPin])
  const [skipInitialLookup] = useState(hasPin && value.locationConfirmed)
  const requestParams = useMemo(() => ({
    regionCode: value.regionCode,
    provinceCode: value.provinceCode || '',
    cityMunicipalityCode: value.cityMunicipalityCode,
    submunicipalityCode: value.submunicipalityCode || '',
    barangayCode: value.barangayCode
  }), [
    value.regionCode,
    value.provinceCode,
    value.cityMunicipalityCode,
    value.submunicipalityCode,
    value.barangayCode
  ])
  const signature = Object.values(requestParams).join(':')

  useEffect(() => {
    if (skipInitialLookup) return undefined

    const controller = new AbortController()
    requestRef.current = controller
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get('/locations/map-search', {
          params: requestParams,
          signal: controller.signal
        })
        if (controller.signal.aborted) return

        const results = Array.isArray(data.data) ? data.data : []
        setCandidates(results)
        if (!results.length) {
          setStatus('not-found')
          return
        }

        const bestCandidate = results.find(candidate => candidate.precision === 'barangay') || results[0]
        setSelectedCandidate(String(results.indexOf(bestCandidate)))
        setCenter([Number(bestCandidate.latitude), Number(bestCandidate.longitude)])
        setZoom(16)
        onPinRef.current({
          latitude: bestCandidate.latitude,
          longitude: bestCandidate.longitude,
          locationAccuracy: bestCandidate.precision,
          locationConfirmed: false
        })
        setStatus('ready')
      } catch (requestError) {
        if (controller.signal.aborted) return
        setError(requestError.response?.data?.message || 'Automatic location lookup is unavailable. Pin the location manually on the map.')
        setStatus('not-found')
      }
    }, 350)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
      if (requestRef.current === controller) requestRef.current = null
    }
  }, [requestParams, signature, skipInitialLookup])

  const stopGeocoding = () => {
    requestRef.current?.abort()
    setStatus('ready')
  }

  const setManualPin = location => {
    stopGeocoding()
    setCandidates([])
    setSelectedCandidate('')
    onPinRef.current({
      ...location,
      locationAccuracy: 'manual',
      locationConfirmed: false
    })
  }

  const chooseCandidate = event => {
    const index = event.target.value
    const candidate = candidates[Number(index)]
    if (!candidate) return
    setSelectedCandidate(index)
    setCenter([Number(candidate.latitude), Number(candidate.longitude)])
    setZoom(16)
    onPinRef.current({
      latitude: candidate.latitude,
      longitude: candidate.longitude,
      locationAccuracy: candidate.precision,
      locationConfirmed: false
    })
  }

  const confirmLocation = () => {
    if (!hasPin) return
    onPinRef.current({ ...value, locationConfirmed: true })
  }

  return (
    <section
      className="buyer-address-pin-section"
      aria-labelledby="buyer-address-pin-title"
      aria-invalid={Boolean(locationError)}
      aria-describedby={locationError ? 'buyer-address-map-error' : undefined}
      tabIndex={locationError ? -1 : undefined}
    >
      <div className="buyer-address-pin-heading">
        <div>
          <strong id="buyer-address-pin-title">Confirm your delivery location</strong>
          <p>We look up the selected barangay automatically. Review the map and confirm or adjust the pin before saving.</p>
        </div>
      </div>

      <div className="buyer-address-map" aria-label="Map to pin delivery location">
        <MapContainer
          center={initialCenter}
          zoom={zoom}
          scrollWheelZoom
          zoomControl
          worldCopyJump
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapViewUpdater center={center} zoom={zoom} />
          <MapClickHandler onPin={setManualPin} />
          {hasPin && (
            <Marker
              position={[Number(value.latitude), Number(value.longitude)]}
              icon={addressPinIcon}
              draggable
              eventHandlers={{
                dragend: event => {
                  const position = event.target.getLatLng()
                  setManualPin({ latitude: position.lat, longitude: position.lng })
                }
              }}
            />
          )}
        </MapContainer>
      </div>

      {locationError && (
        <p className="buyer-address-field-error buyer-address-map-inline-error" id="buyer-address-map-error" role="alert">
          {locationError} Use the map to adjust the marker, then confirm the pin below.
        </p>
      )}
      {error && <p className="buyer-address-map-error" role="alert">{error}</p>}
      {status === 'loading' && (
        <p className="buyer-address-pin-required" role="status">Finding the selected barangay on the map...</p>
      )}
      {candidates.length > 1 && (
        <label className="buyer-address-pin-candidate">
          Multiple nearby map results were found
          <select value={selectedCandidate} onChange={chooseCandidate}>
            {candidates.map((candidate, index) => (
              <option value={index} key={`${candidate.latitude},${candidate.longitude}`}>
                {candidate.displayName}
                {candidate.precision === 'barangay' ? ' — barangay match' : ' — approximate'}
              </option>
            ))}
          </select>
        </label>
      )}
      {hasPin && value.locationAccuracy === 'barangay' && !value.locationConfirmed && (
        <p className="buyer-address-pin-status" role="status">
          <MapPin size={15} /> Barangay-level map match. This is still approximate until you confirm the pin.
        </p>
      )}
      {hasPin && value.locationAccuracy === 'approximate' && !value.locationConfirmed && (
        <p className="buyer-address-map-error" role="status">
          We found only an approximate location, not a verified barangay match. Please zoom in and adjust the pin before confirming.
        </p>
      )}
      {hasPin && value.locationAccuracy === 'approximate' && value.locationConfirmed && (
        <p className="buyer-address-map-error" role="status">
          This approximate map location was confirmed. Adjust the pin for a more precise delivery point if needed.
        </p>
      )}
      {status === 'not-found' && !hasPin && (
        <p className="buyer-address-pin-required" role="status">
          No matching barangay location was found. Zoom and click the map to place the pin manually.
        </p>
      )}
      {hasPin && !value.locationConfirmed && (
        <button type="button" className="buyer-address-pin-confirm" onClick={confirmLocation}>
          <Check size={16} />
          {value.locationAccuracy === 'approximate'
            ? 'Confirm this approximate location'
            : 'Confirm this delivery pin'}
        </button>
      )}
      {hasPin && value.locationConfirmed && (
        <p className="buyer-address-pin-status" role="status">
          <Check size={15} /> Delivery pin confirmed: {Number(value.latitude).toFixed(6)}, {Number(value.longitude).toFixed(6)}. Click or drag the marker to adjust it.
        </p>
      )}
    </section>
  )
}
