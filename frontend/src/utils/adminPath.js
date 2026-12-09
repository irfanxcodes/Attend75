/** The admin console lives under /bunk (/bunk, /bunk/login, /bunk-monitor). */
export function isAdminPath(pathname) {
  return pathname === '/bunk' || pathname.startsWith('/bunk/') || pathname.startsWith('/bunk-')
}
