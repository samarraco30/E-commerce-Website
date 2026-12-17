import { Fragment, useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, RefreshCw, Search, Send, X } from 'lucide-react'
import api from '../../services/api'
import Alert from '../common/Alert'
import EmptyState from '../common/EmptyState'
import '../../styles/buyer/buyer-messages.css'

const requestErrorMessage = (error, fallback) =>
  error.response?.data?.message || fallback
const formatConversationTime = value => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' })
}
const formatMessageDay = value => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const dateLabel = date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
  if (date.toDateString() === today.toDateString()) return `Today · ${dateLabel}`
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday · ${dateLabel}`
  return dateLabel
}
const formatMessagePeso = value => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 2
}).format(Number(value || 0))

export default function ConversationInbox({
  mode = 'buyer',
  initialSellerId = '',
  initialSellerName = '',
  orders = [],
  onViewBuyerOrders = () => {},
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
  const [conversationSearch, setConversationSearch] = useState('')
  const [conversationFilter, setConversationFilter] = useState('all')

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
  const selectedBuyerId = activeConversation?.buyerId || selectedSummary?.buyerId
  const selectedBuyerOrder = isSeller && selectedBuyerId != null
    ? orders.find(order => String(order.buyer?.id) === String(selectedBuyerId))
    : null
  const unreadMessageCount = conversations.reduce(
    (total, conversation) => total + Number(conversation.unreadCount || 0),
    0
  )
  const visibleConversations = conversations.filter(conversation => {
    const matchesFilter = conversationFilter === 'all' || conversation.unreadCount > 0
    const query = conversationSearch.trim().toLowerCase()
    const matchesSearch = !query ||
      `${conversation.otherParticipantName} ${conversation.latestMessage?.body || ''}`.toLowerCase().includes(query)
    return matchesFilter && matchesSearch
  })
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
      {conversationsError && (
        <Alert type="error" title="Unable to load messages">
          {conversationsError}
        </Alert>
      )}

      <div className={`conversation-inbox-layout${compact ? ' is-compact' : ''}`}>
        {!compact && (
          <aside className="conversation-list-panel" aria-label="Conversations">
          {isSeller ? (
            <div className="conversation-seller-list-header">
              <div className="conversation-list-heading">
                <h2>Inbox</h2>
                <span>{unreadMessageCount} unread</span>
                <button
                  type="button"
                  className="conversation-refresh-button"
                  onClick={refreshConversations}
                  disabled={conversationsLoading}
                  aria-label="Refresh conversations"
                  title="Refresh conversations"
                >
                  <RefreshCw size={14} className={conversationsLoading ? 'is-spinning' : ''} />
                </button>
              </div>
              <label className="conversation-search">
                <Search size={14} aria-hidden="true" />
                <span className="visually-hidden">Search conversations</span>
                <input
                  type="search"
                  value={conversationSearch}
                  onChange={event => setConversationSearch(event.target.value)}
                  placeholder="Search conversations"
                />
              </label>
              <div className="conversation-filter-tabs" role="group" aria-label="Filter conversations">
                <button
                  type="button"
                  className={conversationFilter === 'all' ? 'active' : ''}
                  aria-pressed={conversationFilter === 'all'}
                  onClick={() => setConversationFilter('all')}
                >
                  All messages
                </button>
                <button
                  type="button"
                  className={conversationFilter === 'unread' ? 'active' : ''}
                  aria-pressed={conversationFilter === 'unread'}
                  onClick={() => setConversationFilter('unread')}
                >
                  Unread ({unreadMessageCount})
                </button>
              </div>
            </div>
          ) : (
            <div className="conversation-list-heading">
              <h2>Chats</h2>
              <button
                type="button"
                className="conversation-refresh-button"
                aria-label="Refresh conversations"
                onClick={refreshConversations}
                disabled={conversationsLoading}
              >
                <RefreshCw size={16} className={conversationsLoading ? 'is-spinning' : ''} />
                Refresh
              </button>
            </div>
          )}

          {conversationsLoading && conversations.length === 0 ? (
            <p className="conversation-list-status">Loading conversations...</p>
          ) : conversations.length ? (
            visibleConversations.length ? (
              <div className={`conversation-list${isSeller ? ' conversation-list-seller' : ''}`}>
              {visibleConversations.map(conversation => (
                <button
                  type="button"
                  key={conversation.id}
                  className={`conversation-list-item${isSeller ? ' conversation-list-item-seller' : ''} ${selectedConversationId === conversation.id ? 'active' : ''}`}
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
                  {!isSeller && <span className="conversation-list-avatar"><MessageCircle size={17} /></span>}
                  <span className="conversation-list-copy">
                    <span className="conversation-list-meta">
                      <strong>{conversation.otherParticipantName}</strong>
                      {isSeller && <time>{formatConversationTime(conversation.lastMessageAt)}</time>}
                    </span>
                    <small>{conversation.latestMessage?.body || 'No messages yet'}</small>
                  </span>
                  {conversation.unreadCount > 0 && isSeller && (
                    <span className="conversation-unread-dot" aria-label={`${conversation.unreadCount} unread messages`} />
                  )}
                  {conversation.unreadCount > 0 && !isSeller && (
                    <span className="conversation-unread-count" aria-label={`${conversation.unreadCount} unread messages`}>
                      {conversation.unreadCount}
                    </span>
                  )}
                </button>
              ))}
              </div>
            ) : (
              <p className="conversation-list-status">No conversations match your search.</p>
            )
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
                    {isSelectedConversationLoading && messages.length === 0 ? (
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
            conversationsLoading && conversations.length === 0 ? (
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
              <header className={`conversation-detail-heading${isSeller ? ' conversation-detail-heading-seller' : ''}`}>
                <div>
                  <h2>{activeConversation?.otherParticipantName || selectedSummary?.otherParticipantName || 'Conversation'}</h2>
                  <p>
                    {isSeller
                      ? 'Buyer conversation'
                      : activeConversation?.shopName || selectedSummary?.shopName}
                  </p>
                </div>
                {isSeller ? (
                  <button
                    type="button"
                    className="conversation-view-orders"
                    onClick={() => onViewBuyerOrders(activeConversation?.otherParticipantName || selectedSummary?.otherParticipantName)}
                  >
                    View buyer orders <span aria-hidden="true">→</span>
                  </button>
                ) : (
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
                )}
              </header>

              {isSeller && selectedBuyerOrder && (
                <article className="conversation-order-summary">
                  <div className="conversation-order-summary-heading">
                    <strong>Order {selectedBuyerOrder.id}</strong>
                    <span>{selectedBuyerOrder.status}</span>
                  </div>
                  <p>
                    {selectedBuyerOrder.items?.slice(0, 2).map(item =>
                      `${item.quantity} × ${item.name}`
                    ).join(' · ')}
                    {selectedBuyerOrder.items?.length > 2 ? ` · +${selectedBuyerOrder.items.length - 2} more` : ''}
                  </p>
                  <small>
                    {formatMessagePeso(Number(selectedBuyerOrder.subtotal || 0) - Number(selectedBuyerOrder.discountAmount || 0))}
                  </small>
                </article>
              )}

              {messagesError && <Alert type="error">{messagesError}</Alert>}
              <div className={`conversation-message-list${isSeller ? ' conversation-message-list-seller' : ''}`} aria-live="polite">
                {isSelectedConversationLoading && messages.length === 0 ? (
                  <p className="conversation-list-status">Loading messages...</p>
                ) : messages.length ? (
                  messages.map((message, index) => {
                    const dayLabel = formatMessageDay(message.sentAt)
                    const previousDayLabel = index > 0 ? formatMessageDay(messages[index - 1].sentAt) : ''
                    const sentDate = new Date(message.sentAt)
                    const sentTime = Number.isNaN(sentDate.getTime())
                      ? ''
                      : sentDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                    return (
                      <Fragment key={message.id}>
                        {dayLabel && dayLabel !== previousDayLabel && (
                          <div className="conversation-day-divider"><span>{dayLabel}</span></div>
                        )}
                        <article className={`conversation-message${message.isMine ? ' mine' : ''}${isSeller ? ' conversation-message-seller' : ''}`}>
                          {!isSeller && <strong>{message.isMine ? 'You' : message.senderName}</strong>}
                          <p>{message.body}</p>
                          <time dateTime={message.sentAt}>
                            {sentTime}{isSeller && message.isMine && message.readAt ? ' · Read' : ''}
                          </time>
                        </article>
                      </Fragment>
                    )
                  })
                ) : (
                  <p className="conversation-list-status">No messages in this conversation yet.</p>
                )}
              </div>

              <form className={`conversation-reply-form${isSeller ? ' conversation-reply-form-seller' : ''}`} onSubmit={sendMessage}>
                <label className="visually-hidden" htmlFor="conversation-reply">
                  Write a message
                </label>
                <textarea
                  id="conversation-reply"
                  value={messageText}
                  onChange={event => setMessageText(event.target.value)}
                  onKeyDown={event => {
                    if (isSeller && event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  maxLength={5000}
                  rows={isSeller ? 2 : 3}
                  placeholder={isSeller ? 'Type your reply...' : 'Write a message...'}
                  required
                />
                <div className="conversation-reply-footer">
                  {isSeller && <small>Enter to send · Shift + Enter for a new line</small>}
                  <button
                    type="submit"
                    className="conversation-send-button"
                    disabled={sending || !messageText.trim()}
                  >
                    {!isSeller && <Send size={16} />}
                    {sending ? 'Sending...' : isSeller ? 'Send message' : 'Send'}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </section>
  )
}
