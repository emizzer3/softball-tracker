import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VoiceLabPage, { buildCorpusEntry } from '../pages/VoiceLabPage'
import { parseUtterance } from '../voice/parsePlay'
import { reduceResult } from '../voice/reduceResult'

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

    // Asserted against the SHARED reducer that the corpus suite also uses —
    // not a hand-typed copy. A copy here would drift from the real reduction
    // and this test would keep passing while the sandbox emitted entries that
    // fail the moment they are pasted into the fixture.
    expect(entry.expected).toEqual(reduceResult(result))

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
