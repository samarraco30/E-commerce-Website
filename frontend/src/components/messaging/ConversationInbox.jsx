import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, RefreshCw, Send, X } from 'lucide-react'
import api from '../../services/api'
import Alert from '../common/Alert'
import EmptyState from '../common/EmptyState'
import '../../styles/buyer/buyer-messages.css'

const requestErrorMessage = (error, fallback) =>
  error.response?.data?.message || fallback

export default function ConversationInbox({
  mode = 'buyer',
  initialSellerId = '',
  initialSellerName = '',
  compact = false,
  onClose = () => {}
}) {
  const isSeller = mode === 'seller'
  const navigate = useNavigate()
  const [conversations, setConversations] = useState([])
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [conversationsError, setConversationsError] = useState('')
  const [selectedConversationId, setSelectedConversationId] = useState(null)
  const [activeConversation, setActiveConversation] = useState(null)
  const [loadedConversationId, setLoadedConversationId] = useState(null)
  const [messages, setMessages] = useState([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [messagesError, setMessagesError] = useState('')
  const [messageText, setMessageText] = useState('')
  const [sending, setSending] = useState(false)
  const [threadVersion, setThreadVersion] = useState(0)
  const [selectedSellerId] = useState(initialSellerId)
  const [startingConversation, setStartingConversation] = useState(false)
  const [startError, setStartError] = useState('')

  const updateConversationList = useCallback(nextConversations => {
    setConversations(nextConversations)
    const matchingConversation = initialSellerId
      ? nextConversations.find(item =>
          String(item.sellerApplicationId) === String(initialSellerId)
        )
      : null
    setSelectedConversationId(currentId =>
      matchingConversation?.id ??
      (initialSellerId
        ? null
        : nextConversations.some(item => item.id === currentId)
          ? currentId
          : nextConversations[0]?.id ?? null)
    )
  }, [initialSellerId])

  const loadConversations = useCallback(async () => {
    try {
      const { data } = await api.get('/messages')
      updateConversationList(data.data)
    } catch (requestError) {
      setConversationsError(requestErrorMessage(
        requestError,
        'We could not load your conversations. Please try again.'
      ))
    } finally {
      setConversationsLoading(false)
    }
  }, [updateConversationList])

  const refreshConversations = () => {
    setConversationsLoading(true)
    setConversationsError('')
    loadConversations()
  }

  useEffect(() => {
    let active = true
    api.get('/messages')
      .then(({ data }) => {
        if (active) updateConversationList(data.data)
      })
      .catch(requestError => {
        if (active) {
          setConversationsError(requestErrorMessage(
            requestError,
            'We could not load your conversations. Please try again.'
          ))
        }
      })
      .finally(() => {
        if (active) setConversationsLoading(false)
      })

    return () => {
      active = false
    }
  }, [updateConversationList])

  useEffect(() => {
    if (selectedConversationId == null) return undefined

    let active = true

    api.get(`/messages/${selectedConversationId}`)
      .then(({ data }) => {
        if (!active) return
        setActiveConversation(data.data.conversation)
        setMessages(data.data.messages)
        setLoadedConversationId(selectedConversationId)
        setConversations(current => current.map(conversation => (
          conversation.id === selectedConversationId
            ? { ...conversation, unreadCount: 0 }
            : conversation
        )))
      })
      .catch(requestError => {
        if (active) {
          setLoadedConversationId(selectedConversationId)
          setActiveConversation(null)
          setMessages([])
          setMessagesError(requestErrorMessage(
            requestError,
            'This conversation could not be loaded. Please try again.'
          ))
        }
      })
      .finally(() => {
        if (active) setMessagesLoading(false)
      })

    return () => {
      active = false
    }
  }, [selectedConversationId, threadVersion])

  const sendMessage = async event => {
    event.preventDefault()
    if (!selectedConversationId || !messageText.trim()) return

    setSending(true)
    setMessagesError('')

    try {
      await api.post(`/messages/${selectedConversationId}/messages`, {
        body: messageText.trim()
      })
      setMessageText('')
      setMessagesLoading(true)
      setThreadVersion(version => version + 1)
      await loadConversations()
    } catch (requestError) {
      setMessagesError(requestErrorMessage(
        requestError,
        'Your message could not be sent. Please try again.'
      ))
    } finally {
      setSending(false)
    }
  }

  const startConversation = async event => {
    event.preventDefault()
    if (!selectedSellerId || !messageText.trim()) return

    setStartingConversation(true)
    setStartError('')

    try {
      const { data } = await api.post('/messages', {
        sellerApplicationId: Number(selectedSellerId),
        body: messageText.trim()
      })
      setMessageText('')
      setMessagesLoading(true)
      setSelectedConversationId(data.data.conversation.id)
      await loadConversations()
    } catch (requestError) {
      setStartError(requestErrorMessage(
        requestError,
        'Your conversation could not be started. Please try again.'
      ))
    } finally {
      setStartingConversation(false)
    }
  }

  const selectedSummary = conversations.find(
    conversation => conversation.id === selectedConversationId
  )
  const isSelectedConversationLoading = selectedConversationId != null &&
    (messagesLoading || loadedConversationId !== selectedConversationId)

  return (
    <section className={`conversation-inbox conversation-inbox-${mode}${compact ? ' conversation-inbox-compact' : ''}`}>
      {compact && (
        <header className="conversation-compact-heading">
          <span className="conversation-compact-avatar" aria-hidden="true">
            {initialSellerName.trim().charAt(0).toUpperCase() || <MessageCircle size={18} />}
          </span>
          <span className="conversation-compact-heading-copy">
            <strong>
              {activeConversation?.shopName ||
                selectedSummary?.shopName ||
                initialSellerName ||
                'Seller'}
            </strong>
            <small>Message seller</small>
          </span>
          <button
            type="button"
            className="conversation-compact-close"
            onClick={onClose}
            aria-label="Close chat"
          >
            <X size={21} />
          </button>
        </header>
      )}
      {isSeller && (
        <header className="conversation-inbox-heading">
          <div>
            <span className="conversation-eyebrow">SHOP COMMUNICATIONS</span>
            <h1>Messages</h1>
            <p>Reply to questions from buyers.</p>
          </div>
          <button
            type="button"
            className="conversation-refresh-button"
            onClick={refreshConversations}
            disabled={conversationsLoading}
          >
            <RefreshCw size={16} className={conversationsLoading ? 'is-spinning' : ''} />
            Refresh
          </button>
        </header>
      )}

      {conversationsError && (
        <Alert type="error" title="Unable to load messages">
          {conversationsError}
        </Alert>
      )}

      <div className={`conversation-inbox-layout${compact ? ' is-compact' : ''}`}>
        {!compact && (
          <aside className="conversation-list-panel" aria-label="Conversations">
          <div className="conversation-list-heading">
            <h2>Chats</h2>
            {!isSeller && (
              <button
                type="button"
                className="conversation-refresh-button"
                onClick={refreshConversations}
                disabled={conversationsLoading}
              >
                <RefreshCw size={16} className={conversationsLoading ? 'is-spinning' : ''} />
                Refresh
              </button>
            )}
          </div>

          {conversationsLoading && conversations.length === 0 ? (
            <p className="conversation-list-status">Loading conversations...</p>
          ) : conversations.length ? (
            <div className="conversation-list">
              {conversations.map(conversation => (
                <button
                  type="button"
                  key={conversation.id}
                  className={`conversation-list-item ${selectedConversationId === conversation.id ? 'active' : ''}`}
                  aria-pressed={selectedConversationId === conversation.id}
                  onClick={() => {
                    if (selectedConversationId === conversation.id) {
                      setMessagesError('')
                      setMessagesLoading(true)
                      setThreadVersion(version => version + 1)
                    } else {
                      setActiveConversation(null)
                      setMessages([])
                      setMessagesError('')
                      setSelectedConversationId(conversation.id)
                    }
                  }}
                >
                  <span className="conversation-list-avatar">
                    <MessageCircle size={17} />
                  </span>
                  <span className="conversation-list-copy">
                    <strong>{conversation.otherParticipantName}</strong>
                    <small>{conversation.latestMessage?.body || 'No messages yet'}</small>
                  </span>
                  {conversation.unreadCount > 0 && (
                    <span className="conversation-unread-count" aria-label={`${conversation.unreadCount} unread messages`}>
                      {conversation.unreadCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <p className="conversation-list-status">No conversations yet.</p>
          )}
          </aside>
        )}

        <section className="conversation-detail-panel" aria-label="Message conversation">
          {compact ? (
            <>
              {selectedConversationId == null ? (
                <div className="conversation-message-list" aria-live="polite">
                  {conversationsLoading ? (
                    <p className="conversation-list-status">Loading conversation...</p>
                  ) : (
                    <p className="conversation-compact-empty">
                      Start a conversation with {initialSellerName || 'this seller'}.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {messagesError && <Alert type="error">{messagesError}</Alert>}
                  <div className="conversation-message-list" aria-live="polite">
                    {isSelectedConversationLoading ? (
                      <p className="conversation-list-status">Loading messages...</p>
                    ) : messages.length ? (
                      messages.map(message => (
                        <article
                          className={`conversation-message ${message.isMine ? 'mine' : ''}`}
                          key={message.id}
                        >
                          <strong>{message.isMine ? 'You' : message.senderName}</strong>
                          <p>{message.body}</p>
                          <time dateTime={message.sentAt}>
                            {new Date(message.sentAt).toLocaleString()}
                          </time>
                        </article>
                      ))
                    ) : (
                      <p className="conversation-list-status">No messages in this conversation yet.</p>
                    )}
                  </div>
                </>
              )}
              {startError && <Alert type="error">{startError}</Alert>}
              <form
                className="conversation-compact-reply-form"
                onSubmit={selectedConversationId == null ? startConversation : sendMessage}
              >
                <label className="visually-hidden" htmlFor="compact-conversation-reply">
                  Send a message to the seller
                </label>
                <input
                  id="compact-conversation-reply"
                  type="text"
                  value={messageText}
                  onChange={event => setMessageText(event.target.value)}
                  maxLength={5000}
                  placeholder="Send message to seller..."
                  required
                />
                <button
                  type="submit"
                  className="conversation-compact-send"
                  disabled={
                    conversationsLoading ||
                    sending ||
                    startingConversation ||
                    !messageText.trim()
                  }
                  aria-label="Send message"
                  title="Send message"
                >
                  <Send size={20} />
                </button>
              </form>
            </>
          ) : selectedConversationId == null ? (
            conversationsLoading ? (
              <p className="conversation-list-status">Loading your conversations...</p>
            ) : initialSellerId && !isSeller ? (
              <form className="conversation-new-form" onSubmit={startConversation}>
                <h2>Message {initialSellerName || 'seller'}</h2>
                <p>Your message will start a conversation with this seller.</p>
                {startError && <Alert type="error">{startError}</Alert>}
                <label>
                  Message
                  <textarea
                    value={messageText}
                    onChange={event => setMessageText(event.target.value)}
                    maxLength={5000}
                    rows={5}
                    placeholder="Write your message..."
                    required
                  />
                </label>
                <button
                  type="submit"
                  className="conversation-send-button"
                  disabled={startingConversation || !messageText.trim()}
                >
                  <Send size={16} />
                  {startingConversation ? 'Sending...' : 'Send message'}
                </button>
              </form>
            ) : isSeller ? (
              <EmptyState
                kind="general"
                icon={MessageCircle}
                title="No conversations yet"
                message="When a buyer messages your shop, the conversation will appear here."
                className="conversation-empty-state"
              />
            ) : (
              <EmptyState
                kind="general"
                icon={MessageCircle}
                title="No conversations yet"
                message="You haven't started a conversation with any seller yet. Open a product and choose Message seller to get started."
                actionLabel="Browse products"
                action={() => navigate('/buyer/products')}
                className="conversation-empty-state"
              />
            )
          ) : (
            <>
              <header className="conversation-detail-heading">
                <div>
                  <h2>{activeConversation?.otherParticipantName || selectedSummary?.otherParticipantName || 'Conversation'}</h2>
                  <p>
                    {isSeller
                      ? 'Buyer conversation'
                      : activeConversation?.shopName || selectedSummary?.shopName}
                  </p>
                </div>
                <button
                  type="button"
                  className="conversation-refresh-button"
                  onClick={() => {
                    setMessagesError('')
                    setMessagesLoading(true)
                    setThreadVersion(version => version + 1)
                  }}
                  disabled={isSelectedConversationLoading}
                  aria-label="Refresh messages"
                >
                  <RefreshCw size={16} className={isSelectedConversationLoading ? 'is-spinning' : ''} />
                  Refresh
                </button>
              </header>

              {messagesError && <Alert type="error">{messagesError}</Alert>}
              <div className="conversation-message-list" aria-live="polite">
                {isSelectedConversationLoading ? (
                  <p className="conversation-list-status">Loading messages...</p>
                ) : messages.length ? (
                  messages.map(message => (
                    <article
                      className={`conversation-message ${message.isMine ? 'mine' : ''}`}
                      key={message.id}
                    >
                      <strong>{message.isMine ? 'You' : message.senderName}</strong>
                      <p>{message.body}</p>
                      <time dateTime={message.sentAt}>
                        {new Date(message.sentAt).toLocaleString()}
                      </time>
                    </article>
                  ))
                ) : (
                  <p className="conversation-list-status">No messages in this conversation yet.</p>
                )}
              </div>

              <form className="conversation-reply-form" onSubmit={sendMessage}>
                <label className="visually-hidden" htmlFor="conversation-reply">
                  Write a message
                </label>
                <textarea
                  id="conversation-reply"
                  value={messageText}
                  onChange={event => setMessageText(event.target.value)}
                  maxLength={5000}
                  rows={3}
                  placeholder="Write a message..."
                  required
                />
                <button
                  type="submit"
                  className="conversation-send-button"
                  disabled={sending || !messageText.trim()}
                >
                  <Send size={16} />
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </section>
  )
}
