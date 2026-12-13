import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import 'katex/dist/katex.min.css'
import App from './App.jsx'
import { AppStateProvider } from './store/AppStateProvider'
import { initServiceWorker } from './pwa/registerSW'
import { initOfflineQueueSync } from './services/offlineQueue'
import { onForegroundMessage } from './services/firebaseMessaging'
import { submitFeedback, submitRating, trackFeatureUsageEvent } from './services/attendanceApi'

function getSafeAppPath(rawUrl) {
  try {
    const url = new URL(rawUrl, window.location.origin)
    const isAppPath = url.pathname === '/app' || url.pathname.startsWith('/app/')
    if (url.origin !== window.location.origin || !isAppPath) return '/app/dashboard'
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return '/app/dashboard'
  }
}

initServiceWorker()

if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  navigator.serviceWorker.ready.then((registration) => registration.update())
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type !== 'NOTIFICATION_CLICK' || !event.data.url) return
    const targetPath = getSafeAppPath(event.data.url)
    const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (currentPath !== targetPath) {
      window.history.pushState({}, '', targetPath)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  })
}

let stopForegroundMessages = () => {}
onForegroundMessage(async (payload) => {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || Notification.permission !== 'granted') return
  try {
    const data = payload.data || {}
    const notification = payload.notification || {}
    const registration = await navigator.serviceWorker.ready
    await registration.showNotification(notification.title || data.title || 'Attend75', {
      body: notification.body || data.body || 'You have a new update',
      icon: notification.icon || data.icon || '/icons/icon-192.png',
      badge: data.badge || '/icons/badge-72.png',
      data: {
        deepLink: getSafeAppPath(data.deepLink || data.link || '/app/dashboard'),
        category: data.category || 'broadcast',
      },
      tag: data.dedupeKey
        ? `attend75-${data.dedupeKey}`
        : (data.notificationId || data.messageId || payload.messageId || `attend75-foreground-${data.category || 'broadcast'}-${Date.now()}`),
      renotify: false,
    })
  } catch (error) {
    console.warn('[FCM] Could not display foreground notification:', error?.message || error)
  }
}).then((unsubscribe) => {
  stopForegroundMessages = unsubscribe
})

if (import.meta.hot) import.meta.hot.dispose(() => stopForegroundMessages())

initOfflineQueueSync(async (type, payload) => {
  switch (type) {
    case 'feedback':
      await submitFeedback(payload.message, payload.userName, payload.token)
      break
    case 'rating':
      await submitRating(payload.token, payload.rating)
      break
    case 'feature-usage':
      await trackFeatureUsageEvent(payload)
      break
    default:
      break
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </StrictMode>,
)
