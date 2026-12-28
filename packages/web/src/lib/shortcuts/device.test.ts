import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isAppleDevice } from './device.ts'

test('Macs, iPhones and iPads are Apple devices', () => {
	for (const platform of ['macOS', 'MacIntel', 'iPhone', 'iPad'])
		assert.equal(isAppleDevice({ platform }), true, platform)
	for (const platform of ['Linux x86_64', 'Win32', 'Windows', 'Android', ''])
		assert.equal(isAppleDevice({ platform }), false, platform)
	// The newer name wins; browsers without either count as other devices.
	assert.equal(
		isAppleDevice({
			platform: 'Linux x86_64',
			userAgentData: { platform: 'macOS' },
		}),
		true,
	)
	assert.equal(isAppleDevice({}), false)
	assert.equal(isAppleDevice(undefined), false)
})
