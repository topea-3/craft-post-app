import { describe, expect, it } from 'vitest'
import { appNavigationItems } from './appNavigation'

describe('appNavigationItems', () => {
  it('places help after backup and points it at /help', () => {
    expect(appNavigationItems.at(-2)).toEqual({ to: '/settings/backup', label: 'バックアップ' })
    expect(appNavigationItems.at(-1)).toEqual({ to: '/help', label: 'ヘルプ' })
  })
})
