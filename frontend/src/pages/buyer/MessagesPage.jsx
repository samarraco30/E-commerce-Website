import { useLocation } from 'react-router-dom'
import ConversationInbox from '../../components/messaging/ConversationInbox'

export default function MessagesPage() {
  const { search } = useLocation()
  const searchParams = new URLSearchParams(search)
  const sellerId = searchParams.get('seller') || ''
  const sellerName = searchParams.get('shop') || ''

  return (
    <div className="buyer-messages-page">
      <ConversationInbox
        key={`${sellerId}:${sellerName}`}
        mode="buyer"
        initialSellerId={sellerId}
        initialSellerName={sellerName}
      />
    </div>
  )
}
