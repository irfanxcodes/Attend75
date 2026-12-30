import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Leaderboard from '../components/arcade/Leaderboard'
import { getLeaderboard } from '../services/arcadeApi'

vi.mock('../services/arcadeApi', () => ({ getLeaderboard: vi.fn() }))

const NAMES = [
  ['Mandozai Sinem Khan', 10550],
  ['Krishna Kumar Yadav', 8850],
  ['Sufiyan Mohiuddin Khazi', 6350],
  ['Edla Varun Reddy', 4950],
  ['Aseya Fatima', 4550],
  ['Mohammad Arshad', 4550],
  ['Irfan Ansari', 3600],
  ['Fefar Yash', 3178],
]
const entries = NAMES.map(([username, score], index) => ({ rank: index + 1, username, score, user_id: `u${index + 1}` }))

beforeEach(() => vi.clearAllMocks())

describe('Leaderboard', () => {
  it('shows the top three on a podium and everyone else in the list', async () => {
    getLeaderboard.mockResolvedValue({ entries, user_entry: null })
    render(<Leaderboard gameSlug="stack" token="t" />)

    const podium = await screen.findByRole('group', { name: 'Top three players' })
    expect(within(podium).getByText('Mandozai')).toBeInTheDocument()
    expect(within(podium).getByText('10,550')).toBeInTheDocument()
    expect(within(podium).getByText('Krishna')).toBeInTheDocument()
    expect(within(podium).getByText('Sufiyan')).toBeInTheDocument()

    const list = screen.getByRole('list', { name: 'Leaderboard' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    expect(within(list).getByText('Edla Varun Reddy')).toBeInTheDocument()
    expect(within(list).queryByText('Mandozai Sinem Khan')).not.toBeInTheDocument()
  })

  it('marks your own row and says how many points pass the player above', async () => {
    getLeaderboard.mockResolvedValue({ entries, user_entry: entries[6] })
    render(<Leaderboard gameSlug="stack" token="t" />)

    const mine = await screen.findByText('Irfan Ansari')
    expect(mine.closest('[aria-current="true"]')).not.toBeNull()
    expect(screen.getByText('YOU')).toBeInTheDocument()
    // Mohammad has 4,550 and ties keep the earlier player, so 951 points pass him.
    expect(screen.getByText('951 to pass #6')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Your rank/)).not.toBeInTheDocument()
  })

  it('pins your rank at the bottom when you are below the list', async () => {
    const last = { rank: 8, username: 'Fefar Yash', score: 3178, user_id: 'u8' }
    const me = { rank: 9, username: 'Irfan Ansari', score: 3000, user_id: 'me' }
    getLeaderboard.mockResolvedValue({ entries, user_entry: me })
    render(<Leaderboard gameSlug="stack" token="t" />)

    const pinned = await screen.findByLabelText('Your rank: 9')
    expect(within(pinned).getByText('#9')).toBeInTheDocument()
    expect(within(pinned).getByText('3,000')).toBeInTheDocument()
    expect(within(pinned).getByText(`${(last.score - me.score + 1).toLocaleString('en-IN')} to pass #8`)).toBeInTheDocument()
  })

  it('highlights you on the podium without a gap chip', async () => {
    getLeaderboard.mockResolvedValue({ entries, user_entry: entries[1] })
    render(<Leaderboard gameSlug="stack" token="t" />)

    const podium = await screen.findByRole('group', { name: 'Top three players' })
    expect(within(podium).getByText('YOU')).toBeInTheDocument()
    expect(screen.queryByText(/to pass/)).not.toBeInTheDocument()
  })

  it('lists everyone when there are fewer than three players', async () => {
    getLeaderboard.mockResolvedValue({ entries: entries.slice(0, 2), user_entry: null })
    render(<Leaderboard gameSlug="stack" token="t" />)

    await screen.findByText('Mandozai Sinem Khan')
    expect(screen.queryByRole('group', { name: 'Top three players' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('says so when nobody has played, and lets you retry after an error', async () => {
    getLeaderboard.mockResolvedValueOnce({ entries: [], user_entry: null })
    const { unmount } = render(<Leaderboard gameSlug="stack" token="t" />)
    expect(await screen.findByText('No scores yet')).toBeInTheDocument()
    unmount()

    getLeaderboard.mockRejectedValueOnce(new Error('Server is down')).mockResolvedValueOnce({ entries, user_entry: null })
    render(<Leaderboard gameSlug="stack" token="t" />)
    expect(await screen.findByText('Server is down')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Edla Varun Reddy')).toBeInTheDocument())
  })
})
