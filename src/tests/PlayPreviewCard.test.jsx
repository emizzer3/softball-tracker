// src/tests/PlayPreviewCard.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PlayPreviewCard from '../components/PlayPreviewCard'
import { parseUtterance } from '../voice/parsePlay'

const ctx = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('PlayPreviewCard', () => {
  it('shows the heard transcript', () => {
    render(<PlayPreviewCard result={parseUtterance('single', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByText(/single/)).toBeInTheDocument()
  })

  it('lists one row per parsed event', () => {
    const result = parseUtterance('strike, ball, single into right field', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getAllByTestId('preview-event')).toHaveLength(3)
  })

  it('shows the hit zone when present', () => {
    render(<PlayPreviewCard result={parseUtterance('single to right field', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByText('RF')).toBeInTheDocument()
  })

  it('marks low confidence results', () => {
    render(<PlayPreviewCard result={parseUtterance('single blorp', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByTestId('confidence-flag')).toHaveTextContent(/low/i)
  })

  it('shows failed clauses without hiding successful ones', () => {
    const result = parseUtterance('single, total nonsense', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()
    expect(screen.getAllByTestId('preview-event')).toHaveLength(1)
  })

  it('passes only successful events to onConfirm', async () => {
    const onConfirm = vi.fn()
    const result = parseUtterance('single, total nonsense', ctx)
    render(<PlayPreviewCard result={result} onConfirm={onConfirm} onReject={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0]).toHaveLength(1)
  })

  it('calls onReject when redo is pressed', async () => {
    const onReject = vi.fn()
    render(<PlayPreviewCard result={parseUtterance('single', ctx)} onConfirm={() => {}} onReject={onReject} />)
    await userEvent.click(screen.getByRole('button', { name: /redo/i }))
    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it('shows unmatched leftover words for a low-confidence event, not just the flag', () => {
    const result = parseUtterance('single blorp', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByTestId('preview-event')).toHaveTextContent(/blorp/)
  })

  it('does not label an error play as "out recorded by" since the batter reaches base', () => {
    const result = parseUtterance('error by the shortstop', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.queryByText(/out recorded/i)).not.toBeInTheDocument()
    // Positive assertion: the neutral "error:" label is actually shown, not
    // just the absence of the wrong wording.
    expect(screen.getByTestId('preview-event')).toHaveTextContent(/error: Sarah/)
  })

  it('renders a Tier 3 action event without crashing or leaving the code blank', () => {
    const result = parseUtterance('stolen base', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getAllByTestId('preview-event')).toHaveLength(1)
    // The actual action label must render, not just any non-empty string.
    expect(screen.getByTestId('preview-event')).toHaveTextContent('Stolen Base')
  })

  it('renders all four fielder credits on a 6-4-3 double play chain', () => {
    const result = parseUtterance('fielders choice turned two 6 4 3', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    const row = screen.getByTestId('preview-event')
    // assist=Sarah (SS), putout=Beth (2B), assist2=Beth (2B), putout2=Kim (1B)
    expect(row).toHaveTextContent('Sarah')
    expect(row).toHaveTextContent('Beth')
    expect(row).toHaveTextContent('Kim')
    expect(row).toHaveTextContent('DP')
  })

  it('does not label an error play\'s assist as an out either', () => {
    const result = parseUtterance('error 6 4', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    const row = screen.getByTestId('preview-event')
    // assist=Sarah (SS), putout=Beth (2B) on an E code — neither carries the
    // out-implying "A"/"PO" tags; assist gets a neutral "assist:" label and
    // putout gets the neutral "error:" label.
    expect(row).not.toHaveTextContent(/\bA Sarah\b/)
    expect(row).toHaveTextContent(/assist: Sarah/)
    expect(row).toHaveTextContent(/error: Beth/)
  })
})
