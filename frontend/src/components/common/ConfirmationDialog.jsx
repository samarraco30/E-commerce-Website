import { useId } from 'react'
import Modal from './Modal'

export default function ConfirmationDialog({
  isOpen,
  onCancel,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  confirmDisabled = false,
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
      confirmDisabled={busy || confirmDisabled}
      className="confirmation-modal"
      aria-describedby={descriptionId}
    >
      <p className="confirmation-description" id={descriptionId}>
        {description}
      </p>
      {children}
    </Modal>
  )
}
