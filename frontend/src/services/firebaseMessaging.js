import { deleteToken, getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging'
import { getApps, initializeApp } from 'firebase/app'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: 'attend75-534c2.firebasestorage.app',
  messagingSenderId: '222443696612',
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: 'G-0KMX1ZR6SM',
}
const FCM_VAPID_KEY = 'BIPcJq_HqbuQxq2KwQX1X44yAAgEQHWNaXeXSunpnA_guAHdd0IsJ_zr1A4y27VPHvTFiEoHCQmEqbdH3Aglz4I'
let messagingInstance = null

function getFirebaseMessaging() {
  if (messagingInstance) return messagingInstance
  let app = getApps().find((candidate) => candidate.name === 'messaging-app')
  if (!app) app = initializeApp(firebaseConfig, 'messaging-app')
  messagingInstance = getMessaging(app)
  return messagingInstance
}

export async function getFCMToken() {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return null
    if (!await isSupported()) return null
    return await getToken(getFirebaseMessaging(), { vapidKey: FCM_VAPID_KEY }) || null
  } catch {
    return null
  }
}

export async function deleteFCMToken() {
  try {
    if (!await isSupported()) return true
    return await deleteToken(getFirebaseMessaging())
  } catch {
    return false
  }
}

export async function onForegroundMessage(callback) {
  try {
    if (!await isSupported()) return () => {}
    return onMessage(getFirebaseMessaging(), callback)
  } catch {
    return () => {}
  }
}
