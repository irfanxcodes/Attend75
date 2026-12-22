import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkInAtPlace, fetchCityState, normalizeCityState, saveExplorerAlias } from '../services/cityApi'

afterEach(() => {
  vi.unstubAllGlobals()
})

function respond(data, { ok = true, status = 200 } = {}) {
  return vi.fn().mockResolvedValue({ ok, status, json: async () => data })
}

describe('City Clash API', () => {
  it('sends the token in the body and normalizes the state', async () => {
    const fetchMock = respond({
      status: 'success',
      data: {
        player: { alias: 'Chai Rider', college_id: 'icfai', xp: 140, level: 2, level_title: 'Rookie Explorer', level_floor_xp: 100, next_level_xp: 300, ruled: 1, discovered: 2, total_visits: 3, rank: 2 },
        places: [{
          id: 'cafe-niloufer', name: 'Cafe Niloufer', area: 'Red Hills', category: 'cafe', emoji: '🫖', rarity: 'epic', xp: 25,
          lat: 17.4006, lng: 78.46285, radius_m: 130, blurb: 'Irani chai', includes: [], distance_from_campus_km: 26.1,
          ruler: { alias: 'Haleem Hunter', college_id: 'cmr', is_me: false, visits: 3 },
          my_visits: 1, visited_today: false, first_visit_day: '2026-12-01', my_rank: 2, contenders: 2,
          challengers: [{ alias: 'Haleem Hunter', college_id: 'cmr', is_me: false, visits: 3, rank: 1 }],
        }],
        leaderboard: { players: [], me: null, colleges: [{ college_id: 'icfai', label: 'IBS / ICFAI', ruled: 4 }], total_explorers: 9 },
        quests: [{ id: 'anywhere', title: 'Check in anywhere', detail: 'Any spot', xp: 20, goal: 1, progress: 0, done: false }],
        lost: [{ place_id: 'paradise', name: 'Paradise', emoji: '🍗', new_ruler: { alias: 'Neon Nawab', college_id: 'icfai', is_me: false, visits: 4 } }],
        rules: { public_delay_minutes: 60, visits_per_day: 1, pause: { start: '01:00', end: '05:00', active: true, ends_at: '2026-12-21T23:30:00Z' } },
      },
    })
    vi.stubGlobal('fetch', fetchMock)

    const state = await fetchCityState({ token: 'secret token' })

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/city\/state$/)
    expect(url).not.toContain('secret')
    expect(JSON.parse(options.body)).toEqual({ token: 'secret token' })
    expect(state.player).toMatchObject({ alias: 'Chai Rider', collegeId: 'icfai', levelTitle: 'Rookie Explorer', nextLevelXp: 300 })
    expect(state.places[0]).toMatchObject({ radiusM: 130, myVisits: 1, ruler: { alias: 'Haleem Hunter', collegeId: 'cmr', visits: 3, isMe: false } })
    expect(state.leaderboard.colleges[0]).toEqual({ collegeId: 'icfai', label: 'IBS / ICFAI', ruled: 4 })
    expect(state.lost[0]).toMatchObject({ placeId: 'paradise', newRuler: { alias: 'Neon Nawab' } })
    expect(state.rules.pause.active).toBe(true)
  })

  it('ranks explorers within each college, even from an older server', () => {
    const state = normalizeCityState({
      leaderboard: {
        by_college: {
          cmr: { label: 'CMR', players: [{ alias: 'Neon Nawab', college_id: 'cmr', is_me: false, rank: 1, ruled: 3, xp: 120, level: 2 }], me: null, total_explorers: 4, ruled: 5 },
        },
      },
    })
    expect(state.leaderboard.byCollege.cmr).toMatchObject({
      collegeId: 'cmr', label: 'CMR', totalExplorers: 4, ruled: 5, me: null,
      players: [{ alias: 'Neon Nawab', collegeId: 'cmr', rank: 1, ruled: 3, xp: 120 }],
    })

    const legacy = normalizeCityState({
      leaderboard: {
        players: [
          { alias: 'Haleem Hunter', college_id: 'cmr', rank: 1, ruled: 2, xp: 90 },
          { alias: 'Chai Rider', college_id: 'icfai', is_me: true, rank: 2, ruled: 1, xp: 80 },
        ],
        colleges: [{ college_id: 'icfai', label: 'IBS / ICFAI', ruled: 1 }, { college_id: 'cmr', label: 'CMR', ruled: 2 }],
      },
    })
    expect(legacy.leaderboard.byCollege.icfai).toMatchObject({ totalExplorers: 1, ruled: 1, players: [{ alias: 'Chai Rider', rank: 1 }], me: { alias: 'Chai Rider', rank: 1 } })
    expect(legacy.leaderboard.byCollege.cmr.players[0]).toMatchObject({ alias: 'Haleem Hunter', rank: 1 })
  })

  it('normalizes check-in outcomes and surfaces API errors', async () => {
    vi.stubGlobal('fetch', respond({
      status: 'success',
      data: { outcome: 'counted', place_id: 'paradise', my_visits: 3, took_over: true, first_visit: false, ruler_after: { alias: 'Chai Rider', college_id: 'icfai', is_me: true, visits: 3 }, xp_gained: 45, visit_xp: 25, quests_completed: [{ id: 'food', title: 'Food trail', xp: 20 }] },
    }))
    const result = await checkInAtPlace({ token: 't', placeId: 'paradise', latitude: 17.44, longitude: 78.48, accuracy: 9 })
    expect(result).toMatchObject({ outcome: 'counted', tookOver: true, myVisits: 3, xpGained: 45, rulerAfter: { isMe: true } })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ token: 't', place_id: 'paradise', latitude: 17.44, longitude: 78.48, accuracy: 9 })

    vi.stubGlobal('fetch', respond({ status: 'error', error_code: 'ALIAS_TAKEN', message: 'Taken' }, { ok: false, status: 409 }))
    await expect(saveExplorerAlias({ token: 't', alias: 'x' })).rejects.toMatchObject({ code: 'ALIAS_TAKEN', status: 409, message: 'Taken' })
  })
})
