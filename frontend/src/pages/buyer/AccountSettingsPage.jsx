import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BadgeCheck,
  ChevronDown,
  LockKeyhole,
  MonitorSmartphone,
  ShieldCheck,
  UserRound
} from 'lucide-react'
import api from '../../services/api'
import ConfirmationDialog from '../../components/common/ConfirmationDialog'
import Modal from '../../components/common/Modal'
import PageLoader from '../../components/common/PageLoader'
import { useToast } from '../../context/ToastContext'
import { useNavigationProtection } from '../../context/useNavigationProtection'
import {
  getAuthStorage,
  getAuthToken,
  storeAuthSession
} from '../../utils/auth'
import '../../styles/buyer/buyer-account-settings.css'

const sections = [
  { id: 'personal', label: 'Personal Information', icon: UserRound },
  { id: 'password', label: 'Password & Security', icon: LockKeyhole },
  { id: 'verification', label: 'Account Verification', icon: BadgeCheck },
  { id: 'activity', label: 'Login Activity', icon: MonitorSmartphone }
]

const emptyProfile = {
  name: '',
  username: '',
  email: '',
  email_verified: false,
  phone: '',
  avatar_url: ''
}

function firstError(errors, field) {
  return Array.isArray(errors?.[field]) ? errors[field][0] : ''
}

function getInitials(name) {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase()
}

function getDeviceLabel(session) {
  const savedUserAgent = session.name?.startsWith('buyer-web: ')
    ? session.name.slice('buyer-web: '.length)
    : ''
  const userAgent = savedUserAgent || (session.is_current ? navigator.userAgent : '')
  if (!userAgent) return 'Device details unavailable'

  const browser = /Edg\//.test(userAgent)
    ? 'Microsoft Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /(?:Chrome|CriOS)\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Browser'
  const platform = /Windows NT/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(userAgent)
        ? 'iOS'
        : /Macintosh|Mac OS X/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'device'

  return `${browser} on ${platform}`
}

