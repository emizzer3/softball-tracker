import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VoiceLabPage, { buildCorpusEntry } from '../pages/VoiceLabPage'
import { parseUtterance } from '../voice/parsePlay'

beforeEach(() => localStorage.clear())

describe('VoiceLabPage', () => {
  it('parses typed input and shows a preview', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single to right field')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByText('1B')).toBeInTheDocument()
    expect(screen.getByText('RF')).toBeInTheDocument()
  })

  it('shows a parse failure without crashing', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'total nonsense')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()
  })

  it('lets base state be toggled and affects validation', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single two runs scored')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /toggle 2nd/i }))
    await userEvent.click(screen.getByRole('button', { name: /toggle 3rd/i }))
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.queryByTestId('preview-error')).not.toBeInTheDocument()
  })

  it('writes nothing to localStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('calls onBack when back is pressed', async () => {
    const onBack = vi.fn()
    render(<VoiceLabPage onBack={onBack} />)
    await userEvent.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('emits a corpus-ready entry whose expected matches the reduced parseUtterance result', () => {
    const context = {
      battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
      playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
      bases: [false, false, false],
      outs: 0,
      isOurBatting: true,
      batterType: 'BBH',
    }
    const transcript = 'single to right field'
    const result = parseUtterance(transcript, context)
    const entry = buildCorpusEntry(transcript, context, result)

    // Full corpus fixture schema (src/tests/fixtures/voice-corpus.json).
    expect(entry).toHaveProperty('utterance', transcript)
    expect(entry).toHaveProperty('context')
    expect(entry).toHaveProperty('status')
    expect(entry).toHaveProperty('expected')
    expect(entry).toHaveProperty('note')
    expect(typeof entry.note).toBe('string')

    // Reduction mirrors runEntry() in src/tests/voice.corpus.test.js:49-63 —
    // duplicated here (not imported) because that file isn't set up to
    // export it; this pins the two down against silent divergence.
    const okEvents = result.events.filter(e => e.ok)
    const failedEvents = result.events.filter(e => !e.ok)
    const expectedReduction = {
      codes: okEvents.filter(e => e.kind === 'outcome').map(e => e.play.code),
      hitZones: okEvents.filter(e => e.kind === 'outcome').map(e => e.play.hitZone),
      counts: okEvents.filter(e => e.kind === 'count').map(e => e.count),
      actions: okEvents.filter(e => e.kind === 'action').map(e => e.action),
      failures: failedEvents.map(e => e.reason),
      unmatched: okEvents.flatMap(e => e.unmatched),
    }
    expect(entry.expected).toEqual(expectedReduction)

    // Context matching the corpus suite's own defaults exactly should not
    // need to travel with the entry.
    expect(entry.context).toEqual({})
  })

  it('includes context overrides that differ from the corpus defaults', () => {
    const context = {
      battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
      playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
      bases: [true, false, false],
      outs: 1,
      isOurBatting: true,
      batterType: 'SBH',
    }
    const transcript = 'single two runs scored'
    const result = parseUtterance(transcript, context)
    const entry = buildCorpusEntry(transcript, context, result)

    expect(entry.context).toEqual({ bases: [true, false, false], outs: 1, batterType: 'SBH' })
  })
})
