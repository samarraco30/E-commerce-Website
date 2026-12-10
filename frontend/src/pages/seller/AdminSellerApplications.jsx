import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react'
import api from '../../services/api'
import './seller.css'

const documentLabels = {
  governmentId: 'Government ID',
  proofBusinessAddress: 'Proof of residency',
  customerTransactionScreenshots: 'Recent customer transactions',
  leaseContract: 'Lease contract',
  locationSketch: 'Location sketch',
  businessRegistration: 'DTI / SEC registration',
  mayorPermit: 'Mayor’s permit',
  barangayClearance: 'Barangay clearance',
  zoningClearance: 'Zoning clearance',
  fireSafetyCertificate: 'Fire safety certificate',
  occupancyPermit: 'Occupancy permit',
  sanitaryPermit: 'Sanitary permit'
}
const payoutMethodLabels = {
  gcash: 'GCash',
  maya: 'Maya',
  bank_transfer: 'Bank transfer'
}
const fulfillmentLabels = {
  delivery: 'Delivery',
  store_pickup: 'Store pickup',
  meetup: 'Meetup'
}
const documentStatusLabels = {
  uploaded: 'Uploaded',
  pending_verification: 'Pending verification',
  under_review: 'Under review',
  verified: 'Verified',
  rejected: 'Rejected',
  resubmission_required: 'Resubmission required',
  not_uploaded: 'Not uploaded'
}

export default function AdminSellerApplications() {
  const [applications, setApplications] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadApplications = async () => {
    const { data } = await api.get('/admin/seller-applications')
    setApplications(data.data)
  }

  useEffect(() => {
    let active = true
    api.get('/admin/seller-applications')
      .then(({ data }) => {
        if (active) setApplications(data.data)
      })
      .catch(requestError => {
        if (active) {
          setError(requestError.response?.data?.message || 'You cannot access seller application reviews.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const review = async (application, status) => {
    const reviewerNote = window.prompt(
      status === 'rejected' ? 'Reason for requesting changes:' : 'Optional approval note:'
    )
    if (reviewerNote === null) return
    setError('')
    try {
      await api.patch(`/admin/seller-applications/${application.id}`, {
        status,
        reviewerNote: reviewerNote || ''
      })
      await loadApplications()
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'The application could not be updated.')
    }
  }

  const downloadDocument = async (application, key) => {
    setError('')
    try {
      const { data } = await api.get(
        `/admin/seller-applications/${application.id}/documents/${key}`,
        { responseType: 'blob' }
      )
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = `${application.shopName}-${key}`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'The document could not be downloaded.')
    }
  }

  const reviewDocument = async (application, key, status) => {
    const reviewerNote = ['rejected', 'resubmission_required'].includes(status)
      ? window.prompt('Reason for this document decision:')
      : ''
    if (reviewerNote === null) return
    setError('')
    try {
      await api.patch(`/admin/seller-applications/${application.id}/documents/${key}`, {
        status,
        reviewerNote
      })
      await loadApplications()
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'The document review could not be saved.')
    }
  }

  return (
    <main className="seller-page seller-admin-page">
      <Link to="/buyer" className="seller-back-link"><ArrowLeft size={17} /> Marketplace</Link>
      <header className="seller-page-heading">
        <span className="seller-eyebrow"><ShieldCheck size={15} /> ADMIN REVIEW</span>
        <h1>Seller applications</h1>
        <p>Check shop details and submitted business documents before approving a seller.</p>
      </header>

      {error && <p className="seller-alert" role="alert">{error}</p>}
      {loading ? <p className="seller-loading">Loading applications...</p> : null}
      {!loading && !error && !applications.length && <p className="seller-empty">There are no seller applications waiting for review.</p>}

      <div className="seller-admin-list">
        {applications.map(application => (
          <article className="seller-admin-card" key={application.id}>
            <header>
              <div><h2>{application.shopName}</h2><p>{application.applicant?.name} · {application.applicant?.email}</p></div>
              <span>{application.category}</span>
            </header>
            <div className="seller-admin-details">
              {application.details.businessName && (
                <p><strong>Business:</strong> {application.details.businessName} ({application.details.registrationType?.toUpperCase()})</p>
              )}
              {application.details.businessAddress && (
                <p><strong>Business address:</strong> {application.details.businessAddress}, {application.details.businessBarangay}, {application.details.businessCity}</p>
              )}
              <p><strong>Pickup / dispatch:</strong> {application.details.pickupAddress || [
                application.details.pickupBarangay,
                application.details.pickupCity,
                application.details.pickupProvince
              ].filter(Boolean).join(', ')}</p>
              <p><strong>Contact:</strong> {application.details.shopPhone} · {application.details.shopEmail}</p>
              <p><strong>Payout:</strong> {payoutMethodLabels[application.details.payoutMethod] || application.details.payoutBank}{application.details.payoutMethod === 'bank_transfer' && application.details.payoutBank ? ` · ${application.details.payoutBank}` : ''} · {application.details.payoutAccountName} · {application.details.payoutAccountNumber}</p>
              <p><strong>Fulfillment:</strong> {(application.details.fulfillmentOptions || []).map(option => fulfillmentLabels[option] || option).join(', ') || 'Not specified'}</p>
              {application.details.shopeeAccount && <p><strong>Social shop link:</strong> {application.details.shopeeAccount}</p>}
            </div>
            <div className="seller-admin-documents">
              <strong>Documents</strong>
              {Object.entries(application.documents || {}).length ? Object.entries(application.documents).map(([key]) => (
                <div className="seller-admin-document-row" key={key}>
                  <div className="seller-admin-document-heading">
                    <button type="button" onClick={() => downloadDocument(application, key)}>
                      <FileText size={15} /> {documentLabels[key] || key}
                    </button>
                    <span>{documentStatusLabels[application.documentStatuses?.[key]] || 'Uploaded'}</span>
                  </div>
                  <div className="seller-admin-document-actions">
                    <button type="button" onClick={() => reviewDocument(application, key, 'under_review')}>Under review</button>
                    <button type="button" onClick={() => reviewDocument(application, key, 'verified')}>Verify</button>
                    <button type="button" onClick={() => reviewDocument(application, key, 'resubmission_required')}>Request resubmission</button>
                    <button type="button" onClick={() => reviewDocument(application, key, 'rejected')}>Reject</button>
                  </div>
                  {application.documentReviews?.[key]?.reviewerNote && (
                    <small>{application.documentReviews[key].reviewerNote}</small>
                  )}
                </div>
              )) : <span>No documents uploaded</span>}
            </div>
            <footer>
              <button className="seller-danger-button" onClick={() => review(application, 'rejected')}>Request changes</button>
              <button className="seller-primary-button" onClick={() => review(application, 'approved')}>Approve seller</button>
            </footer>
          </article>
        ))}
      </div>
    </main>
  )
}
