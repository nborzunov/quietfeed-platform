import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAccountSync } from './account-sync.ts'

/** Two tabs sharing one localStorage: a write fires `storage` only in the other tab. */
function tabsWithoutBroadcastChannel() {
	const values = new Map<string, string>()
	const windows = [new EventTarget(), new EventTarget()]
	const tab = (index: number) =>
		createAccountSync({
			BroadcastChannel: undefined,
			window: windows[index],
			storage: {
				setItem(key: string, value: string) {
					values.set(key, value)
					const other = windows[1 - index]!
					const event = Object.assign(new Event('storage'), {
						key,
						newValue: value,
					})
					other.dispatchEvent(event)
				},
			},
		})
	return [tab(0), tab(1)] as const
}

test('without BroadcastChannel, tabs hear account changes through storage events', () => {
	const [first, second] = tabsWithoutBroadcastChannel()
	let firstHeard = 0
	let secondHeard = 0
	first.listen(() => firstHeard++)
	const stop = second.listen(() => secondHeard++)
	first.announce()
	assert.equal(secondHeard, 1)
	assert.equal(firstHeard, 0, 'a tab does not hear itself')
	second.announce()
	assert.equal(firstHeard, 1)
	stop()
	first.announce()
	assert.equal(secondHeard, 1, 'a stopped listener hears nothing')
})

test('with BroadcastChannel, tabs hear each other and not themselves', async () => {
	const first = createAccountSync({ BroadcastChannel })
	const second = createAccountSync({ BroadcastChannel })
	let firstHeard = 0
	let secondHeard = 0
	first.listen(() => firstHeard++)
	second.listen(() => secondHeard++)
	first.announce()
	await new Promise((resolve) => setTimeout(resolve, 20))
	assert.equal(secondHeard, 1)
	assert.equal(firstHeard, 0)
	first.close()
	second.close()
})
