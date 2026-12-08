import { getVapidPublicKey, registerFCMToken, subscribePush, unsubscribePush } from '../../services/pushApi'
import { getFCMToken } from '../../services/firebaseMessaging'

const registeredWebPush = new Map()
const registeredFCM = new Map()

// Set when the student turns notifications off on this device, so automatic
// re-registration on app load does not silently turn them back on.
const OPT_OUT_KEY = 'attend75.push.optedOut'

export function isPushOptedOut() {
  try { return window.localStorage.getItem(OPT_OUT_KEY) === '1' } catch { return false }
}

export function setPushOptedOut(optedOut) {
  try {
    if (optedOut) window.localStorage.setItem(OPT_OUT_KEY, '1')
    else window.localStorage.removeItem(OPT_OUT_KEY)
  } catch { /* storage unavailable */ }
  registeredWebPush.clear()
  registeredFCM.clear()
}

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const rawData = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(rawData, (character) => character.charCodeAt(0))
}

export function isIOSDevice() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandalonePWA() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
}

function getDeviceInfo() {
  if (/Android/i.test(navigator.userAgent)) return 'Android'
  if (isIOSDevice()) return 'iOS'
  if (/Mac/i.test(navigator.userAgent)) return 'macOS'
  if (/Windows/i.test(navigator.userAgent)) return 'Windows'
  if (/Linux/i.test(navigator.userAgent)) return 'Linux'
  return 'Unknown'
}

function hasMatchingVapidKey(subscription, expectedKey) {
  const existingKey = subscription?.options?.applicationServerKey
  if (!existingKey) return true
  const bytes = new Uint8Array(existingKey)
  return bytes.length === expectedKey.length && bytes.every((value, index) => value === expectedKey[index])
}

async function createSubscription(registration, applicationServerKey) {
  try {
    return await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  } catch {
    try {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const activeRegistration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => window.setTimeout(() => reject(new Error('SW activation timeout')), 5000)),
      ])
      return await activeRegistration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    } catch {
      throw { code: 'SUBSCRIBE_FAILED' }
    }
  }
}

async function registerBrowserSubscription(token, subscription, deviceInfo) {
  const value = subscription.toJSON()
  if (!value.endpoint || !value.keys?.p256dh || !value.keys?.auth) {
    throw new Error('Browser returned an incomplete push subscription')
  }
  if (registeredWebPush.get(token) === value.endpoint) return true
  await subscribePush({
    token,
    endpoint: value.endpoint,
    keys: { p256dh: value.keys.p256dh, auth: value.keys.auth },
    deviceInfo,
  })
  registeredWebPush.set(token, value.endpoint)
  return true
}

async function registerFCMForSession(token, deviceInfo, endpoint) {
  try {
    const fcmToken = await getFCMToken()
    if (!fcmToken) return false
    if (registeredFCM.get(token) === fcmToken) return true
    // The endpoint tells the server which device row this token belongs to.
    const result = await registerFCMToken({ token, fcmToken, deviceInfo, endpoint })
    if (!result?.updated) return false // no device row stored it; try again next load
    registeredFCM.set(token, fcmToken)
    return true
  } catch (error) {
    console.warn('[FCM] Token registration failed:', error?.message || error)
    return false
  }
}

async function replaceStaleSubscription(token, subscription) {
  try {
    await unsubscribePush({ token, endpoint: subscription.endpoint })
    registeredWebPush.delete(token)
  } catch (error) {
    console.warn('[Push] Stale endpoint cleanup failed:', error?.message || error)
  }
  await subscription.unsubscribe()
}

export async function requestPushSubscription(token) {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    if (isIOSDevice()) throw { code: 'IOS_INSTALL_REQUIRED' }
    throw { code: 'UNSUPPORTED' }
  }
  if (isIOSDevice() && !isStandalonePWA()) throw { code: 'IOS_INSTALL_REQUIRED' }
  if (await Notification.requestPermission() !== 'granted') throw { code: 'PERMISSION_DENIED' }
  setPushOptedOut(false) // the student explicitly turned notifications on

  const { publicKey } = await getVapidPublicKey()
  if (!publicKey) throw { code: 'UNSUPPORTED', detail: 'Server VAPID key not configured' }

  const registration = await navigator.serviceWorker.ready
  const applicationServerKey = urlBase64ToUint8Array(publicKey)
  let subscription = await registration.pushManager.getSubscription()
  let created = false

  if (subscription && !hasMatchingVapidKey(subscription, applicationServerKey)) {
    await replaceStaleSubscription(token, subscription)
    subscription = null
  }
  if (!subscription) {
    subscription = await createSubscription(registration, applicationServerKey)
    created = true
  }

  try {
    const result = await registerBrowserSubscription(token, subscription, getDeviceInfo())
    await registerFCMForSession(token, getDeviceInfo(), subscription.endpoint)
    window.dispatchEvent(new CustomEvent('attend75:push-state-changed', { detail: { enabled: true } }))
    return result
  } catch (error) {
    if (created) {
      try { await subscription.unsubscribe() } catch { /* best effort rollback */ }
    }
    if (error?.status === 401) throw { code: 'SESSION_EXPIRED', status: 401 }
    throw { code: 'BACKEND_ERROR', status: error?.status, detail: error?.message }
  }
}

export async function isPushSubscribed() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false
  if (isIOSDevice() && !isStandalonePWA()) return false
  try {
    const registration = await navigator.serviceWorker.ready
    return Boolean(await registration.pushManager.getSubscription())
  } catch {
    return false
  }
}

export async function ensurePushRegistered(token) {
  if (!token || !('Notification' in window) || Notification.permission !== 'granted') return false
  if (isPushOptedOut()) return false
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false
  if (isIOSDevice() && !isStandalonePWA()) return false

  const deviceInfo = getDeviceInfo()
  let webPushRegistered = false
  let endpoint = null
  try {
    const registration = await navigator.serviceWorker.ready
    const { publicKey } = await getVapidPublicKey()
    if (publicKey) {
      const applicationServerKey = urlBase64ToUint8Array(publicKey)
      let subscription = await registration.pushManager.getSubscription()
      let created = false
      if (subscription && !hasMatchingVapidKey(subscription, applicationServerKey)) {
        await replaceStaleSubscription(token, subscription)
        subscription = null
      }
      if (!subscription) {
        subscription = await createSubscription(registration, applicationServerKey)
        created = true
      }
      endpoint = subscription.endpoint
      try {
        webPushRegistered = await registerBrowserSubscription(token, subscription, deviceInfo)
      } catch (error) {
        if (created) {
          try { await subscription.unsubscribe() } catch { /* best effort rollback */ }
        }
        throw error
      }
    }
  } catch (error) {
    console.warn('[Push] Automatic registration failed:', error?.message || error)
  }

  const fcmRegistered = await registerFCMForSession(token, deviceInfo, endpoint)
  return webPushRegistered || fcmRegistered
}

export function getNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}
