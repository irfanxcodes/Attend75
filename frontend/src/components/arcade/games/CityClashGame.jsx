import '@fontsource/doto/900.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import '../../city/city.css'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../../../hooks/useAppStore'
import { checkInAtPlace, fetchCityState, saveExplorerAlias } from '../../../services/cityApi'
import CampusSheet from '../../city/CampusSheet'
import CaptureOverlay from '../../city/CaptureOverlay'
import { FilterChips, LostAlert, MapControls, PlaceList, QuestPill, TabBar, TopBar } from '../../city/CityHud'
import { LocationPrimer, ProfileSheet, QuestsSheet, RulesSheet } from '../../city/CitySheets'
import LeadersView from '../../city/LeadersView'
import Onboarding from '../../city/Onboarding'
import PassportView from '../../city/PassportView'
import PlaceSheet from '../../city/PlaceSheet'
import { TEAM_COLORS, levelForXp, teamColor } from '../../city/cityTheme'
import { cacheKey, readCache, writeCache } from '../../city/cityCache'

// MapLibre is large; keep it in its own chunk so the HUD paints immediately.
const CityMap = lazy(() => import('../../city/CityMap'))

// The campus sheet covers about this much of the screen; the camera keeps the campus above it.
const CAMPUS_SHEET_SHARE = 0.4
const LOCATION_OK_KEY = 'attend75.city.locationExplained'

/** Watch GPS for up to 9 s and keep the most accurate fix, finishing early once it is good. */
function readPosition() {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null
    if (!geo) {
      reject(Object.assign(new Error('unsupported'), { code: 'UNSUPPORTED' }))
      return
    }
    let best = null
    let settled = false
    let watchId = null
    let timer = null
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      if (watchId !== null) geo.clearWatch(watchId)
      clearTimeout(timer)
      callback(value)
    }
    watchId = geo.watchPosition(
      (position) => {
        const fix = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Number(position.coords.accuracy) || 9999,
          at: Date.now(),
        }
        if (!best || fix.accuracy < best.accuracy) best = fix
        if (fix.accuracy <= 35) finish(resolve, best)
      },
      (error) => (best ? finish(resolve, best) : finish(reject, error)),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
    if (settled) geo.clearWatch(watchId)
    timer = setTimeout(() => {
      if (best) finish(resolve, best)
      else finish(reject, Object.assign(new Error('timeout'), { code: 3 }))
    }, 9000)
  })
}

function geoProblem(error) {
  if (error?.code === 1) return { title: 'Location is blocked', message: 'Allow location for attend75.xyz in your browser or phone settings, then try again.' }
  if (error?.code === 'UNSUPPORTED') return { title: "Location isn't available", message: "This browser can't share your location. Try Chrome or Safari on your phone." }
  if (error?.code === 3) return { title: "Couldn't find you", message: 'Your GPS took too long. Step outside and try again.' }
  return { title: "Couldn't find you", message: "Your phone didn't return a location. Try again in a moment." }
}

function rankChallengers(challengers, player, visits, iRule) {
  if (!player) return challengers
  const me = { alias: player.alias, collegeId: player.collegeId, isMe: true, visits, rank: null }
  return [...challengers.filter((person) => !person.isMe), me]
    .sort((a, b) => b.visits - a.visits || (a.isMe === iRule ? -1 : 1))
    .slice(0, 5)
    .map((person, index) => ({ ...person, rank: index + 1 }))
}

/** Show a counted visit straight away; the background refresh then confirms it. */
function applyVisit(previous, placeId, result) {
  if (!previous) return previous
  const today = new Date().toISOString().slice(0, 10)
  const xp = (previous.player?.xp || 0) + result.xpGained
  const done = new Set(result.questsCompleted.map((quest) => quest.id))
  return {
    ...previous,
    places: previous.places.map((place) => (place.id !== placeId ? place : {
      ...place,
      myVisits: result.myVisits,
      visitedToday: true,
      firstVisitDay: place.firstVisitDay || today,
      ruler: result.rulerAfter,
      contenders: place.contenders + (result.firstVisit ? 1 : 0),
      challengers: rankChallengers(place.challengers, previous.player, result.myVisits, Boolean(result.rulerAfter?.isMe)),
    })),
    player: previous.player && {
      ...previous.player,
      ...levelForXp(xp),
      xp,
      discovered: previous.player.discovered + (result.firstVisit ? 1 : 0),
      ruled: previous.player.ruled + (result.tookOver ? 1 : 0),
      totalVisits: previous.player.totalVisits + 1,
    },
    quests: previous.quests.map((quest) => (done.has(quest.id) ? { ...quest, done: true, progress: quest.goal } : quest)),
  }
}