function formatDate(value) {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString()
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function AvatarCropDialog({ imageUrl, isOpen, onCancel, onUse }) {
  const viewportSize = 240
  const dragStart = useRef(null)
  const [dimensions, setDimensions] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [savingCrop, setSavingCrop] = useState(false)
  const [cropError, setCropError] = useState('')
  const scale = dimensions
    ? Math.max(viewportSize / dimensions.width, viewportSize / dimensions.height) * zoom
    : 0
  const imageWidth = dimensions ? dimensions.width * scale : 0
  const imageHeight = dimensions ? dimensions.height * scale : 0

  const handlePointerDown = event => {
    if (!dimensions) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y
    }
  }

  const handlePointerMove = event => {
    if (!dimensions || dragStart.current?.pointerId !== event.pointerId) return
    const maxX = Math.max(0, (imageWidth - viewportSize) / 2)
    const maxY = Math.max(0, (imageHeight - viewportSize) / 2)
    setOffset({
      x: clamp(dragStart.current.offsetX + event.clientX - dragStart.current.x, -maxX, maxX),
      y: clamp(dragStart.current.offsetY + event.clientY - dragStart.current.y, -maxY, maxY)
    })
  }

  const stopDragging = event => {
    dragStart.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleZoom = event => {
    const nextZoom = Number(event.target.value)
    if (dimensions) {
      const nextScale = Math.max(
        viewportSize / dimensions.width,
        viewportSize / dimensions.height
      ) * nextZoom
      setOffset(current => ({
        x: clamp(current.x, -(dimensions.width * nextScale - viewportSize) / 2, (dimensions.width * nextScale - viewportSize) / 2),
        y: clamp(current.y, -(dimensions.height * nextScale - viewportSize) / 2, (dimensions.height * nextScale - viewportSize) / 2)
      }))
    }
    setZoom(nextZoom)
  }

  const saveCrop = async () => {
    if (!dimensions || !scale) return
    setSavingCrop(true)
    setCropError('')

    try {
      const image = new Image()
      image.src = imageUrl
      await image.decode()

      const cropSize = viewportSize / scale
      const sourceX = clamp(
        (dimensions.width - cropSize) / 2 - offset.x / scale,
        0,
        dimensions.width - cropSize
      )
      const sourceY = clamp(
        (dimensions.height - cropSize) / 2 - offset.y / scale,
        0,
        dimensions.height - cropSize
      )
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas is unavailable.')

      context.drawImage(
        image,
        sourceX,
        sourceY,
        cropSize,
        cropSize,
        0,
        0,
        canvas.width,
        canvas.height
      )

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          result => result
            ? resolve(result)
            : reject(new Error('The cropped image could not be created.')),
          'image/jpeg',
          0.9
        )
      })
      onUse(new File([blob], 'profile-picture.jpg', { type: 'image/jpeg' }))
    } catch {
      setCropError('We could not crop this image. Try choosing another one.')
    } finally {
      setSavingCrop(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      title="Crop profile picture"
      confirmLabel={savingCrop ? 'Cropping...' : 'Use photo'}
      onConfirm={saveCrop}
      confirmDisabled={!dimensions || savingCrop}
      className="buyer-avatar-crop-modal"
    >
      <div className="buyer-avatar-crop-content">
        <p>Drag the image to position it, then adjust the zoom.</p>
        <div
          className="buyer-avatar-crop-viewport"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
        >
          <img
            src={imageUrl}
            alt="Image to crop"
            draggable="false"
            onLoad={event => {
              setDimensions({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight
              })
            }}
            style={{
              width: imageWidth,
              height: imageHeight,
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`
            }}
          />
        </div>
        <label className="buyer-avatar-crop-zoom">
          Zoom
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            onChange={handleZoom}
          />
        </label>
        {cropError && <p className="buyer-account-settings-message error" role="alert">{cropError}</p>}
      </div>
    </Modal>
  )
}

export default function AccountSettingsPage() {
  const { success: toastSuccess } = useToast()
  const [section, setSection] = useState('personal')
  const [profile, setProfile] = useState(emptyProfile)
  const [savedProfile, setSavedProfile] = useState(emptyProfile)
  const [avatarFile, setAvatarFile] = useState(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('')
  const [cropSourceUrl, setCropSourceUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [retryingProfile, setRetryingProfile] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [profileError, setProfileError] = useState('')
  const [profileFieldErrors, setProfileFieldErrors] = useState({})
  const [savingProfile, setSavingProfile] = useState(false)
  const [password, setPassword] = useState({
    current_password: '',
    password: '',
    password_confirmation: ''
  })
  const [passwordError, setPasswordError] = useState('')
  const [passwordFieldErrors, setPasswordFieldErrors] = useState({})
  const [savingPassword, setSavingPassword] = useState(false)
  const [verificationError, setVerificationError] = useState('')
  const [resendingVerification, setResendingVerification] = useState(false)
  const [sessions, setSessions] = useState([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionsError, setSessionsError] = useState('')
  const [signingOutOthers, setSigningOutOthers] = useState(false)
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false)
  const profileDirty = JSON.stringify(profile) !== JSON.stringify(savedProfile) ||
    Boolean(avatarFile || cropSourceUrl)
  useNavigationProtection(
    (section === 'personal' && profileDirty) ||
      (section === 'password' && Object.values(password).some(Boolean)) ||
      savingProfile ||
      savingPassword,
    {
      title: 'Unsaved Account Changes',
      message: 'Your account changes have not been saved. Leaving now may discard them.',
      stayLabel: 'Continue Editing',
      leaveLabel: 'Leave Page',
      leaveDisabled: savingProfile || savingPassword
    }
  )

  const fetchProfile = useCallback(async () => {
    const { data } = await api.get('/user')
    return data
  }, [])

  const applyProfile = useCallback(data => {
    const updatedProfile = {
      name: data.name || '',
      username: data.username || '',
      email: data.email || '',
      email_verified: Boolean(data.email_verified),
      phone: data.phone || '',
      avatar_url: data.avatar_url || ''
    }
    setProfile(updatedProfile)
    setSavedProfile(updatedProfile)
    setAvatarFile(null)
    setAvatarPreviewUrl('')

    const storage = getAuthStorage()
    const token = getAuthToken()
    if (storage && token) storeAuthSession(storage, token, data)
  }, [])

  useEffect(() => () => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
  }, [avatarPreviewUrl])

  useEffect(() => () => {
    if (cropSourceUrl) URL.revokeObjectURL(cropSourceUrl)
  }, [cropSourceUrl])

  useEffect(() => {
    let active = true

    fetchProfile()
      .then(data => {
        if (active) applyProfile(data)
      })
      .catch(requestError => {
        if (active) {
          setLoadError(
            requestError.response?.data?.message ||
              'We could not load your account details. Please try again.'
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [applyProfile, fetchProfile])

  useEffect(() => {
    if (section !== 'activity') return undefined

    let active = true
    api.get('/user/sessions')
      .then(({ data }) => {
        if (active) setSessions(data.data || [])
      })
      .catch(requestError => {
        if (active) {
          setSessionsError(
            requestError.response?.data?.message ||
              'We could not load active sessions. Please try again.'
          )
        }
      })
      .finally(() => {
        if (active) setSessionsLoading(false)
      })

    return () => {
      active = false
    }
  }, [section])

  const chooseSection = nextSection => {
    if (nextSection === section) return
    if (nextSection === 'activity') {
      setSessionsLoading(true)
      setSessionsError('')
    }
    setSection(nextSection)
  }

  const retryProfileLoad = async () => {
    setRetryingProfile(true)

    try {
      applyProfile(await fetchProfile())
      setLoadError('')
    } catch (requestError) {
      setLoadError(
        requestError.response?.data?.message ||
          'We could not load your account details. Please try again.'
      )
    } finally {
      setRetryingProfile(false)
    }
  }

  const handleProfileChange = event => {
    setProfile(current => ({ ...current, [event.target.name]: event.target.value }))
    setProfileFieldErrors(current => ({ ...current, [event.target.name]: '' }))
    setProfileError('')
  }

  const handleAvatarSelection = event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setProfileError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileFieldErrors(current => ({
        ...current,
        avatar: 'Choose a JPG, PNG, or WebP image.'
      }))
      return
    }

    if (file.size > 2 * 1024 * 1024) {
      setProfileFieldErrors(current => ({
        ...current,
        avatar: 'Choose an image smaller than 2 MB.'
      }))
      return
    }

    setProfileFieldErrors(current => ({ ...current, avatar: '' }))
    setProfileError('')
    setCropSourceUrl(URL.createObjectURL(file))
  }

  const useCroppedAvatar = file => {
    setAvatarFile(file)
    setAvatarPreviewUrl(URL.createObjectURL(file))
    setCropSourceUrl('')
    toastSuccess('Photo cropped', 'Save Changes to apply it to your profile.')
  }

  const saveProfile = async event => {
    event.preventDefault()
    setSavingProfile(true)
    setProfileError('')
    setProfileFieldErrors({})

    const payload = {
      name: profile.name,
      username: profile.username || null,
      phone: profile.phone || null
    }

    try {
      let data
      if (avatarFile) {
        const formData = new FormData()
        formData.append('_method', 'PATCH')
        Object.entries(payload).forEach(([key, value]) => {
          formData.append(key, value ?? '')
        })
        formData.append('avatar', avatarFile)
        const response = await api.post('/user/profile', formData)
        data = response.data
      } else {
        const response = await api.patch('/user/profile', payload)
        data = response.data
      }

      applyProfile(data)
      toastSuccess('Profile saved', 'Your personal information has been updated.')
    } catch (requestError) {
      const errors = requestError.response?.data?.errors || {}
      setProfileFieldErrors({
        name: firstError(errors, 'name'),
        username: firstError(errors, 'username'),
        phone: firstError(errors, 'phone'),
        avatar: firstError(errors, 'avatar')
      })
      setProfileError(
        requestError.response?.data?.message ||
          'We could not save your personal information. Please try again.'
      )
    } finally {
      setSavingProfile(false)
    }
  }

  const handlePasswordChange = event => {
    setPassword(current => ({ ...current, [event.target.name]: event.target.value }))
    setPasswordFieldErrors(current => ({ ...current, [event.target.name]: '' }))
    setPasswordError('')
  }

  const updatePassword = async event => {
    event.preventDefault()
    setSavingPassword(true)
    setPasswordError('')
    setPasswordFieldErrors({})

    try {
      const { data } = await api.put('/user/password', password)
      setPassword({ current_password: '', password: '', password_confirmation: '' })
      toastSuccess('Password updated', data.message || 'Your password has been updated.')
    } catch (requestError) {
      const errors = requestError.response?.data?.errors || {}
      setPasswordFieldErrors({
        current_password: firstError(errors, 'current_password'),
        password: firstError(errors, 'password'),
        password_confirmation: firstError(errors, 'password_confirmation')
      })
      setPasswordError(
        requestError.response?.data?.message ||
          'We could not update your password. Please try again.'
      )
    } finally {
      setSavingPassword(false)
    }
  }

  const resendVerification = async () => {
    setResendingVerification(true)
    setVerificationError('')

    try {
      const { data } = await api.post('/auth/email/verification-notification', {
        email: profile.email
      })
      toastSuccess('Verification email', data.message)
    } catch (requestError) {
      setVerificationError(
        requestError.response?.status === 429
          ? 'Too many requests. Please wait before trying again.'
          : requestError.response?.data?.message ||
            'We could not send a verification email. Please try again.'
      )
    } finally {
      setResendingVerification(false)
    }
  }

  const signOutOtherSessions = async () => {
    setSigningOutOthers(true)
    setSessionsError('')

    try {
      const { data } = await api.delete('/user/sessions/others')
      const signedOutCount = Number(data.deleted || 0)
      setSessions(current => current.filter(session => session.is_current))
      toastSuccess(
        'Other sessions signed out',
        signedOutCount > 0
          ? `${signedOutCount} other ${signedOutCount === 1 ? 'session has' : 'sessions have'} been signed out.`
          : 'There were no other sessions to sign out.'
      )
      setConfirmSignOutOpen(false)
    } catch (requestError) {
      setSessionsError(
        requestError.response?.data?.message ||
          'We could not sign out other sessions. Please try again.'
      )
    } finally {
      setSigningOutOthers(false)
    }
  }

  const renderFieldError = (field, id) => profileFieldErrors[field] ? (
    <small id={id} className="buyer-account-settings-field-error">
      {profileFieldErrors[field]}
    </small>
  ) : null

  const renderSelectedSection = () => {
    if (loading) {
      return <PageLoader label="Loading your account settings" />
    }

    if (loadError) {
      return (
        <div className="buyer-account-settings-message error" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={retryProfileLoad} disabled={retryingProfile}>
            {retryingProfile ? 'Retrying...' : 'Try again'}
          </button>
        </div>
      )
    }

    if (section === 'personal') {
      return (
        <section className="buyer-account-settings-card" aria-labelledby="account-profile-heading">
          <div className="buyer-account-settings-card-heading">
            <div>
              <h2 id="account-profile-heading">Personal Information</h2>
              <p>Keep your account details up to date.</p>
            </div>
          </div>

          <form onSubmit={saveProfile}>
            <div className="buyer-account-settings-avatar-row">
              <div className="buyer-account-settings-avatar" aria-hidden="true">
                {avatarPreviewUrl || profile.avatar_url
                  ? <img src={avatarPreviewUrl || profile.avatar_url} alt="" />
                  : <span>{getInitials(profile.name)}</span>}
              </div>
              <label className="buyer-account-settings-upload">
                <span>Profile picture</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarSelection}
                  aria-describedby={profileFieldErrors.avatar ? 'account-avatar-error' : 'account-avatar-note'}
                />
                <small id="account-avatar-note">JPG, PNG, or WebP; up to 2 MB.</small>
                {renderFieldError('avatar', 'account-avatar-error')}
              </label>
            </div>

            <div className="buyer-account-settings-fields">
              <label>
                Full name
                <input
                  autoComplete="name"
                  name="name"
                  value={profile.name}
                  onChange={handleProfileChange}
                  maxLength={255}
                  required
                  aria-invalid={Boolean(profileFieldErrors.name)}
                  aria-describedby={profileFieldErrors.name ? 'account-name-error' : undefined}
                />
                {renderFieldError('name', 'account-name-error')}
              </label>

              <label>
                Username
                <input
                  autoComplete="username"
                  name="username"
                  value={profile.username}
                  onChange={handleProfileChange}
                  minLength={3}
                  maxLength={30}
                  placeholder="Choose a username"
                  aria-invalid={Boolean(profileFieldErrors.username)}
                  aria-describedby={profileFieldErrors.username ? 'account-username-error' : undefined}
                />
                {renderFieldError('username', 'account-username-error')}
              </label>

              <label>
                Email address
                <input
                  type="email"
                  value={profile.email}
                  readOnly
                  aria-describedby="account-email-note"
                />
                <small id="account-email-note" className="buyer-account-settings-field-note">
                  Your verified sign-in email cannot be changed here.
                </small>
              </label>

              <label>
                Phone number <span className="buyer-account-settings-optional">(optional)</span>
                <input
                  autoComplete="tel"
                  inputMode="numeric"
                  name="phone"
                  value={profile.phone}
                  onChange={handleProfileChange}
                  maxLength={11}
                  aria-invalid={Boolean(profileFieldErrors.phone)}
                  aria-describedby={profileFieldErrors.phone ? 'account-phone-error' : undefined}
                />
                {renderFieldError('phone', 'account-phone-error')}
              </label>
            </div>

            {profileError && <p className="buyer-account-settings-message error" role="alert">{profileError}</p>}
            <div className="buyer-account-settings-actions">
              <button type="submit" disabled={savingProfile}>
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </section>
      )
    }

    if (section === 'password') {
      return (
        <section className="buyer-account-settings-card" aria-labelledby="account-security-heading">
          <div className="buyer-account-settings-card-heading">
            <div>
              <h2 id="account-security-heading">Password &amp; Security</h2>
              <p>Use your current password to set a new one.</p>
            </div>
          </div>

          <form onSubmit={updatePassword}>
            <div className="buyer-account-settings-fields">
              <label>
                Current password
                <input
                  autoComplete="current-password"
                  type="password"
                  name="current_password"
                  value={password.current_password}
                  onChange={handlePasswordChange}
                  required
                  aria-invalid={Boolean(passwordFieldErrors.current_password)}
                  aria-describedby={passwordFieldErrors.current_password ? 'current-password-error' : undefined}
                />
                {passwordFieldErrors.current_password && <small id="current-password-error" className="buyer-account-settings-field-error">{passwordFieldErrors.current_password}</small>}
              </label>
              <label>
                New password
                <input
                  autoComplete="new-password"
                  type="password"
                  name="password"
                  value={password.password}
                  onChange={handlePasswordChange}
                  required
                  aria-invalid={Boolean(passwordFieldErrors.password)}
                  aria-describedby={passwordFieldErrors.password ? 'new-password-error' : undefined}
                />
                {passwordFieldErrors.password && <small id="new-password-error" className="buyer-account-settings-field-error">{passwordFieldErrors.password}</small>}
              </label>
              <label>
                Confirm new password
                <input
                  autoComplete="new-password"
                  type="password"
                  name="password_confirmation"
                  value={password.password_confirmation}
                  onChange={handlePasswordChange}
                  required
                  aria-invalid={Boolean(passwordFieldErrors.password_confirmation)}
                  aria-describedby={passwordFieldErrors.password_confirmation ? 'password-confirmation-error' : undefined}
                />
                {passwordFieldErrors.password_confirmation && <small id="password-confirmation-error" className="buyer-account-settings-field-error">{passwordFieldErrors.password_confirmation}</small>}
              </label>
            </div>

            {passwordError && <p className="buyer-account-settings-message error" role="alert">{passwordError}</p>}
            <div className="buyer-account-settings-actions">
              <button type="submit" disabled={savingPassword}>
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      )
    }

    if (section === 'verification') {
      return (
        <section className="buyer-account-settings-card" aria-labelledby="account-verification-heading">
          <div className="buyer-account-settings-card-heading">
            <div>
              <h2 id="account-verification-heading">Account Verification</h2>
              <p>Review the verification status for your contact details.</p>
            </div>
          </div>

          <div className="buyer-account-settings-verification-list">
            <div className="buyer-account-settings-verification-item">
              <div>
                <strong>Email address</strong>
                <span>{profile.email}</span>
              </div>
              <span className={`buyer-account-settings-badge ${profile.email_verified ? 'verified' : 'pending'}`}>
                {profile.email_verified ? 'Verified' : 'Not verified'}
              </span>
              {!profile.email_verified && (
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={resendingVerification}
                >
                  {resendingVerification ? 'Sending...' : 'Resend email'}
                </button>
              )}
            </div>

            <div className="buyer-account-settings-verification-item">
              <div>
                <strong>Phone number</strong>
                <span>{profile.phone || 'No phone number added'}</span>
              </div>
              <span className="buyer-account-settings-badge unavailable">Not available</span>
              <small>Phone verification is not currently supported.</small>
            </div>
          </div>

          {verificationError && <p className="buyer-account-settings-message error" role="alert">{verificationError}</p>}
        </section>
      )
    }

    const otherSessions = sessions.filter(session => !session.is_current)

    return (
      <section className="buyer-account-settings-card" aria-labelledby="account-activity-heading">
        <div className="buyer-account-settings-card-heading buyer-account-settings-activity-heading">
          <div>
            <h2 id="account-activity-heading">Login Activity</h2>
            <p>Active sign-ins for this account.</p>
          </div>
          <button
            type="button"
            className="buyer-account-settings-secondary-button"
            onClick={() => setConfirmSignOutOpen(true)}
            disabled={sessionsLoading || signingOutOthers || otherSessions.length === 0}
          >
            Sign out other sessions
          </button>
        </div>

        <p className="buyer-account-settings-field-note">
          Only active sessions are shown. Ended sign-in history is not stored.
        </p>

        {sessionsLoading && <p className="buyer-account-settings-status" role="status">Loading active sessions...</p>}
        {sessionsError && <p className="buyer-account-settings-message error" role="alert">{sessionsError}</p>}
        {!sessionsLoading && !sessionsError && sessions.length === 0 && (
          <p className="buyer-account-settings-status">No active sessions were found.</p>
        )}
        {!sessionsLoading && sessions.length > 0 && (
          <ul className="buyer-account-settings-session-list">
            {sessions.map(session => (
              <li key={session.id}>
                <div className="buyer-account-settings-session-icon" aria-hidden="true">
                  <MonitorSmartphone size={18} />
                </div>
                <div className="buyer-account-settings-session-details">
                  <strong>{getDeviceLabel(session)}</strong>
                  <span>Signed in {formatDate(session.created_at)}</span>
                  <span>Last active {formatDate(session.last_used_at)}</span>
                </div>
                <span className={`buyer-account-settings-badge ${session.is_current ? 'verified' : 'pending'}`}>
                  {session.is_current ? 'This device' : 'Active'}
                </span>
              </li>
            ))}
          </ul>
        )}

        <ConfirmationDialog
          isOpen={confirmSignOutOpen}
          onCancel={() => setConfirmSignOutOpen(false)}
          onConfirm={signOutOtherSessions}
          title="Sign out other sessions?"
          description="This will sign out all other devices and browsers using your account. This device will stay signed in."
          confirmLabel="Sign out others"
          busy={signingOutOthers}
        />
      </section>
    )
  }

  return (
    <div className="buyer-account-settings">
      <header className="buyer-account-settings-header">
        <div className="buyer-account-settings-icon" aria-hidden="true">
          <ShieldCheck size={21} />
        </div>
        <div>
          <p className="buyer-account-settings-eyebrow">YOUR ACCOUNT</p>
          <h1>Account settings</h1>
        </div>
      </header>

      <div className="buyer-account-settings-layout">
        <aside className="buyer-account-settings-sidebar" aria-label="Settings sections">
          <p className="buyer-account-settings-sidebar-title">Settings</p>
          <nav className="buyer-account-settings-nav">
            {sections.map(item => {
              const Icon = item.icon
              return (
                <button
                  type="button"
                  key={item.id}
                  className={section === item.id ? 'active' : ''}
                  aria-current={section === item.id ? 'page' : undefined}
                  onClick={() => chooseSection(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
          <label className="buyer-account-settings-mobile-select">
            <span>Settings section</span>
            <select value={section} onChange={event => chooseSection(event.target.value)}>
              {sections.map(item => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </label>
        </aside>

        <div className="buyer-account-settings-content" aria-live="polite">
          {renderSelectedSection()}
        </div>
      </div>
      {cropSourceUrl && (
        <AvatarCropDialog
          key={cropSourceUrl}
          imageUrl={cropSourceUrl}
          isOpen
          onCancel={() => setCropSourceUrl('')}
          onUse={useCroppedAvatar}
        />
      )}
    </div>
  )
}
