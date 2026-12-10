import { useId } from 'react'
import Modal from './Modal'

export default function ConfirmationDialog({
  isOpen,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  busy = false
}) {
  const descriptionId = useId()

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      onConfirm={onConfirm}
      title={title}
      confirmLabel={busy ? 'Please wait...' : confirmLabel}
      cancelLabel={cancelLabel}
      confirmVariant={destructive ? 'danger' : 'primary'}
      confirmDisabled={busy}
      className="confirmation-modal"
      aria-describedby={descriptionId}
    >
      <p className="confirmation-description" id={descriptionId}>
        {description}
      </p>
    </Modal>
  )
}
