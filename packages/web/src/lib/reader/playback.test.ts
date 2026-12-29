import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
	createPlaybackSession,
	playbackMinutesLeft,
	rowPlayback,
	type PlaybackSave,
	type PlayerControls,
} from './playback.ts'

function setup(
	answer: (save: PlaybackSave) => { finished: boolean } = () => ({
		finished: false,
	}),
) {
	let time = 0
	const saves: PlaybackSave[] = []
	const saved: Array<{ postId: string; finished: boolean; position: number }> =
		[]
	const session = createPlaybackSession({
		now: () => time,
		save: async (save) => {
			saves.push(save)
			return { finished: answer(save).finished, playback: save.playback }
		},
		onSaved: (postId, change) =>
			saved.push({
				postId,
				finished: change.finished,
				position: change.playback.position,
			}),
	})
	const at = (seconds: number) => {
		time = seconds * 1000
	}
	const play = (position: number, duration = 1000) =>
		session.report({ position, duration, playing: true }, 'v')
	const pause = (position: number, duration = 1000) =>
		session.report({ position, duration, playing: false }, 'v')
	const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
	return { session, saves, saved, at, play, pause, settle }
}

const positions = (saves: PlaybackSave[]) =>
	saves.map((save) => save.playback.position)

test('playing saves the position at most every 10 seconds', async () => {
	const { session, saves, at, play, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(0)
	at(5)
	play(5)
	assert.deepEqual(saves, [])
	at(10)
	play(10)
	at(15)
	play(15)
	at(20)
	play(20)
	await settle()
	assert.deepEqual(positions(saves), [10, 20])
	assert.deepEqual(saves[0], {
		userId: 'ada',
		postId: 'v',
		playback: { position: 10, duration: 1000 },
		keepalive: false,
	})
})

test('pausing saves at once; a pause at the saved position saves nothing', async () => {
	const { session, saves, at, play, pause, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(30)
	at(3)
	pause(33)
	pause(33)
	await settle()
	assert.deepEqual(positions(saves), [33])
})

test('leaving saves the last position, kept alive past the page', async () => {
	const { session, saves, at, play, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(40)
	at(4)
	play(44)
	session.leave()
	await settle()
	assert.deepEqual(saves.at(-1), {
		userId: 'ada',
		postId: 'v',
		playback: { position: 44, duration: 1000 },
		keepalive: true,
	})
	// Nothing more to save once it left.
	play(50)
	session.leave()
	await settle()
	assert.equal(saves.length, 1)
})

test('opening another Post saves the one left and starts over', async () => {
	const { session, saves, at, play, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(12)
	session.open('w', 'ada')
	play(3)
	await settle()
	assert.deepEqual(
		saves.map((save) => [save.postId, save.playback.position]),
		[['v', 12]],
	)
})

test('a Post opened without playing saves nothing, so the saved position survives', async () => {
	const { session, saves, pause, settle } = setup()
	session.open('v', 'ada')
	// The player loading reports its start, paused.
	pause(0)
	session.leave()
	await settle()
	assert.deepEqual(saves, [])
})

test('the saved position, and whether it finished the Post, reach the reader', async () => {
	const { session, saved, at, play, pause, settle } = setup((save) => ({
		finished: save.playback.position >= 900,
	}))
	session.open('v', 'ada')
	at(0)
	play(500)
	pause(510)
	at(1)
	play(900)
	pause(905)
	await settle()
	assert.deepEqual(saved, [
		{ postId: 'v', finished: false, position: 510 },
		{ postId: 'v', finished: true, position: 905 },
	])
})

test('a failed save is quiet and the next one still goes', async () => {
	let fail = true
	const saves: number[] = []
	const session = createPlaybackSession({
		now: () => 0,
		save: async (save) => {
			saves.push(save.playback.position)
			if (fail) throw new Error('offline')
			return { finished: false, playback: save.playback }
		},
		onSaved: () => {},
	})
	session.open('v', 'ada')
	session.report({ position: 5, duration: 100, playing: true }, 'v')
	session.report({ position: 10, duration: 100, playing: false }, 'v')
	await new Promise((resolve) => setTimeout(resolve, 0))
	fail = false
	session.report({ position: 20, duration: 100, playing: false }, 'v')
	await new Promise((resolve) => setTimeout(resolve, 0))
	assert.deepEqual(saves, [10, 20])
})

test('reports that are no position are ignored', async () => {
	const { session, saves, pause, settle } = setup()
	session.open('v', 'ada')
	session.report({ position: 1, duration: 100, playing: true }, 'v')
	session.report({ position: Number.NaN, duration: 100, playing: false }, 'v')
	pause(5, 0)
	await settle()
	assert.deepEqual(saves, [])
})

test('the player keys work only with a player, and Space only with the reader focus', () => {
	const { session } = setup()
	const calls: string[] = []
	const controls: PlayerControls = {
		toggle: () => calls.push('toggle'),
		seekBy: (seconds) => calls.push(`seek ${seconds}`),
	}
	let readerFocus = true
	let arrowsFree = true
	const keys = session.shortcuts({
		readerHasFocus: () => readerFocus,
		arrowsFree: () => arrowsFree,
	})
	session.open('v', 'ada')
	// No player API (blocked script): the keys keep their browser default.
	assert.equal(keys['playback.toggle']?.(), false)
	assert.equal(keys['playback.back']?.(), false)
	session.attach(controls, 'v')
	assert.notEqual(keys['playback.toggle']?.(), false)
	assert.notEqual(keys['playback.back']?.(), false)
	assert.notEqual(keys['playback.forward']?.(), false)
	readerFocus = false
	assert.equal(keys['playback.toggle']?.(), false)
	arrowsFree = false
	assert.equal(keys['playback.forward']?.(), false)
	assert.deepEqual(calls, ['toggle', 'seek -10', 'seek 10'])
	// Leaving the Post drops its player.
	session.leave()
	readerFocus = true
	arrowsFree = true
	assert.equal(keys['playback.toggle']?.(), false)
})

test('a player ready before its Post is opened is told when it is, once', () => {
	const { session } = setup()
	const opened: string[] = []
	session.open('v', 'u')
	session.whenOpened('w', () => opened.push('w'))
	session.whenOpened('x', () => opened.push('x'))()
	assert.deepEqual(opened, [])
	session.open('w', 'u')
	session.open('x', 'u')
	session.open('w', 'u')
	assert.deepEqual(opened, ['w'])
})

test('a player from a Post left is not attached to the next one', () => {
	const { session } = setup()
	const keys = session.shortcuts({
		readerHasFocus: () => true,
		arrowsFree: () => true,
	})
	session.open('v', 'ada')
	const detach = session.attach({ toggle: () => {}, seekBy: () => {} }, 'v')!
	session.open('w', 'ada')
	detach()
	assert.equal(keys['playback.toggle']?.(), false)
	// The player of the Post left has no say over the open one.
	assert.equal(
		session.attach({ toggle: () => {}, seekBy: () => {} }, 'v'),
		null,
	)
	session.attach({ toggle: () => {}, seekBy: () => {} }, 'w')
	detach()
	assert.notEqual(keys['playback.toggle']?.(), false)
})

test('the time left is in whole minutes, at least one', () => {
	assert.equal(playbackMinutesLeft({ position: 360, duration: 1800 }), 24)
	assert.equal(playbackMinutesLeft({ position: 1790, duration: 1800 }), 1)
	assert.equal(playbackMinutesLeft({ position: 0, duration: 89 }), 2)
})

test('rows show progress for started, unfinished videos and podcasts only', () => {
	const started = { position: 300, duration: 1200 }
	assert.deepEqual(rowPlayback('video', started), {
		share: 0.25,
		minutesLeft: 15,
	})
	assert.deepEqual(rowPlayback('podcast', started), {
		share: 0.25,
		minutesLeft: 15,
	})
	assert.equal(rowPlayback('posts', started), null)
	assert.equal(rowPlayback(undefined, started), null)
	assert.equal(rowPlayback('video', undefined), null)
	assert.equal(rowPlayback('video', { position: 0, duration: 1200 }), null)
	assert.equal(rowPlayback('video', { position: 1080, duration: 1200 }), null)
})

test('hiding the page saves the last position and keeps the Post open', async () => {
	const { session, saves, at, play, settle } = setup()
	session.open('v', 'ada')
	session.flush()
	at(0)
	play(60)
	at(2)
	play(62)
	session.flush()
	at(4)
	play(64)
	session.leave()
	await settle()
	assert.deepEqual(
		saves.map((save) => [save.playback.position, save.keepalive]),
		[
			[62, true],
			[64, true],
		],
	)
})

test('a save as the page hides does not wait for a save still on its way; one on leaving the Post does', async () => {
	const sent: Array<[number, boolean]> = []
	const answers: Array<() => void> = []
	const session = createPlaybackSession({
		now: () => 0,
		save: (save) => {
			sent.push([save.playback.position, save.keepalive])
			return new Promise((resolve) => {
				answers.push(() =>
					resolve({ finished: false, playback: save.playback }),
				)
			})
		},
		onSaved: () => {},
	})
	session.open('v', 'ada')
	session.report({ position: 5, duration: 100, playing: true }, 'v')
	session.report({ position: 10, duration: 100, playing: false }, 'v')
	await new Promise((resolve) => setTimeout(resolve, 0))
	session.report({ position: 12, duration: 100, playing: true }, 'v')
	session.report({ position: 14, duration: 100, playing: true }, 'v')
	session.flush()
	session.report({ position: 16, duration: 100, playing: true }, 'v')
	session.leave()
	await new Promise((resolve) => setTimeout(resolve, 0))
	assert.deepEqual(sent, [
		[10, false],
		[14, true],
	])
	// The leave save waits for the one before it in the queue.
	answers[0]?.()
	await new Promise((resolve) => setTimeout(resolve, 0))
	assert.deepEqual(sent.at(-1), [16, true])
})

test('a report from a Post no longer open is dropped', async () => {
	const { session, saves, settle } = setup()
	session.open('w', 'ada')
	session.report({ position: 5, duration: 100, playing: true }, 'v')
	session.report({ position: 9, duration: 100, playing: false }, 'v')
	session.leave()
	await settle()
	assert.deepEqual(saves, [])
})

test('reopening a Post continues from the position this page sent last', async () => {
	const { session, at, play, pause } = setup()
	const loaded = { position: 100, duration: 1000 }
	assert.equal(session.resumeAt('v', loaded), 100)
	session.open('v', 'ada')
	at(0)
	play(100)
	pause(240)
	// The page still holds the older position; the one sent is newer.
	assert.equal(session.resumeAt('v', loaded), 240)
})

test('the end is saved though the player paused before it', async () => {
	const { session, saves, at, play, pause, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(300)
	pause(310)
	// Dragged while paused: only the end is saved at once.
	pause(600)
	pause(1000)
	pause(1000)
	await settle()
	assert.deepEqual(positions(saves), [310, 1000])
})

test('an end reported without playing first saves nothing', async () => {
	const { session, saves, pause, settle } = setup()
	session.open('v', 'ada')
	pause(1000)
	session.leave()
	await settle()
	assert.deepEqual(saves, [])
})

test("once saved, a position is the server's: a newer one from another device wins", async () => {
	const { session, at, play, pause, settle } = setup()
	session.open('v', 'ada')
	at(0)
	play(100)
	pause(300)
	await settle()
	// Played on to 1,200 on a phone, then opened here again.
	session.leave()
	assert.equal(
		session.resumeAt('v', { position: 1200, duration: 2000 }, 'ada'),
		1200,
	)
})

test("a position on its way is never another account's", async () => {
	const { session, at, play, pause } = setup()
	session.open('v', 'ada')
	at(0)
	play(100)
	pause(300)
	session.leave()
	assert.equal(session.resumeAt('v', undefined, 'bob'), 0)
	assert.equal(session.resumeAt('v', undefined, 'ada'), 300)
})

test('a Post asked for before its position was saved does not bring the old one back', async () => {
	const { session, at, play, pause, settle } = setup()
	const old = { position: 100, duration: 1000 }
	session.open('v', 'ada')
	at(1)
	play(100)
	pause(300)
	session.leave()
	at(2)
	await settle()
	assert.equal(session.resumeAt('v', old, 'ada', 1_500), 300)
	const newer = { position: 700, duration: 1000 }
	assert.equal(session.resumeAt('v', newer, 'ada', 2_500), 700)
})
