import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { HelpPage } from './HelpPage'
import { LICENSE_LOAD_FAILED_MESSAGE, LICENSE_LOADING_MESSAGE } from './types'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const invokeMock = vi.mocked(invoke)

const licenses = {
  documents: [
    { id: 'app', title: '本体ライセンス（MIT）', body: 'MIT License\nhello' },
    { id: 'thirdPartyNotices', title: '第三者通知', body: 'Noto Serif JP notice' },
    { id: 'notoSerifJpOfl', title: 'Noto Serif JP（OFL）', body: 'SIL OPEN FONT LICENSE' },
  ],
}

describe('HelpPage', () => {
  beforeEach(() => {
    invokeMock.mockReset()
  })

  it('shows the loading message, then the MIT license in a text block', async () => {
    let resolveInvoke: (value: typeof licenses) => void = () => undefined
    invokeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInvoke = resolve
        }),
    )

    render(<HelpPage />)

    expect(screen.getByRole('heading', { name: 'ヘルプ' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'ライセンス' })).toBeInTheDocument()
    expect(screen.getByText(LICENSE_LOADING_MESSAGE)).toBeInTheDocument()

    resolveInvoke(licenses)

    expect(await screen.findByRole('tab', { name: '本体ライセンス（MIT）' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const body = screen.getByRole('tabpanel')
    expect(body.tagName).toBe('PRE')
    expect(body).toHaveTextContent('MIT License')
    expect(screen.queryByText(LICENSE_LOADING_MESSAGE)).not.toBeInTheDocument()
    expect(invokeMock).toHaveBeenCalledWith('get_bundled_licenses')
  })

  it('switches the visible body when another license tab is selected', async () => {
    const user = userEvent.setup()
    invokeMock.mockResolvedValue(licenses)
    render(<HelpPage />)

    await screen.findByRole('tab', { name: '本体ライセンス（MIT）' })
    await user.click(screen.getByRole('tab', { name: '第三者通知' }))
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Noto Serif JP notice')

    await user.click(screen.getByRole('tab', { name: 'Noto Serif JP（OFL）' }))
    expect(screen.getByRole('tabpanel')).toHaveTextContent('SIL OPEN FONT LICENSE')
  })

  it('shows the fixed error and hides license text when invoke fails', async () => {
    invokeMock.mockRejectedValue(LICENSE_LOAD_FAILED_MESSAGE)
    render(<HelpPage />)

    expect(await screen.findByText(LICENSE_LOAD_FAILED_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText('MIT License')).not.toBeInTheDocument()
  })

  it('treats an incomplete payload as a load failure', async () => {
    invokeMock.mockResolvedValue({
      documents: [{ id: 'app', title: '本体ライセンス（MIT）', body: 'MIT License' }],
    })
    render(<HelpPage />)

    expect(await screen.findByText(LICENSE_LOAD_FAILED_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
  })

  it('does not interpret license body as HTML', async () => {
    invokeMock.mockResolvedValue({
      documents: [
        { id: 'app', title: '本体ライセンス（MIT）', body: '<b>MIT License</b>' },
        { id: 'thirdPartyNotices', title: '第三者通知', body: 'notice' },
        { id: 'notoSerifJpOfl', title: 'Noto Serif JP（OFL）', body: 'ofl' },
      ],
    })
    render(<HelpPage />)

    const panel = await screen.findByRole('tabpanel')
    expect(panel).toHaveTextContent('<b>MIT License</b>')
    expect(panel.querySelector('b')).toBeNull()
  })
})
