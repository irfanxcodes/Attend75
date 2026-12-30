import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import gameRegistry from '../components/arcade/gameRegistry'
import CityClashIntro from '../components/arcade/CityClashIntro'
import useAppStore from '../hooks/useAppStore'
import { getLeaderboard, getPersonalBest } from '../services/arcadeApi'

const games = Object.values(gameRegistry)
// Games with their own ranking (City Clash) have no score leaderboard to fetch.
const scoredGames = games.filter((game) => game.leaderboard !== false)

// Remember the last-viewed game card so returning from a game keeps you on the
// same card instead of always scrolling back to the first one (Flappy Bird).
const LAST_GAME_KEY = 'attend75.arcade.lastGame'

function getLastGameIndex() {
  try {
    const slug = sessionStorage.getItem(LAST_GAME_KEY)
    if (slug) {
      const idx = games.findIndex(g => g.slug === slug)
      if (idx >= 0) return idx
    }
  } catch { /* sessionStorage unavailable */ }
  return 0
}

// Deterministically remember the game being launched so returning to the
// arcade home restores to that exact card (works for every exit path,
// including the browser back button used by iframe games like Geo Dash).
function rememberGame(slug) {
  try { sessionStorage.setItem(LAST_GAME_KEY, slug) } catch { /* ignore */ }
}

function ArcadeHome() {
  const { state: { session } } = useAppStore()
  const navigate = useNavigate()
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768)

  // Start the game-page request while the player is choosing a card. If they
  // tap immediately, React reuses this same in-flight module request.
  useEffect(() => {
    void import('./ArcadeGamePage').catch(() => {})
  }, [])

  // Restore the previously-viewed game card (desktop carousel position)
  const [activeIndex, setActiveIndex] = useState(getLastGameIndex)

  // Persist the currently-viewed card so the next visit restores to it
  useEffect(() => {
    const g = games[activeIndex]
    if (g) {
      try { sessionStorage.setItem(LAST_GAME_KEY, g.slug) } catch { /* ignore */ }
    }
  }, [activeIndex])
  const [personalBests, setPersonalBests] = useState({})
  const [leaderboards, setLeaderboards] = useState({})
  const [lbLoading, setLbLoading] = useState({})

  // Handle resize
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // Fetch personal bests
  useEffect(() => {
    if (!session.token) return
    let cancelled = false
    async function fetchBests() {
      for (const g of scoredGames) {
        try {
          const data = await getPersonalBest(session.token, g.slug)
          if (!cancelled && data) {
            setPersonalBests(prev => ({ ...prev, [g.slug]: data.score }))
          }
        } catch { /* ignore */ }
      }
    }
    fetchBests()
    return () => { cancelled = true }
  }, [session.token])

  // Fetch leaderboards for all games
  useEffect(() => {
    if (!session.token) return
    let cancelled = false
    
    async function fetchAllLeaderboards() {
      for (const game of scoredGames) {
        setLbLoading(prev => ({ ...prev, [game.slug]: true }))
        try {
          const data = await getLeaderboard(game.slug, session.token)
          if (!cancelled) {
            setLeaderboards(prev => ({
              ...prev,
              [game.slug]: { entries: data?.entries || [], userEntry: data?.user_entry || null }
            }))
          }
        } catch (err) {
          console.error(`Failed to load leaderboard for ${game.slug}`, err)
        } finally {
          if (!cancelled) {
            setLbLoading(prev => ({ ...prev, [game.slug]: false }))
          }
        }
      }
    }
    
    fetchAllLeaderboards()
    return () => { cancelled = true }
  }, [session.token])

  const activeGame = games[activeIndex]
  const activeLeaderboard = leaderboards[activeGame.slug] || { entries: [], userEntry: null }

  return isMobile ? (
    <MobileVerticalFeed
      games={games}
      initialIndex={activeIndex}
      personalBests={personalBests}
      leaderboards={leaderboards}
      lbLoading={lbLoading}
      navigate={navigate}
    />
  ) : (
    <DesktopHorizontalSwipe
      games={games}
      activeIndex={activeIndex}
      setActiveIndex={setActiveIndex}
      personalBests={personalBests}
      activeLeaderboard={activeLeaderboard}
      navigate={navigate}
    />
  )
}

