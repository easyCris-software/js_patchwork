import { expect, it } from 'vitest'
import { launchOptions } from '../e2e/harness'

it('M5 gate fix: launches headed walkthroughs with slowMo 100 ms, headless ones and timed trials without it', () => {
  expect(launchOptions({ headed: true })).toEqual({ headless: false, slowMo: 100 })
  expect(launchOptions({ headed: false })).toEqual({ headless: true, slowMo: 0 })
  expect(launchOptions({ headed: true, slowMo: 0 })).toEqual({ headless: false, slowMo: 0 }) // Task 22's timed trials
})
