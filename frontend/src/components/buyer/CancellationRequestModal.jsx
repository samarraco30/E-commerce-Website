import { useId, useState } from 'react'
import Alert from '../common/Alert'
import Modal from '../common/Modal'

const cancellationReasons = [
  'Changed my mind',
  'Ordered by mistake',
  'Found a better price',
  'Incorrect delivery address',
  'Delivery is taking too long',
  'Other'
]

export default function CancellationRequestModal({
  isOpen,
  order,
  busy = false,
  error = '',
  onClose,
  onSubmit
}) {
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [validationError, setValidationError] = useState('')
  const descriptionId = useId()
  const errorId = useId()
  const isOtherReason = reason === 'Other'

  const submit = () => {
    if (!reason) {
      setValidationError('Choose a reason for cancelling this order.')
      return
    }
    if (isOtherReason && !description.trim()) {
      setValidationError('Please tell us why you need to cancel.')
      return
    }
    setValidationError('')
    onSubmit({ reason, description: description.trim() })
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={submit}
      title="Request order cancellation"
      confirmLabel={busy ? 'Submitting...' : 'Submit request'}
      cancelLabel="Keep order"
      confirmDisabled={busy}
      confirmVariant="danger"
      className="buyer-cancellation-modal"
      aria-describedby={descriptionId}
    >
      <div className="buyer-cancellation-form">
        <p id={descriptionId}>
          Select the reason that best fits. {order?.paymentMethod === 'GCash'
            ? 'Your request will be sent for review.'
            : 'Eligible unpaid cash-on-delivery orders are cancelled automatically.'}
        </p>
        <label>
          Reason for cancellation
          <select
            value={reason}
            onChange={event => {
              setReason(event.target.value)
              setValidationError('')
            }}
            aria-invalid={Boolean(validationError && !reason)}
            aria-describedby={validationError && !reason ? errorId : undefined}
            disabled={busy}
          >
            <option value="">Choose a reason</option>
            {cancellationReasons.map(option => <option key={option}>{option}</option>)}
          </select>
        </label>
        <label>
          {isOtherReason ? 'Tell us why you need to cancel' : 'Additional details (optional)'}
          <textarea
            value={description}
            onChange={event => {
              setDescription(event.target.value)
              setValidationError('')
            }}
            maxLength={2000}
            rows={4}
            placeholder={isOtherReason ? 'Please describe your reason...' : 'Add details that may help with your request'}
            aria-invalid={Boolean(validationError && isOtherReason && !description.trim())}
            aria-describedby={validationError && isOtherReason && !description.trim() ? errorId : undefined}
            disabled={busy}
          />
          <small>{description.length}/2000 characters</small>
        </label>
        {validationError && <p className="buyer-cancellation-validation" id={errorId} role="alert">{validationError}</p>}
        {error && <Alert type="error">{error}</Alert>}
      </div>
    </Modal>
  )
}