// ==================== DESKTOP: Horizontal Swipe Cards ====================
function DesktopHorizontalSwipe({ games, activeIndex, setActiveIndex, personalBests, activeLeaderboard, navigate }) {
  const nextCard = () => setActiveIndex((activeIndex + 1) % games.length)
  const prevCard = () => setActiveIndex((activeIndex - 1 + games.length) % games.length)

  const activeGame = games[activeIndex]
  const personalBest = personalBests[activeGame.slug]
  const userRank = activeLeaderboard.userEntry?.rank || null
  const topScore = activeLeaderboard.entries[0]?.score || null

  return (
    <section className="fixed inset-0 flex flex-col items-center justify-center bg-[#1C2030] pb-24">
      {/* Header - centered */}
      <div className="text-center mb-8">
        <h1 className="text-4xl font-extrabold text-white tracking-tight mb-2">Arcade</h1>
        <p className="text-sm text-gray-400">Swipe to explore games</p>
      </div>
      
      {/* Card Display Area - smaller cards */}
      <div className="relative w-full max-w-4xl mb-8">
        <div className="relative h-[400px] flex items-center justify-center">
          {games.map((game, i) => {
            const distFromActive = i - activeIndex
            let className = 'absolute transition-all duration-500 ease-out cursor-pointer'
            let transform = ''
            let opacity = 0
            let zIndex = 0
            let pointerEvents = 'none'
            let filter = 'brightness(0.4)'
            
            if (distFromActive === 0) {
              // Center active card
              transform = 'translateX(0) scale(1)'
              opacity = 1
              zIndex = 30
              pointerEvents = 'auto'
              filter = 'none'
            } else if (distFromActive === -1 || (activeIndex === 0 && i === games.length - 1)) {
              // Left card
              transform = 'translateX(-85%) scale(0.8)'
              opacity = 0.4
              zIndex = 20
              pointerEvents = 'auto'
            } else if (distFromActive === 1 || (activeIndex === games.length - 1 && i === 0)) {
              // Right card
              transform = 'translateX(85%) scale(0.8)'
              opacity = 0.4
              zIndex = 20
              pointerEvents = 'auto'
            }
            
            return (
              <div
                key={game.slug}
                className={className}
                style={{
                  transform,
                  opacity,
                  zIndex,
                  pointerEvents,
                  filter,
                  width: '420px',
                  height: '100%'
                }}
                onClick={() => distFromActive !== 0 && setActiveIndex(i)}
              >
                <DesktopGameCard 
                  game={game} 
                  personalBest={personalBests[game.slug]}
                  userRank={distFromActive === 0 ? userRank : null}
                  topScore={distFromActive === 0 ? topScore : null}
                  navigate={navigate}
                  isActive={distFromActive === 0}
                />
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center gap-6 mb-6">
        {/* Left Arrow */}
        <button
          onClick={prevCard}
          className="w-12 h-12 rounded-full bg-[#4A466A] hover:bg-[#5A566A] text-white flex items-center justify-center transition-all hover:scale-110"
        >
          <span className="text-2xl">‹</span>
        </button>
        
        {/* Play Button */}
        <button
          onClick={() => { rememberGame(activeGame.slug); navigate(`/app/arcade/${activeGame.slug}`) }}
          className="px-12 py-3.5 rounded-full font-bold text-lg text-black transition-all hover:scale-105 shadow-xl flex items-center gap-2"
          style={{ background: 'linear-gradient(135deg, #B8F77D 0%, #7BE056 100%)' }}
        >
          <span className="text-xl">▶</span>
          <span>Play Now</span>
        </button>
        
        {/* Right Arrow */}
        <button
          onClick={nextCard}
          className="w-12 h-12 rounded-full bg-[#4A466A] hover:bg-[#5A566A] text-white flex items-center justify-center transition-all hover:scale-110"
        >
          <span className="text-2xl">›</span>
        </button>
      </div>
      
      {/* Dot Indicators */}
      <div className="flex justify-center gap-2">
        {games.map((game, i) => (
          <button
            key={game.slug}
            onClick={() => setActiveIndex(i)}
            className={`h-2 rounded-full transition-all duration-300 ${
              i === activeIndex 
                ? 'w-8 bg-white' 
                : 'w-2 bg-white/30 hover:bg-white/50'
            }`}
          />
        ))}
      </div>
    </section>
  )
}

function DesktopGameCard({ game, personalBest, userRank, topScore, navigate, isActive }) {
  return (
    <div className="h-full rounded-3xl overflow-hidden relative shadow-2xl bg-[#2A2640]">
      {/* Game Visual - full card background */}
      <div className="absolute inset-0">
        <GameVisual game={game} personalBest={personalBest} />
      </div>
      
      {/* Dark overlay gradient for text readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/75" />
      
      {/* Content overlay */}
      <div className="absolute inset-0 flex flex-col justify-between p-6">
        {/* Top badge */}
        <div>
          <span className="inline-block px-4 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-white/20 backdrop-blur-md text-white">
            {game.badge || (game.slug === 'flappy' ? "This week's game" : 'Classic arcade')}
          </span>
        </div>
        
        {/* Bottom info */}
        <div>
          {/* Game title */}
          <h2 className="text-3xl font-black text-white mb-2 drop-shadow-lg">{game.title}</h2>
          <p className="text-white/90 text-sm mb-5 drop-shadow">{game.description}</p>
          
          {/* Stats row - only on active card, smaller */}
          {isActive && (personalBest || userRank || topScore) && (
            <div className="grid grid-cols-3 gap-2.5">
              {/* Personal Best */}
              {personalBest && (
                <div className="rounded-xl bg-white/15 backdrop-blur-md p-3 text-center border border-white/20">
                  <div className="text-2xl font-bold text-white">{personalBest}</div>
                  <div className="text-[10px] text-white/70 uppercase tracking-wider mt-0.5">Best</div>
                </div>
              )}
              
              {/* User Rank */}
              {userRank && (
                <div className="rounded-xl bg-white/15 backdrop-blur-md p-3 text-center border border-white/20">
                  <div className="text-2xl font-bold text-white">#{userRank}</div>
                  <div className="text-[10px] text-white/70 uppercase tracking-wider mt-0.5">Rank</div>
                </div>
              )}
              
              {/* Top Score */}
              {topScore && (
                <div className="rounded-xl bg-white/15 backdrop-blur-md p-3 text-center border border-white/20">
                  <div className="text-2xl font-bold text-white">{topScore}</div>
                  <div className="text-[10px] text-white/70 uppercase tracking-wider mt-0.5">Top</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}


// ==================== MOBILE: Vertical Feed ====================
function MobileVerticalFeed({ games, initialIndex = 0, personalBests, leaderboards, lbLoading, navigate }) {
  const feedRef = useRef(null)
  const [activeSlide, setActiveSlide] = useState(initialIndex)

  // Restore scroll to the last-viewed game card before paint, so returning
  // from a game doesn't flash the first card (Flappy Bird) before jumping.
  // Restore scroll to the last-viewed game card before paint, so returning
  // from a game doesn't flash the first card (Flappy Bird) before jumping.
  useLayoutEffect(() => {
    const feed = feedRef.current
    if (!feed) return
    const idx = initialIndex > 0 && initialIndex < games.length ? initialIndex : 0
    if (idx > 0) {
      // Use the actual rendered slide height (100vh) — not window.innerHeight —
      // so restore stays correct on mobile where 100vh can differ from the
      // visual viewport height.
      const slideHeight = feed.children[0]?.offsetHeight || feed.clientHeight
      feed.scrollTop = idx * slideHeight
      setActiveSlide(idx)
    }
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const handleScroll = () => {
      if (!feedRef.current) return
      const scrollPosition = feedRef.current.scrollTop
      const slideHeight = feedRef.current.children[0]?.offsetHeight || window.innerHeight
      const currentIndex = Math.round(scrollPosition / slideHeight)
      setActiveSlide(currentIndex)
    }

    const feed = feedRef.current
    if (feed) {
      feed.addEventListener('scroll', handleScroll)
      return () => feed.removeEventListener('scroll', handleScroll)
    }
  }, [])

  // Persist the active card so returning from a game restores to it
  useEffect(() => {
    const g = games[activeSlide]
    if (g) {
      try { sessionStorage.setItem(LAST_GAME_KEY, g.slug) } catch { /* ignore */ }
    }
  }, [activeSlide, games])

  return (
    <div className="fixed inset-0 bg-[#1C2030]">
      {/* CSS Animations */}
      <style>{`
        @keyframes float {
          0%, 100% { 
            transform: translateY(0px);
          }
          50% { 
            transform: translateY(-15px);
          }
        }
        
        @keyframes bounce-slow {
          0%, 100% { 
            transform: translateY(0px) rotate(45deg);
          }
          50% { 
            transform: translateY(-12px) rotate(45deg);
          }
        }
        
        @keyframes swing {
          0%, 100% { 
            transform: translateX(-50%) rotate(-15deg);
          }
          50% { 
            transform: translateX(-50%) rotate(15deg);
          }
        }
        
        @keyframes blink {
          0%, 100% { 
            opacity: 0.2;
          }
          50% { 
            opacity: 1;
          }
        }
        
        .animate-float {
          animation: float 2.5s ease-in-out infinite;
        }
        
        .animate-bounce-slow {
          animation: bounce-slow 1.5s ease-in-out infinite;
        }
      `}</style>
      
      {/* Scroll Indicators */}
      <div className="fixed right-4 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-2">
        {games.map((_, i) => (
          <div
            key={i}
            className={`w-1.5 rounded-full transition-all ${
              i === activeSlide 
                ? 'h-8 bg-[#FF916C]' 
                : 'h-1.5 bg-white/30'
            }`}
          />
        ))}
      </div>
      
      {/* Scrollable Feed */}
      <div 
        ref={feedRef}
        className="h-full overflow-y-scroll snap-y snap-mandatory scrollbar-hide"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {games.map((game, index) => {
          const leaderboard = leaderboards[game.slug] || { entries: [] }
          const personalBest = personalBests[game.slug]
          
          return (
            <div 
              key={game.slug} 
              className="h-screen snap-start flex flex-col relative"
            >
              {game.slug === 'city' ? (
                <CityClashIntro
                  game={game}
                  onBack={() => navigate('/app')}
                  onPlay={() => { rememberGame(game.slug); navigate(`/app/arcade/${game.slug}`) }}
                />
              ) : (
              <MobileGameSlide 
                game={game}
                personalBest={personalBest}
                leaderboard={leaderboard}
                navigate={navigate}
              />
              )}
            </div>
          )
        })}
      </div>
      
      <style>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </div>
  )
}

function MobileGameSlide({ game, personalBest, leaderboard, navigate }) {
  const leaderboardRef = useRef(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const checkScroll = () => {
    if (leaderboardRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = leaderboardRef.current
      setCanScrollLeft(scrollLeft > 10)
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10)
    }
  }

  useEffect(() => {
    checkScroll()
  }, [leaderboard])

  // The card and its "View all" link both open the full ranked list.
  const openLeaderboard = (event) => {
    event.stopPropagation()
    navigate(`/app/arcade/${game.slug}?view=leaderboard`)
  }

  return (
    <div className="h-full flex flex-col relative overflow-hidden">
      {/* Back Button - Fixed Top Left - Smaller */}
      <button
        onClick={() => navigate('/app')}
        className="fixed top-4 left-4 z-50 px-4 py-2 rounded-full font-bold text-sm bg-gradient-to-b from-[#B8F77D] to-[#7BE056] text-black shadow-lg border-2 border-black/20 flex items-center gap-1.5 active:scale-95 transition-transform"
        style={{
          boxShadow: '0 3px 0 0 rgba(0,0,0,0.2), 0 6px 12px rgba(0,0,0,0.3), inset 0 -2px 0 rgba(0,0,0,0.2), inset 0 2px 0 rgba(255,255,255,0.4)'
        }}
      >
        <span className="text-lg">←</span>
        <span>BACK</span>
      </button>

      {/* Game Visual Background */}
      <div className="absolute inset-0">
        <GameVisual game={game} personalBest={personalBest} fullscreen />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-black/90" />
      </div>
      
      {/* Content */}
      <div className="relative z-10 flex-1 flex flex-col justify-between p-6 pt-16 pb-8">
        {/* Top: Title & Stats */}
        <div>
          {game.badge ? (
            <span className="mb-3 inline-flex rounded-full border-2 border-[#16131F] bg-[#FFD84D] px-3 py-1 text-[11px] font-black uppercase tracking-wider text-[#16131F] shadow-[2px_2px_0_#16131F]">
              {game.badge}
            </span>
          ) : null}
          <h1 className="text-5xl font-black text-white mb-3 tracking-tight drop-shadow-lg">
            {game.title}
          </h1>
          <p className="text-lg text-white/80 mb-4">{game.description}</p>
          {personalBest && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/40 backdrop-blur-md">
              <span className="text-sm font-bold text-[#4EF0A0]">Your Best: {personalBest}</span>
            </div>
          )}
        </div>
        
        {/* Bottom: Action & Leaderboard */}
        <div className="space-y-3">
          {/* Play Button */}
          <button
            onClick={() => { rememberGame(game.slug); navigate(`/app/arcade/${game.slug}`) }}
            className="w-full py-4 rounded-2xl font-bold text-lg text-[#1C2030] shadow-xl transition-transform active:scale-95"
            style={{ background: 'linear-gradient(135deg, #B8F77D 0%, #7BE056 100%)' }}
          >
            ▶ Play Now
          </button>
          
          {/* Compact Scrollable Leaderboard */}
          {leaderboard.entries.length > 0 && (
            <div
              className="rounded-2xl bg-black/40 backdrop-blur-md overflow-hidden"
              onClick={openLeaderboard}
            >
              {/* Header - compact */}
              <button
                type="button"
                onClick={openLeaderboard}
                aria-label={`View the full ${game.title} leaderboard`}
                className="flex w-full items-center justify-between px-4 py-2 border-b border-white/10 text-left"
              >
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  🏆 Leaderboard
                </span>
                <span className="text-[11px] font-bold text-[#B8F77D] flex items-center gap-1">
                  View all <span aria-hidden="true">→</span>
                </span>
              </button>
              
              {/* Scrollable Player Cards - compact */}
              <div className="relative">
                {/* Left fade indicator */}
                {canScrollLeft && (
                  <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-black/60 to-transparent z-10 pointer-events-none" />
                )}
                
                {/* Right fade indicator */}
                {canScrollRight && (
                  <div className="absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-black/60 to-transparent z-10 pointer-events-none" />
                )}
                
                {/* Horizontal scroll container - reduced height */}
                <div 
                  ref={leaderboardRef}
                  onScroll={checkScroll}
                  className="flex gap-2 overflow-x-auto px-3 py-3 snap-x snap-mandatory scrollbar-hide"
                  style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                >
                  {leaderboard.entries.slice(0, 10).map((entry, i) => {
                    const isUserEntry = leaderboard.userEntry && entry.rank === leaderboard.userEntry.rank
                    const isTopThree = entry.rank <= 3
                    
                    return (
                      <div 
                        key={i} 
                        className={`flex-shrink-0 w-[110px] rounded-lg p-2.5 snap-start transition-all ${
                          isUserEntry 
                            ? 'bg-gradient-to-br from-[#FFB366]/30 to-[#FF916C]/30 ring-1 ring-[#FF916C]/50' 
                            : isTopThree
                            ? 'bg-white/10'
                            : 'bg-white/5'
                        }`}
                      >
                        {/* Rank badge - smaller */}
                        <div className="flex items-center justify-between mb-1.5">
                          <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${
                            entry.rank === 1 ? 'bg-gradient-to-br from-[#FFD700] to-[#FFA500] text-[#1C2030]' :
                            entry.rank === 2 ? 'bg-gradient-to-br from-[#C0C0C0] to-[#A0A0A0] text-[#1C2030]' :
                            entry.rank === 3 ? 'bg-gradient-to-br from-[#CD7F32] to-[#B8860B] text-[#1C2030]' :
                            'bg-white/10 text-white'
                          }`}>
                            {entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : entry.rank}
                          </div>
                          {isUserEntry && (
                            <span className="text-[9px] font-bold text-[#FF916C] bg-[#FF916C]/20 px-1.5 py-0.5 rounded-full">
                              YOU
                            </span>
                          )}
                        </div>
                        
                        {/* Player name - smaller */}
                        <div className="text-xs font-semibold text-white/90 truncate mb-1">
                          {entry.username?.split(' ')[0] || 'Anonymous'}
                        </div>
                        
                        {/* Score - compact */}
                        <div className="flex items-baseline gap-0.5">
                          <span className="text-lg font-bold text-[#4EF0A0]">{entry.score}</span>
                          <span className="text-[9px] text-white/50">pts</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
              
              {/* User's rank if not in top 10 - compact */}
              {leaderboard.userEntry && leaderboard.userEntry.rank > 10 && (
                <div className="px-3 pb-2 pt-1 border-t border-white/10">
                  <div className="text-[9px] text-white/50 mb-1">Your Rank:</div>
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#FFB366]/20 to-[#FF916C]/20 ring-1 ring-[#FF916C]/30">
                    <span className="text-xs font-bold text-white">#{leaderboard.userEntry.rank}</span>
                    <span className="flex-1 text-xs text-white/90 truncate">
                      {leaderboard.userEntry.username?.split(' ')[0] || 'You'}
                    </span>
                    <span className="text-xs font-bold text-[#4EF0A0]">{leaderboard.userEntry.score}</span>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  )
}

// ==================== Game Visuals (Reused from Original) ====================
const CITY_CARD_PINS = [
  { x: 40, y: 38, color: '#FFD84D', emoji: '🫖', crown: true, delay: 0 },
  { x: 68, y: 27, color: '#FF8A5B', emoji: '🏰', delay: 0.5 },
  { x: 22, y: 58, color: '#38D9FF', emoji: '🍛', delay: 1 },
  { x: 76, y: 56, color: '#B7B0D9', emoji: '☕', delay: 1.5 },
  { x: 54, y: 70, color: '#FF8A5B', emoji: '🌉', delay: 2 },
]

function CityClashVisual({ fullscreen }) {
  const size = fullscreen ? 46 : 36
  return (
    <div className="relative h-full overflow-hidden" style={{ background: 'radial-gradient(120% 90% at 50% 35%, #2C1F68 0%, #140F2E 72%)' }}>
      <style>{`
        @keyframes ccvBob { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-7px) } }
        @keyframes ccvPing { 0% { transform: scale(.4); opacity: .9 } 100% { transform: scale(2.8); opacity: 0 } }
        @keyframes ccvDash { to { stroke-dashoffset: -30 } }
        @media (prefers-reduced-motion: reduce) { .ccv-motion { animation: none !important } }
      `}</style>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <pattern id="ccvGrid" width="8" height="8" patternUnits="userSpaceOnUse">
            <path d="M8 0H0V8" fill="none" stroke="rgba(143,180,255,.09)" strokeWidth="0.4" />
          </pattern>
          <radialGradient id="ccvLake" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#2A3FA8" />
            <stop offset="100%" stopColor="#18246A" />
          </radialGradient>
        </defs>
        <rect width="100" height="100" fill="url(#ccvGrid)" />
        <path d="M6 20 C 30 30, 46 22, 62 34 S 92 44, 98 40" fill="none" stroke="#5A4AA8" strokeWidth="1.1" opacity="0.8" />
        <path d="M10 82 C 28 66, 40 70, 52 56 S 70 30, 92 14" fill="none" stroke="#5A4AA8" strokeWidth="1.1" opacity="0.8" />
        <path d="M2 50 H 98" fill="none" stroke="#342A69" strokeWidth="0.8" />
        <path d="M30 2 C 34 30, 30 60, 36 98" fill="none" stroke="#342A69" strokeWidth="0.8" />
        <path d="M46 44 C 50 36, 62 37, 63 45 C 64 53, 56 57, 51 55 C 46 54, 43 50, 46 44 Z" fill="url(#ccvLake)" stroke="#4C6BFF" strokeWidth="0.7" />
        <ellipse cx="50" cy="50" rx="43" ry="36" fill="none" stroke="#FF9D74" strokeWidth="2.4" opacity="0.18" />
        <ellipse className="ccv-motion" cx="50" cy="50" rx="43" ry="36" fill="none" stroke="#FF9D74" strokeWidth="0.9" strokeDasharray="4 2" style={{ animation: 'ccvDash 3s linear infinite' }} />
        <path className="ccv-motion" d="M8 64 C 30 58, 52 62, 70 48 S 90 30, 98 26" fill="none" stroke="#38D9FF" strokeWidth="0.8" strokeDasharray="2 1.6" opacity="0.85" style={{ animation: 'ccvDash 4s linear infinite' }} />
      </svg>
      {CITY_CARD_PINS.map((pin) => (
        <div
          key={pin.emoji}
          className="absolute"
          style={{ left: `${pin.x}%`, top: `${pin.y}%`, width: size, height: size * 1.25, marginLeft: -size / 2, marginTop: -size }}
        >
          {pin.crown ? (
            <span
              className="ccv-motion absolute left-1/2 top-[70%] h-6 w-6 -translate-x-1/2 rounded-full border-2"
              style={{ borderColor: pin.color, animation: 'ccvPing 2s ease-out infinite' }}
            />
          ) : null}
          <div className="ccv-motion relative h-full w-full" style={{ animation: `ccvBob 2.6s ease-in-out ${pin.delay}s infinite` }}>
            <div
              className="absolute left-0 top-0 flex items-center justify-center"
              style={{
                width: size,
                height: size,
                borderRadius: '50% 50% 50% 6px',
                transform: 'rotate(-45deg)',
                border: '2.5px solid #16131F',
                background: pin.color,
                boxShadow: `3px 3px 0 rgba(22,19,31,.85), 0 0 18px ${pin.color}88`,
              }}
            >
              <span style={{ transform: 'rotate(45deg)', fontSize: size * 0.48 }}>{pin.emoji}</span>
            </div>
            {pin.crown ? <span className="absolute -top-4 left-1/2 -translate-x-1/2" style={{ fontSize: size * 0.48 }}>👑</span> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

function GameVisual({ game, personalBest, fullscreen = false }) {
  const heightClass = fullscreen ? 'h-full' : 'h-full'

  if (game.slug === 'city') return <CityClashVisual fullscreen={fullscreen} />
  
  if (game.slug === 'flappy') {
    return (
      <div className={`relative flex flex-col items-center justify-center overflow-hidden ${heightClass}`} style={{ background: 'linear-gradient(180deg, #B8E8F0 0%, #87CEEB 40%, #A8E6CF 100%)' }}>
        {/* Clouds */}
        <div className="absolute left-[5%] top-[15%] h-7 w-20 rounded-full bg-white/60" />
        <div className="absolute right-[10%] top-[10%] h-6 w-14 rounded-full bg-white/50" />
        {/* Pipes */}
        <div className="absolute bottom-0 left-[20%] flex flex-col items-center">
          <div className="h-16 w-11 rounded-t-md bg-[#4EC04E] ring-1 ring-[#3A9A3A]/50" />
          <div className="h-2.5 w-14 rounded-sm bg-[#3A9A3A]" />
        </div>
        <div className="absolute bottom-0 right-[22%] flex flex-col items-center">
          <div className="h-24 w-11 rounded-t-md bg-[#4EC04E] ring-1 ring-[#3A9A3A]/50" />
          <div className="h-2.5 w-14 rounded-sm bg-[#3A9A3A]" />
        </div>
        {/* Ground */}
        <div className="absolute bottom-0 left-0 right-0 h-7 bg-[#8BC34A]" />
        {/* Bird - show on mobile too */}
        <div className="relative z-10" style={{ animation: 'float 2.5s ease-in-out infinite' }}>
          <svg width={fullscreen ? "80" : "64"} height={fullscreen ? "80" : "64"} viewBox="0 0 64 64" fill="none">
            <rect x="12" y="14" width="42" height="42" rx="12" fill="rgba(0,0,0,0.15)" />
            <rect x="9" y="11" width="42" height="42" rx="12" fill="#FF916C" />
            <rect x="9" y="11" width="42" height="42" rx="12" stroke="#E07A58" strokeWidth="2.5" fill="none" />
            <circle cx="38" cy="28" r="9" fill="white" />
            <circle cx="40" cy="28" r="5" fill="#1D183E" />
            <circle cx="42" cy="26" r="1.5" fill="white" />
          </svg>
        </div>
      </div>
    )
  }
  
  if (game.slug === 'pacman') {
    return (
      <div className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#0D0D33] to-[#1a1a4d] ${heightClass}`}>
        {/* Maze background - more visible */}
        <div className="absolute inset-0 opacity-40">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="absolute h-1 bg-[#3333FF] rounded" style={{ top: `${12 + i * 12}%`, left: '8%', right: '8%' }} />
          ))}
          {[...Array(6)].map((_, i) => (
            <div key={`v${i}`} className="absolute w-1 bg-[#3333FF] rounded" style={{ left: `${15 + i * 14}%`, top: '8%', bottom: '8%' }} />
          ))}
        </div>
        
        {/* Pellets scattered around */}
        <div className="absolute inset-0">
          {[20, 40, 60, 80].map((top, i) => (
            <div key={`pellet-${i}`} className="absolute flex gap-8" style={{ top: `${top}%`, left: '15%', right: '15%' }}>
              {[...Array(4)].map((_, j) => (
                <div key={j} className="w-2 h-2 rounded-full bg-[#FFB8AE] opacity-60" />
              ))}
            </div>
          ))}
        </div>
        
        {/* Pac-Man - larger and animated */}
        <div className="relative z-10" style={{ animation: 'float 2s ease-in-out infinite' }}>
          <svg width={fullscreen ? "120" : "90"} height={fullscreen ? "120" : "90"} viewBox="0 0 100 100" fill="none">
            {/* Shadow */}
            <ellipse cx="50" cy="90" rx="35" ry="8" fill="rgba(0,0,0,0.3)" />
            {/* Pac-Man body - perfect circle with wedge cut out */}
            <defs>
              <radialGradient id="pacGradient">
                <stop offset="0%" stopColor="#FFFF00" />
                <stop offset="70%" stopColor="#FFFF00" />
                <stop offset="100%" stopColor="#FFD700" />
              </radialGradient>
            </defs>
            {/* Main circle */}
            <circle cx="50" cy="52" r="42" fill="url(#pacGradient)" />
            {/* Mouth wedge - simple filled polygon */}
            <polygon points="50,52 92,35 92,69" fill="#0D0D33" stroke="none" />
            {/* Eye */}
            <circle cx="45" cy="32" r="7" fill="#000" />
            <circle cx="47" cy="30" r="3" fill="#fff" />
          </svg>
        </div>
        
        {/* Ghosts below - colorful and animated */}
        {fullscreen && (
          <div className="relative z-10 mt-6 flex gap-4">
            {['#FF0000', '#00FFFF', '#FFB8FF', '#FFB852'].map((color, i) => (
              <div key={i} style={{ animation: `float ${2 + i * 0.2}s ease-in-out infinite` }}>
                <svg width="40" height="45" viewBox="0 0 40 45" fill="none">
                  {/* Ghost body */}
                  <path d="M20 5 C10 5 5 10 5 20 L5 35 L8 40 L12 35 L16 40 L20 35 L24 40 L28 35 L32 40 L35 35 L35 20 C35 10 30 5 20 5 Z" fill={color} />
                  {/* Eyes */}
                  <ellipse cx="14" cy="18" rx="4" ry="5" fill="white" />
                  <ellipse cx="26" cy="18" rx="4" ry="5" fill="white" />
                  <circle cx="15" cy="19" r="2" fill="#000080" />
                  <circle cx="27" cy="19" r="2" fill="#000080" />
                </svg>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }
  
  if (game.slug === 'snake') {
    return (
      <div className={`relative flex flex-col items-center justify-center overflow-hidden ${heightClass}`} style={{ background: 'linear-gradient(135deg, #1a2332 0%, #2d3748 50%, #1a2332 100%)' }}>
        {/* Animated gradient orbs in background */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-[10%] left-[10%] w-32 h-32 rounded-full bg-[#4EF0A0]/10 blur-[40px]" style={{ animation: 'float 4s ease-in-out infinite' }} />
          <div className="absolute top-[60%] right-[15%] w-40 h-40 rounded-full bg-[#4EF0A0]/8 blur-[50px]" style={{ animation: 'float 5s ease-in-out infinite', animationDelay: '1s' }} />
          <div className="absolute bottom-[20%] left-[20%] w-36 h-36 rounded-full bg-[#60FFA8]/8 blur-[45px]" style={{ animation: 'float 4.5s ease-in-out infinite', animationDelay: '2s' }} />
        </div>
        
        {/* Subtle dotted pattern */}
        <div className="absolute inset-0 opacity-5">
          {[...Array(12)].map((_, i) => (
            <div key={`row-${i}`} className="flex justify-around" style={{ marginTop: '8%' }}>
              {[...Array(8)].map((_, j) => (
                <div key={`dot-${i}-${j}`} className="w-1 h-1 rounded-full bg-[#4EF0A0]" />
              ))}
            </div>
          ))}
        </div>
        
        {/* Smooth organic snake */}
        <div className="relative z-10 flex items-center" style={{ animation: 'float 2.8s ease-in-out infinite' }}>
          {/* Snake head - rounded with gradient and eyes */}
          <div className={`${fullscreen ? 'h-12 w-12' : 'h-10 w-10'} relative rounded-[20px] flex items-center justify-center`}
            style={{ 
              background: 'linear-gradient(135deg, #60FFA8 0%, #4EF0A0 50%, #2DC078 100%)',
              boxShadow: '0 0 20px rgba(78, 240, 160, 0.5), inset 0 2px 6px rgba(255,255,255,0.3), inset 0 -2px 4px rgba(0,0,0,0.2)'
            }}
          >
            {/* Eyes */}
            <div className="flex gap-1.5">
              <div className={`${fullscreen ? 'h-2.5 w-2.5' : 'h-2 w-2'} rounded-full bg-[#1A1A2E] relative`}>
                <div className="absolute top-0 right-0 w-1 h-1 rounded-full bg-white/80" />
              </div>
              <div className={`${fullscreen ? 'h-2.5 w-2.5' : 'h-2 w-2'} rounded-full bg-[#1A1A2E] relative`}>
                <div className="absolute top-0 right-0 w-1 h-1 rounded-full bg-white/80" />
              </div>
            </div>
            {/* Tongue */}
            <div className="absolute left-full top-1/2 -translate-y-1/2 ml-0.5">
              <div className="w-3 h-0.5 bg-[#FF6B6B] rounded-full" />
            </div>
          </div>
          
          {/* Snake body segments - smooth curved connection */}
          <div className="flex items-center -ml-2">
            {[...Array(5)].map((_, i) => {
              const size = fullscreen ? 11 - i * 0.4 : 9 - i * 0.3;
              const opacity = 1 - i * 0.12;
              const greenIntensity = 160 - i * 15;
              
              return (
                <div 
                  key={i} 
                  className="rounded-[18px] -ml-1.5"
                  style={{ 
                    width: `${size * 4}px`,
                    height: `${size * 4}px`,
                    background: `linear-gradient(135deg, rgba(96, 255, 168, ${opacity}) 0%, rgba(78, 240, ${greenIntensity}, ${opacity}) 50%, rgba(45, 192, 120, ${opacity * 0.9}) 100%)`,
                    boxShadow: `0 0 ${12 - i * 2}px rgba(78, 240, 160, ${0.3 - i * 0.04})`,
                    opacity: opacity
                  }}
                />
              );
            })}
          </div>
        </div>
        
        {/* Enhanced food - apple/fruit style */}
        <div className={`relative z-10 ${fullscreen ? 'mt-8' : 'mt-6'}`}>
          <div className={`${fullscreen ? 'h-10 w-10' : 'h-8 w-8'} relative rounded-full`}
            style={{ 
              background: 'linear-gradient(135deg, #FF916C 0%, #FF6B4A 50%, #E8553D 100%)',
              boxShadow: '0 0 24px rgba(255, 145, 108, 0.7), 0 4px 12px rgba(0,0,0,0.3), inset -3px -3px 6px rgba(0,0,0,0.2), inset 3px 3px 6px rgba(255,255,255,0.3)'
            }}
          >
            {/* Highlight shine */}
            <div className="absolute top-[20%] left-[25%] w-[35%] h-[35%] rounded-full bg-white/40 blur-[2px]" />
            {/* Leaf on top */}
            <div className="absolute -top-1 left-1/2 -translate-x-1/2">
              <div className="w-2 h-3 rounded-full bg-[#4EF0A0] transform -rotate-12" style={{ clipPath: 'polygon(50% 0%, 100% 100%, 0% 100%)' }} />
            </div>
          </div>
        </div>
      </div>
    )
  }
  
  if (game.slug === 'geodash') {
    return (
      <div className={`relative flex flex-col items-center justify-center overflow-hidden bg-[#0a0e1a] ${heightClass}`}>
        {/* Blinking stars */}
        <div className="absolute inset-0">
          {[...Array(30)].map((_, i) => {
            const size = Math.random() > 0.7 ? 2 : 1;
            const left = Math.random() * 100;
            const top = Math.random() * 100;
            const duration = 2 + Math.random() * 3;
            const delay = Math.random() * 2;
            
            return (
              <div
                key={i}
                className="absolute rounded-full bg-white"
                style={{
                  width: `${size}px`,
                  height: `${size}px`,
                  left: `${left}%`,
                  top: `${top}%`,
                  animation: `blink ${duration}s ease-in-out infinite`,
                  animationDelay: `${delay}s`
                }}
              />
            );
          })}
        </div>
        
        {/* Ground with glow */}
        <div className="absolute bottom-0 left-0 right-0 h-12 bg-gradient-to-t from-[#1a4a7a] to-transparent" />
        <div className="absolute bottom-12 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#00ff87] to-transparent shadow-[0_0_8px_rgba(0,255,135,0.6)]" />
        
        {/* Spikes with gradient */}
        {[15, 32, 52, 72, 88].map((left, i) => (
          <div key={i} className="absolute bottom-12" style={{ left: `${left}%` }}>
            <div className="w-0 h-0" style={{ 
              borderLeft: '10px solid transparent', 
              borderRight: '10px solid transparent', 
              borderBottom: '18px solid #e0e0e0',
              filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))'
            }} />
          </div>
        ))}
        
        {/* Main Cube - centered and animated */}
        <div 
          className={`relative ${fullscreen ? 'h-16 w-16' : 'h-12 w-12'} rounded-md flex items-center justify-center`}
          style={{ 
            background: 'linear-gradient(135deg, #00ff87 0%, #00d9ff 50%, #00ff87 100%)',
            animation: 'bounce-slow 1.5s ease-in-out infinite',
            boxShadow: '0 0 20px rgba(0,255,135,0.6), inset 0 0 10px rgba(255,255,255,0.3)',
            border: '3px solid rgba(0,0,0,0.4)',
            transform: 'rotate(45deg)'
          }}
        >
          {/* Inner highlight */}
          <div className={`${fullscreen ? 'h-8 w-8' : 'h-6 w-6'} rounded-sm bg-gradient-to-br from-white/40 to-transparent`} />
          
          {/* Corner accents */}
          <div className="absolute top-1 left-1 w-2 h-2 bg-white/60 rounded-sm" style={{ transform: 'rotate(-45deg)' }} />
          <div className="absolute bottom-1 right-1 w-2 h-2 bg-black/20 rounded-sm" style={{ transform: 'rotate(-45deg)' }} />
        </div>
        
        {/* Trail particles behind cube */}
        {fullscreen && [0, 1, 2].map((i) => (
          <div 
            key={`trail-${i}`}
            className="absolute w-3 h-3 rounded-sm"
            style={{
              left: `${30 - (i * 8)}%`,
              top: '50%',
              background: 'linear-gradient(135deg, #00ff87, #00d9ff)',
              opacity: 0.3 - (i * 0.1),
              transform: 'rotate(45deg)',
              animation: `float ${1.5 + i * 0.2}s ease-in-out infinite`,
              animationDelay: `${i * 0.1}s`
            }}
          />
        ))}
      </div>
    )
  }
  
  if (game.slug === 'stack') {
    const bw = fullscreen
      ? [130, 110, 90, 70, 52]
      : [110,  92, 74, 56, 40]
    const bh = fullscreen ? 22 : 18
    const colors = [
      { top: '#ff6b9d', bot: '#c2185b', glow: 'rgba(255,107,157,0.55)' },
      { top: '#ffd93d', bot: '#f59e0b', glow: 'rgba(255,217,61,0.55)'  },
      { top: '#6bcf7f', bot: '#2e7d32', glow: 'rgba(107,207,127,0.55)' },
      { top: '#4d9fff', bot: '#1565c0', glow: 'rgba(77,159,255,0.55)'  },
      { top: '#c77dff', bot: '#6a1b9a', glow: 'rgba(199,125,255,0.55)' },
    ]
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden ${heightClass}`}
        style={{ background: 'linear-gradient(160deg, #0f0c29 0%, #302b63 55%, #24243e 100%)' }}
      >
        {/* Starfield */}
        {[...Array(30)].map((_, i) => (
          <div key={i} className="absolute rounded-full bg-white"
            style={{
              width: i % 5 === 0 ? 2 : 1, height: i % 5 === 0 ? 2 : 1,
              left: `${(i * 41 + 9) % 100}%`, top: `${(i * 57 + 13) % 100}%`,
              opacity: 0.3 + (i % 4) * 0.15,
              animation: `blink ${2 + (i % 3)}s ease-in-out ${(i * 0.25) % 2}s infinite`,
            }}
          />
        ))}

        {/* Crane — fixed top-right */}
        <div className="absolute" style={{ top: fullscreen ? '6%' : '5%', right: '16%' }}>
          {/* Vertical pole */}
          <div className="absolute right-3 top-0 w-0.5 h-12 rounded-full bg-white/40" />
          {/* Horizontal arm */}
          <div className="absolute top-0 w-10 h-0.5 rounded-full bg-white/40" style={{ right: '100%', transform: 'translateX(12px)' }} />
          {/* Rope */}
          <div className="absolute w-px bg-white/50"
            style={{ height: 24, top: 1, right: 'calc(100% - 10px)',
              transformOrigin: 'top center', animation: 'swing 2.2s ease-in-out infinite' }} />
          {/* Rectangular hanging block */}
          <div className="absolute"
            style={{
              width: fullscreen ? 54 : 44, height: fullscreen ? 18 : 14,
              top: 26, right: 'calc(100% - 10px)', transform: 'translateX(50%)',
              borderRadius: 4,
              background: 'linear-gradient(180deg, #ffd93d 0%, #f59e0b 100%)',
              boxShadow: '0 0 16px rgba(255,217,61,0.6), 0 4px 0 rgba(0,0,0,0.4), inset 0 2px 5px rgba(255,255,255,0.5)',
              border: '1.5px solid rgba(255,255,255,0.3)',
              animation: 'swing 2.2s ease-in-out infinite', transformOrigin: 'top center',
            }}>
            <div className="absolute inset-x-[12%] top-0 h-[40%] rounded-t bg-gradient-to-b from-white/55 to-transparent" />
          </div>
        </div>

        {/* Stacked rectangular tower — widest at bottom */}
        <div className="relative z-10 flex flex-col items-center"
          style={{ gap: 4, animation: 'float 3s ease-in-out infinite' }}>
          {bw.map((w, i) => (
            <div key={i} className="relative" style={{ width: w, height: bh }}>
              {/* Block face */}
              <div className="absolute inset-0"
                style={{
                  borderRadius: 5,
                  background: `linear-gradient(180deg, ${colors[i].top} 0%, ${colors[i].bot} 100%)`,
                  boxShadow: `0 0 18px ${colors[i].glow}, 0 5px 0 rgba(0,0,0,0.45), inset 0 2px 6px rgba(255,255,255,0.5), inset 0 -2px 4px rgba(0,0,0,0.3)`,
                  border: '1.5px solid rgba(255,255,255,0.25)',
                }}
              />
              {/* Gloss strip */}
              <div className="absolute rounded-t"
                style={{ left: '10%', right: '10%', top: 0, height: '40%',
                  background: 'linear-gradient(to bottom, rgba(255,255,255,0.6), transparent)' }} />
              {/* Left shine dot */}
              <div className="absolute top-[15%] left-[8%] w-2 h-2 rounded-full bg-white/35" />
              {/* Score notch line */}
              <div className="absolute top-1/2 left-[12%] right-[12%] -translate-y-1/2 h-px bg-white/10" />
            </div>
          ))}
          {/* Tower shadow */}
          <div className="rounded-full bg-black/30 blur-sm mt-1"
            style={{ width: bw[0] + 8, height: 6 }} />
        </div>

        {/* Floor glow */}
        <div className="absolute bottom-[10%] left-1/2 -translate-x-1/2 rounded-full"
          style={{ width: fullscreen ? 170 : 140, height: 20,
            background: 'radial-gradient(ellipse at center, rgba(199,125,255,0.25) 0%, transparent 70%)',
            filter: 'blur(8px)' }} />
      </div>
    )
  }
  
  if (game.slug === 'higherorlower') {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden ${heightClass}`}
        style={{ background: 'linear-gradient(160deg, #0d0b1e 0%, #1a1035 50%, #0a0e1a 100%)' }}
      >
        <style>{`
          @keyframes holArrowUp {
            0%, 100% { transform: translateY(0px); opacity: 1; }
            50% { transform: translateY(-10px); opacity: 0.7; }
          }
          @keyframes holArrowDown {
            0%, 100% { transform: translateY(0px); opacity: 1; }
            50% { transform: translateY(10px); opacity: 0.7; }
          }
          @keyframes holPulseGreen {
            0%, 100% { text-shadow: 0 0 20px rgba(78,240,100,0.6), 0 0 40px rgba(78,240,100,0.3); }
            50% { text-shadow: 0 0 35px rgba(78,240,100,1), 0 0 70px rgba(78,240,100,0.5); }
          }
          @keyframes holPulseRed {
            0%, 100% { text-shadow: 0 0 20px rgba(255,80,80,0.6), 0 0 40px rgba(255,80,80,0.3); }
            50% { text-shadow: 0 0 35px rgba(255,80,80,1), 0 0 70px rgba(255,80,80,0.5); }
          }
          @keyframes holBgPulse {
            0%, 100% { opacity: 0.12; }
            50% { opacity: 0.22; }
          }
        `}</style>

        {/* Background glow orbs */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div
            className="absolute rounded-full"
            style={{
              width: fullscreen ? 260 : 200,
              height: fullscreen ? 260 : 200,
              top: '-10%', left: '-10%',
              background: 'radial-gradient(circle, rgba(78,240,100,0.18) 0%, transparent 70%)',
              animation: 'holBgPulse 2.5s ease-in-out infinite',
              filter: 'blur(30px)',
            }}
          />
          <div
            className="absolute rounded-full"
            style={{
              width: fullscreen ? 260 : 200,
              height: fullscreen ? 260 : 200,
              bottom: '-10%', right: '-10%',
              background: 'radial-gradient(circle, rgba(255,80,80,0.18) 0%, transparent 70%)',
              animation: 'holBgPulse 2.5s ease-in-out infinite',
              animationDelay: '1.25s',
              filter: 'blur(30px)',
            }}
          />
        </div>

        {/* Main logo block */}
        <div className="relative z-10 flex flex-col items-center select-none" style={{ gap: fullscreen ? 4 : 2 }}>

          {/* "THE" label */}
          <span
            className="font-black tracking-[0.25em] text-white/60 uppercase"
            style={{ fontSize: fullscreen ? 13 : 11, letterSpacing: '0.3em' }}
          >
            THE
          </span>

          {/* HIGHER row */}
          <div className="flex items-center gap-2">
            {/* Up arrow */}
            <svg
              width={fullscreen ? 32 : 24}
              height={fullscreen ? 38 : 28}
              viewBox="0 0 32 38"
              fill="none"
              style={{ animation: 'holArrowUp 1.6s ease-in-out infinite', flexShrink: 0 }}
            >
              <path d="M16 2 L30 22 H20 V36 H12 V22 H2 Z" fill="#4EF064" stroke="#2DC04A" strokeWidth="1.5" strokeLinejoin="round"/>
            </svg>

            <span
              className="font-black uppercase leading-none"
              style={{
                fontSize: fullscreen ? 52 : 38,
                color: '#4EF064',
                animation: 'holPulseGreen 2s ease-in-out infinite',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                letterSpacing: '-0.02em',
                WebkitTextStroke: fullscreen ? '1.5px #2DC04A' : '1px #2DC04A',
              }}
            >
              HIGHER
            </span>
          </div>

          {/* LOWER row */}
          <div className="flex items-center gap-2">
            <span
              className="font-black uppercase leading-none"
              style={{
                fontSize: fullscreen ? 52 : 38,
                color: '#FF5050',
                animation: 'holPulseRed 2s ease-in-out infinite',
                animationDelay: '1s',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                letterSpacing: '-0.02em',
                WebkitTextStroke: fullscreen ? '1.5px #C83030' : '1px #C83030',
              }}
            >
              LOWER
            </span>

            {/* Down arrow */}
            <svg
              width={fullscreen ? 32 : 24}
              height={fullscreen ? 38 : 28}
              viewBox="0 0 32 38"
              fill="none"
              style={{ animation: 'holArrowDown 1.6s ease-in-out infinite', flexShrink: 0 }}
            >
              <path d="M16 36 L30 16 H20 V2 H12 V16 H2 Z" fill="#FF5050" stroke="#C83030" strokeWidth="1.5" strokeLinejoin="round"/>
            </svg>
          </div>

          {/* "GAME" label */}
          <span
            className="font-black tracking-[0.3em] text-white/70 uppercase"
            style={{ fontSize: fullscreen ? 15 : 12, letterSpacing: '0.35em' }}
          >
            GAME
          </span>
        </div>


      </div>
    )
  }

  return (
    <div className={`relative flex flex-col items-center justify-center overflow-hidden bg-[#302A52] ${heightClass}`}>
      <span className={fullscreen ? "text-7xl" : "text-5xl"}>🎮</span>
    </div>
  )
}

export default ArcadeHome
