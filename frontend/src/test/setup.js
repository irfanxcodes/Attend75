import '@testing-library/jest-dom'
import React from 'react'
import { vi } from 'vitest'

// Most regression tests exercise the legacy ICFAI-only screen. Individual CMR
// tests opt in explicitly.
vi.stubEnv('VITE_CMR_ENABLED', 'false')

// Make React available globally so JSX in component files works without
// explicit imports (mirrors the automatic JSX transform used by Vite)
globalThis.React = React

// jsdom doesn't implement scrollIntoView; components call it after timers
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
