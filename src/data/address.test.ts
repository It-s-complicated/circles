import { expect, it } from 'vite-plus/test'

import { isSameAddress } from './address.ts'

it('recognizes the address of a submission, whatever the order of its fields', () => {
  const address = { owner: 'milo.test', key: 'circle' }
  expect(isSameAddress({ key: 'circle', owner: 'milo.test' }, address)).toBe(true)
  expect(isSameAddress({ key: 'milo.test', owner: 'circle' }, address)).toBe(false)
  expect(isSameAddress(undefined, address)).toBe(false)
})
