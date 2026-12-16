import { useEffect, useSyncExternalStore } from 'react'
import { SHOP, SHOP_ITEMS } from '../constants/shopItems'
import { fetchJewelBox } from '../services/jewelBoxApi'

// The shop's pieces come from the API (edited on the admin page). The last
// copy is kept on the device so the shop and the dashboard banner show at once,
// even offline. Before the first load, the pieces bundled with the app are used.
const CACHE_KEY = 'attend75.jewelBox.v1'
const REFRESH_MS = 60 * 1000

function isShop(data) {
  return Boolean(data && Array.isArray(data.items) && data.contact && typeof data.contact === 'object')
}

function readCache() {
  try {
    const data = JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null')
    return isShop(data) ? data : null
  } catch {
    return null
  }
}

let snapshot = readCache() || { contact: SHOP.contact, items: SHOP_ITEMS }
let inflight = null
let fetchedAt = 0
const listeners = new Set()

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function refreshJewelBox() {
  if (inflight) return inflight
  inflight = fetchJewelBox()
    .then((data) => {
      if (!isShop(data)) return
      snapshot = { contact: data.contact, items: data.items }
      try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot)) } catch { /* storage full or blocked */ }
      listeners.forEach((listener) => listener())
    })
    .catch(() => { /* keep showing the last copy */ })
    .finally(() => {
      inflight = null
      fetchedAt = Date.now()
    })
  return inflight
}

/** { contact, items } for The Jewel Box, refreshed from the API at most once a minute. */
export default function useJewelBox() {
  const data = useSyncExternalStore(subscribe, () => snapshot)
  useEffect(() => {
    if (Date.now() - fetchedAt > REFRESH_MS) refreshJewelBox()
  }, [])
  return data
}
