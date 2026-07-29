import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VoiceLabPage from '../pages/VoiceLabPage'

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
})
