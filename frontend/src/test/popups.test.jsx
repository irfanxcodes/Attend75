import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StickerSheet, { SheetTitle } from '../components/common/StickerSheet'
import { FollowCreatorCard } from '../components/common/FollowCreatorBanner'
import GuestLoginPrompt from '../components/common/GuestLoginPrompt'

describe('StickerSheet', () => {
  it('renders as a labelled modal dialog when open', () => {
    render(
      <StickerSheet open onClose={() => {}} labelledBy="t">
        <SheetTitle id="t">Hello</SheetTitle>
      </StickerSheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Hello' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('renders nothing when closed', () => {
    render(<StickerSheet open={false} onClose={() => {}}><p>Hidden</p></StickerSheet>)
    expect(screen.queryByText('Hidden')).toBeNull()
  })

  it('closes on Escape and on backdrop tap, but not on a tap inside', () => {
    const onClose = vi.fn()
    render(<StickerSheet open onClose={onClose}><p>Body</p></StickerSheet>)
    fireEvent.click(screen.getByText('Body'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('dialog').parentElement)
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('GuestLoginPrompt', () => {
  it('names the feature in the title', () => {
    render(
      <MemoryRouter>
        <GuestLoginPrompt isOpen onClose={() => {}} featureName="mail your faculty" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('dialog', { name: 'Log in to mail your faculty' })).toBeInTheDocument()
  })
})

describe('FollowCreatorCard', () => {
  beforeEach(() => localStorage.clear())

  it('links to Instagram and stays hidden after "Hide"', () => {
    const { unmount } = render(<FollowCreatorCard />)
    expect(screen.getByRole('link', { name: /open instagram/i })).toHaveAttribute('href', 'https://www.instagram.com/attend.75/')
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByRole('link', { name: /open instagram/i })).toBeNull()
    unmount()
    render(<FollowCreatorCard />)
    expect(screen.queryByRole('link', { name: /open instagram/i })).toBeNull()
  })
})
