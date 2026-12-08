import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

describe('Firebase background notification worker', () => {
  it('uses the logical dedupe key without renotifying', async () => {
    const source = readFileSync('public/firebase-messaging-sw.js', 'utf8')
    let backgroundHandler
    const showNotification = vi.fn().mockResolvedValue(undefined)
    const messaging = {
      onBackgroundMessage(callback) {
        backgroundHandler = callback
      },
    }
    const context = {
      importScripts: vi.fn(),
      firebase: {
        initializeApp: vi.fn(),
        messaging: () => messaging,
      },
      self: {
        location: { origin: 'https://attend75.xyz' },
        registration: { showNotification },
        addEventListener: vi.fn(),
      },
      URL,
      Date,
    }

    vm.runInNewContext(source, context)
    await backgroundHandler({
      data: {
        title: 'Class soon',
        body: 'FM starts in 15 minutes',
        category: 'timetable',
        dedupeKey: 'class:2026-12-08:1030:FM-L',
      },
    })

    expect(showNotification).toHaveBeenCalledOnce()
    const [, options] = showNotification.mock.calls[0]
    expect(options.tag).toBe('attend75-class:2026-12-08:1030:FM-L')
    expect(options.renotify).toBe(false)
  })
})
