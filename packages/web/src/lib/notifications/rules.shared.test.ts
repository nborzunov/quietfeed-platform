import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyNotifyChange as domainRule } from '../../../../api/src/domain/subscriptions/notifyChange.ts'
import { applyNotifyChange } from './rules.ts'

test('the optimistic Notify change is the API domain rule itself', () => {
	for (const notify of [false, true])
		for (const email of [false, true])
			for (const change of [
				{},
				{ notify: true },
				{ notify: false },
				{ email: true },
				{ email: false },
				{ notify: true, email: false },
				{ notify: false, email: true },
			])
				for (const globalEmail of [false, true]) {
					const shown = applyNotifyChange(
						{ rssLink: 'r', notify, email },
						change,
						{ email: globalEmail },
					)
					assert.deepEqual(
						{ notify: shown.notify, email: shown.email },
						domainRule({ notify, email }, change, globalEmail),
					)
				}
})
