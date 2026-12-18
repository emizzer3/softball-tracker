import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import ScoresheetPage from '../pages/ScoresheetPage'

import SummaryPage from '../pages/SummaryPage'

afterEach(() => vi.unstubAllGlobals())

const minimalGame = {
  id: 'g1',
  date: '2024-05-15',
  gameType: 'League',
  tournamentName: '',
  home: 'Renegades',
  away: 'Bulls',
  homeScore: 8,
  awayScore: 5,
  result: 'W',
  innings: 5,
  battingOrder: ['Alice', 'Bob'],
  roster: [
    { name: 'Alice', type: 'BBH' },
    { name: 'Bob',   type: 'SBH' },
  ],
  atBats: [
    { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: '1B', rbi: 1 },
    { id: 'ab2', batter: 'Alice', inning: 2, half: 'bottom', outcome: 'HR', rbi: 2 },
    { id: 'ab3', batter: 'Bob',   inning: 1, half: 'bottom', outcome: 'K',  rbi: 0 },
    { id: 'ab4', batter: 'Bob',   inning: 2, half: 'bottom', outcome: 'BB', rbi: 0 },
  ],
  inningScores: [{ home: 3, away: 1 }, { home: 5, away: 4 }],
  playLog: [],
  fieldingLineup: {},
}

describe('ScoresheetPage share', () => {
  it('renders a Share button', () => {
    render(<ScoresheetPage game={minimalGame} onHome={() => {}} onSummary={() => {}} />)
    expect(screen.getByRole('button', { name: /share/i })).toBeInTheDocument()
  })

  it('calls navigator.share when available', async () => {
    const mockShare = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share: mockShare, clipboard: null })

    render(<ScoresheetPage game={minimalGame} onHome={() => {}} onSummary={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /share/i }))

    await waitFor(() => expect(mockShare).toHaveBeenCalledOnce())
    const call = mockShare.mock.calls[0][0]
    expect(call.title).toContain('Bulls')
    expect(call.title).toContain('Renegades')
    expect(call.text).toContain('Final: 5–8')  // away (Bulls=5) – home (Renegades=8)
    expect(call.text).toContain('Alice')
    vi.unstubAllGlobals()
  })

  it('falls back to clipboard when navigator.share not available', async () => {
    const mockWrite = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share: undefined, clipboard: { writeText: mockWrite } })

    render(<ScoresheetPage game={minimalGame} onHome={() => {}} onSummary={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /share/i }))

    await waitFor(() => expect(mockWrite).toHaveBeenCalledOnce())
    expect(mockWrite.mock.calls[0][0]).toContain('Renegades')
    vi.unstubAllGlobals()
  })

  it('shows Copied! toast after clipboard copy', async () => {
    vi.stubGlobal('navigator', { share: undefined, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })

    render(<ScoresheetPage game={minimalGame} onHome={() => {}} onSummary={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /share/i }))

    await waitFor(() => expect(screen.getByText(/copied/i)).toBeInTheDocument())
    vi.unstubAllGlobals()
  })
})

it('uses the same team totals in a timed away-game scoresheet and report', () => {
  const game = {
    ...minimalGame, weAreHome: false, timed: true, innings: 99,
    atBats: [
      { id: '1', batter: 'Alice', inning: 1, outcome: 'HR', rbi: 1 },
      { id: '2', batter: 'Subbed out', inning: 2, outcome: 'K' },
      { id: '3', batter: 'Bulls', inning: 3, outcome: '1B', rbi: 1, isOpponent: true },
    ],
    playLog: [{ type: 'putout', fielder: 'Fielding sub', inning: 3 }],
    inningScores: Array.from({ length: 99 }, () => ({ home: 0, away: 0 })),
  }
  const sheet = render(<ScoresheetPage game={game} />)
  expect(screen.getByText('Final: 5–8', { exact: false })).toBeInTheDocument()
  const batting = screen.getAllByRole('table')[1]
  expect(within(batting).getAllByRole('columnheader')).toHaveLength(11)
  expect(within(batting).getByText('Subbed out')).toBeInTheDocument()
  expect(screen.getByText('Fielding sub')).toBeInTheDocument()
  const cells = within(within(batting).getByRole('row', { name: /TOTALS/ })).getAllByRole('cell')
  expect(cells.slice(-7).map(cell => cell.textContent)).toEqual(['2', '1', '5', '1', '0', '1', '.500'])
  sheet.unmount()

  render(<SummaryPage game={game} />)
  expect(screen.getByText('Hits', { exact: true }).parentElement.textContent).toBe('Hits1')
  expect(screen.getByText('Fielding sub')).toBeInTheDocument()
})

it('offers manual copy if both sharing and clipboard fail', async () => {
  vi.stubGlobal('navigator', {
    share: vi.fn().mockRejectedValue(new Error('Unavailable')),
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
  })
  render(<ScoresheetPage game={minimalGame} />)
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  expect((await screen.findByRole('textbox', { name: 'Copy game report' })).value).toContain('Final: 5–8')
  expect(screen.queryByText('Copied!')).not.toBeInTheDocument()
})

it('draws the recorded walk award and marks legacy walks with unknown destinations', () => {
  const game = { ...minimalGame, atBats: [
    { ...minimalGame.atBats[0], outcome: 'BB', walkBase: 2 },
    { ...minimalGame.atBats[2], outcome: 'BB', walkBase: 1 },
    minimalGame.atBats[3],
  ] }
  render(<ScoresheetPage game={game} />)
  expect(screen.getByRole('img', { name: 'Walk awarded second base' }).querySelectorAll('line[stroke="#f59e0b"]')).toHaveLength(2)
  expect(screen.getByRole('img', { name: 'Walk awarded first base' }).querySelectorAll('line[stroke="#f59e0b"]')).toHaveLength(1)
  expect(screen.getByRole('img', { name: 'Walk, awarded base unknown' })).toHaveTextContent('BB?')
})