function MapLoading() {
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'radial-gradient(90% 60% at 50% 40%, #241B57, #120D2C)' }}>
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-30"
        style={{ backgroundImage: 'linear-gradient(rgba(143,180,255,.12) 1px, transparent 1px), linear-gradient(90deg, rgba(143,180,255,.12) 1px, transparent 1px)', backgroundSize: '28px 28px' }}
      />
      <p className="relative animate-pulse text-[12px] font-bold uppercase tracking-[0.3em] text-[#B9B2DC]">Loading the city…</p>
    </div>
  )
}

function CityClashGame() {
  const navigate = useNavigate()
  const { state: { session, user }, actions } = useAppStore()
  const token = session.token
  const myCollegeId = session.collegeId || 'icfai'
  const key = cacheKey(myCollegeId, user.rollNumber)

  const [data, setData] = useState(() => readCache(key))
  const [loadError, setLoadError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [leaderboardAt, setLeaderboardAt] = useState(null)
  const [tab, setTab] = useState('map')
  const [filter, setFilter] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const [userLocation, setUserLocation] = useState(null)
  const [checkin, setCheckin] = useState({ placeId: null, phase: 'idle' })
  const [celebration, setCelebration] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [lost, setLost] = useState([])
  const [toast, setToast] = useState(null)
  const [locating, setLocating] = useState(false)
  const [mapFailed, setMapFailed] = useState(false)
  const mapRef = useRef(null)
  const primerRef = useRef(null)
  const refreshInFlight = useRef(false)

  const handleExpired = useCallback(() => {
    actions.logout()
    navigate('/login', { replace: true })
  }, [actions, navigate])

  const refresh = useCallback(async ({ background = false } = {}) => {
    if (!token || refreshInFlight.current) return null
    refreshInFlight.current = true
    if (!background) setRefreshing(true)
    try {
      const next = await fetchCityState({ token })
      setData(next)
      setLeaderboardAt(Date.now())
      setLoadError('')
      writeCache(key, next)
      if (next.lost.length) setLost((queue) => [...queue, ...next.lost])
      return next
    } catch (error) {
      if (error.status === 401) {
        handleExpired()
        return null
      }
      setLoadError(error.message || "Couldn't load the city.")
      return null
    } finally {
      refreshInFlight.current = false
      if (!background) setRefreshing(false)
    }
  }, [handleExpired, key, token])

  useEffect(() => {
    void refresh({ background: true })
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh({ background: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(onVisible, 120000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [refresh])

  // While the leaderboard is open, keep it fresh instead of waiting for the
  // two-minute city refresh. The server still hides other visits briefly.
  useEffect(() => {
    if (tab !== 'leaders') return undefined
    const pull = () => {
      if (document.visibilityState === 'visible') void refresh({ background: true })
    }
    pull()
    const timer = setInterval(pull, 20000)
    return () => clearInterval(timer)
  }, [refresh, tab])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 4200)
    return () => clearTimeout(timer)
  }, [toast])

  const places = useMemo(() => data?.places || [], [data])
  const player = data?.player || null
  const selected = places.find((place) => place.id === selectedId) || null
  const paused = Boolean(data?.rules?.pause?.active)
  const counts = useMemo(() => places.reduce((acc, place) => ({ ...acc, [place.category]: (acc[place.category] || 0) + 1 }), {}), [places])

  const openPlace = useCallback((placeId) => {
    const place = places.find((item) => item.id === placeId)
    setTab('map')
    setSelectedId(placeId)
    setCheckin({ placeId: null, phase: 'idle' })
    if (place) {
      requestAnimationFrame(() => mapRef.current?.flyToPlace(place, { bottom: Math.round(window.innerHeight * 0.64) }))
    }
  }, [places])

  const closePlace = useCallback(() => {
    setSelectedId(null)
    mapRef.current?.clearPadding()
  }, [])

  // The IBS campus: fly in, raise the 3D buildings and show the home-base sheet.
  const openCampus = useCallback(() => {
    setTab('map')
    setSelectedId(null)
    setCheckin({ placeId: null, phase: 'idle' })
    setSheet('campus')
    requestAnimationFrame(() => mapRef.current?.flyToCampus({ bottom: Math.round(window.innerHeight * CAMPUS_SHEET_SHARE) }))
  }, [])

  const closeCampus = useCallback(() => {
    setSheet(null)
    mapRef.current?.clearPadding()
  }, [])

  const handleBackgroundClick = useCallback(() => {
    closePlace()
    setSheet((current) => (current === 'campus' ? null : current))
  }, [closePlace])

  const ensureLocationPrimer = () => new Promise((resolve) => {
    try {
      if (window.localStorage.getItem(LOCATION_OK_KEY) === '1') {
        resolve(true)
        return
      }
    } catch { /* storage unavailable: ask every time */ }
    primerRef.current = resolve
    setSheet('primer')
  })

  const answerPrimer = (allowed) => {
    if (allowed) {
      try { window.localStorage.setItem(LOCATION_OK_KEY, '1') } catch { /* ignore */ }
    }
    setSheet(null)
    primerRef.current?.(allowed)
    primerRef.current = null
  }

  const locateMe = async () => {
    if (locating || !(await ensureLocationPrimer())) return
    setLocating(true)
    try {
      const fix = await readPosition()
      setUserLocation(fix)
      mapRef.current?.flyToUser(fix)
    } catch (error) {
      setToast(geoProblem(error))
    } finally {
      setLocating(false)
    }
  }

  const checkIn = async (place) => {
    if (!(await ensureLocationPrimer())) return
    setCheckin({ placeId: place.id, phase: 'locating' })
    let fix
    try {
      fix = await readPosition()
    } catch (error) {
      setCheckin({ placeId: place.id, phase: 'error', ...geoProblem(error) })
      return
    }
    setUserLocation(fix)
    setCheckin({ placeId: place.id, phase: 'verifying' })
    try {
      const result = await checkInAtPlace({
        token,
        placeId: place.id,
        latitude: fix.lat,
        longitude: fix.lng,
        accuracy: fix.accuracy,
      })
      if (result.outcome !== 'counted') {
        setCheckin({ placeId: place.id, phase: 'result', result })
        return
      }
      const before = player ? levelForXp(player.xp).level : 1
      const after = player ? levelForXp(player.xp + result.xpGained) : null
      setData((previous) => applyVisit(previous, place.id, result))
      setCheckin({ placeId: place.id, phase: 'idle' })
      setCelebration({ place, result, levelUp: after && after.level > before ? after : null })
      mapRef.current?.celebrate(place, result.tookOver ? TEAM_COLORS.me : teamColor({ ruler: result.rulerAfter }))
      void refresh({ background: true })
    } catch (error) {
      if (error.status === 401) {
        handleExpired()
        return
      }
      if (error.code === 'ALIAS_REQUIRED') {
        setData((previous) => previous && { ...previous, player: null })
        return
      }
      setCheckin({ placeId: place.id, phase: 'error', title: 'Check-in failed', message: error.message })
    }
  }

  const saveAlias = async (alias) => {
    await saveExplorerAlias({ token, alias })
    const next = await fetchCityState({ token })
    setData(next)
    writeCache(key, next)
  }

  const renameAlias = async (alias) => {
    await saveExplorerAlias({ token, alias })
    await refresh()
  }

  const closeCelebration = useCallback(() => setCelebration(null), [])
  const nextLost = lost[0] || null

  if (!token) {
    return (
      <div className="cc-root flex items-center justify-center p-6 text-center">
        <div>
          <p className="cc-title text-[40px]">CITY CLASH</p>
          <p className="mt-3 text-[14px] text-[#C9C2EA]">Log in with your college account to play.</p>
          <button type="button" onClick={() => navigate('/login')} className="cc-sticker mt-5 rounded-2xl bg-[#FFD84D] px-6 py-3 font-black text-[#16131F]">Log in</button>
        </div>
      </div>
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="cc-root">
        {mapFailed ? null : (
          <Suspense fallback={<MapLoading />}>
            <CityMap
              ref={mapRef}
              places={places}
              myCollegeId={myCollegeId}
              selectedId={selectedId}
              filter={filter}
              userLocation={userLocation}
              hidden={tab !== 'map'}
              onSelect={openPlace}
              onBackgroundClick={handleBackgroundClick}
              onCampusSelect={openCampus}
              onFail={() => setMapFailed(true)}
            />
          </Suspense>
        )}
        <div className="cc-vignette" aria-hidden="true" />

        {tab === 'map' && mapFailed && data ? <PlaceList places={places} onOpen={openPlace} /> : null}

        <AnimatePresence>
          {tab !== 'map' && data ? (
            <Motion.div
              key={tab}
              className="absolute inset-0 z-10"
              style={{ background: 'linear-gradient(180deg, #19113D 0%, #100B28 100%)' }}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16, transition: { duration: 0.15 } }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            >
              {tab === 'passport' ? <PassportView places={places} player={player} userLocation={userLocation} onOpenPlace={openPlace} /> : null}
              {tab === 'leaders' ? (
                <LeadersView
                  leaderboard={data.leaderboard}
                  myCollegeId={myCollegeId}
                  places={places}
                  onOpenPlace={openPlace}
                  onRefresh={() => { void refresh() }}
                  refreshing={refreshing}
                  updatedAt={leaderboardAt}
                  publicDelayMinutes={data.rules?.publicDelayMinutes ?? 5}
                />
              ) : null}
            </Motion.div>
          ) : null}
        </AnimatePresence>

        {data && !player ? null : (
          <TopBar
            player={player}
            total={places.length}
            solid={tab !== 'map'}
            onBack={() => navigate('/app/arcade')}
            onRules={() => setSheet('rules')}
            onProfile={() => setSheet('profile')}
          />
        )}

        {tab === 'map' && player && !mapFailed && !selected ? <FilterChips value={filter} counts={counts} onChange={setFilter} /> : null}

        {tab === 'map' && player && !selected && !mapFailed && sheet !== 'campus' ? (
          <>
            <QuestPill quests={data.quests} onOpen={() => setSheet('quests')} />
            <MapControls
              locating={locating}
              onLocate={locateMe}
              onReset={() => {
                setFilter('all')
                mapRef.current?.resetView()
              }}
            />
          </>
        ) : null}

        {!data ? (
          <div className="absolute inset-x-4 bottom-[calc(120px+var(--cc-safe-bottom))] z-30 mx-auto max-w-sm">
            <div className="cc-glass rounded-3xl p-4 text-center">
              {loadError ? (
                <>
                  <p className="cc-heading text-[16px] text-white">The city didn&apos;t load</p>
                  <p className="mt-1 text-[12.5px] text-[#C9C2EA]">{loadError}</p>
                  <button type="button" onClick={() => void refresh()} className="cc-sticker mt-3 rounded-2xl bg-[#FFD84D] px-5 py-2.5 text-[14px] font-black text-[#16131F]">Try again</button>
                </>
              ) : (
                <>
                  <div className="cc-shimmer mx-auto h-3 w-40 rounded-full" />
                  <p className="mt-3 text-[12px] font-bold uppercase tracking-[0.25em] text-[#B9B2DC]">Mapping Hyderabad…</p>
                </>
              )}
            </div>
          </div>
        ) : null}

        {selected || sheet === 'campus' ? null : <TabBar tab={tab} onChange={(next) => { setTab(next); if (next !== 'map') closePlace() }} />}

        <AnimatePresence>
          {selected ? (
            <PlaceSheet
              key={selected.id}
              place={selected}
              player={player}
              checkin={checkin}
              userLocation={userLocation}
              paused={paused}
              onCheckIn={checkIn}
              onClose={closePlace}
            />
          ) : null}
        </AnimatePresence>

        <LostAlert
          item={!selected && tab === 'map' ? nextLost : null}
          onTakeBack={() => {
            setLost((queue) => queue.slice(1))
            if (nextLost) openPlace(nextLost.placeId)
          }}
          onDismiss={() => setLost((queue) => queue.slice(1))}
        />

        <AnimatePresence>
          {toast ? (
            <Motion.div
              key="toast"
              className="absolute inset-x-4 z-50 mx-auto max-w-sm"
              style={{ top: 'calc(110px + var(--cc-safe-top))' }}
              initial={{ y: -16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -12, opacity: 0 }}
              role="status"
            >
              <div className="cc-glass rounded-2xl px-4 py-3">
                <p className="text-[13px] font-black text-white">{toast.title}</p>
                <p className="mt-0.5 text-[12px] text-[#C9C2EA]">{toast.message}</p>
              </div>
            </Motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {sheet === 'rules' ? <RulesSheet key="rules" rules={data?.rules} onClose={() => setSheet(null)} /> : null}
          {sheet === 'quests' ? <QuestsSheet key="quests" quests={data?.quests || []} onClose={() => setSheet(null)} /> : null}
          {sheet === 'profile' && player ? <ProfileSheet key="profile" player={player} onRename={renameAlias} onClose={() => setSheet(null)} /> : null}
          {sheet === 'primer' ? <LocationPrimer key="primer" onAllow={() => answerPrimer(true)} onCancel={() => answerPrimer(false)} /> : null}
          {sheet === 'campus' && data ? (
            <CampusSheet
              key="campus"
              myCollegeId={myCollegeId}
              board={data.leaderboard.byCollege?.icfai}
              places={places}
              onOpenPlace={(placeId) => {
                setSheet(null)
                openPlace(placeId)
              }}
              onReplay={() => mapRef.current?.flyToCampus({ bottom: Math.round(window.innerHeight * CAMPUS_SHEET_SHARE) })}
              onClose={closeCampus}
            />
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {data && !player ? <Onboarding key="onboarding" onSave={saveAlias} onBack={() => navigate('/app/arcade')} /> : null}
        </AnimatePresence>

        <AnimatePresence>
          {celebration ? <CaptureOverlay key="celebration" celebration={celebration} onClose={closeCelebration} /> : null}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}

export default CityClashGame
