import React from 'react'
import ReactDOM from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from './App'
import { CartProvider } from './context/CartContext.jsx'
import { NavigationProtectionProvider } from './context/NavigationProtectionContext.jsx'
import { WishlistProvider } from './context/WishlistContext.jsx'
import { ToastProvider } from './context/ToastContext.jsx'
import './styles/variables.css'
import './styles/design-system.css'
import './index.css'

const router = createBrowserRouter([{
  path: '*',
  element: (
    <NavigationProtectionProvider>
      <ToastProvider>
        <WishlistProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    </NavigationProtectionProvider>
  )
}])

document.addEventListener('error', event => {
  const image = event.target
  if (!(image instanceof HTMLImageElement) || image.dataset.fallbackApplied) {
    return
  }

  image.dataset.fallbackApplied = 'true'
  image.src = image.dataset.fallbackSrc || '/images/product-image-unavailable.svg'
}, true)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>
)