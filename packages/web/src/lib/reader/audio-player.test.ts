import assert from 'node:assert/strict'
import test from 'node:test'
import { createAudioPlayer, type AudioPlayerView } from './audio-player.ts'
import type { PlayerControls, PlayerReport } from './playback.ts'

/** An audio element whose file is `length` seconds long and answers when told to. */
class FakeAudio extends EventTarget {
	currentTime = 0
	duration = NaN
	paused = true
	readyState = 0
	playbackRate = 1
	defaultPlaybackRate = 1
	loads = 0
	length: number
	refusal: string | undefined
	constructor(length = 1000) {
		super()
		this.length = length
	}
	say(...names: string[]) {
		for (const name of names) this.dispatchEvent(new Event(name))
	}
	load() {
		this.loads++
		this.readyState = 0
		this.currentTime = 0
		this.playbackRate = this.defaultPlaybackRate
	}
	async play() {
		if (this.refusal)
			throw Object.assign(new Error('no'), { name: this.refusal })
		this.paused = false
		if (this.readyState === 0) {
			this.readyState = 4
			this.duration = this.length
			this.say('loadedmetadata')
		}
		this.say('playing')
	}
	pause() {
		if (this.paused) return
		this.paused = true
		this.say('pause')
	}
	at(seconds: number) {
		this.currentTime = seconds
		this.say('timeupdate')
	}
}

function open({ start = 0, length = 0, audio = new FakeAudio() } = {}) {
	const reports: PlayerReport[] = []
	let controls: PlayerControls | undefined
	const player = createAudioPlayer(
		{ start, length, speed: 1.5 },
		{
			onReport: (report) => reports.push(report),
			onControls: (given) => {
				controls = given
				return () => (controls = undefined)
			},
		},
	)
	let view!: AudioPlayerView
	player.subscribe((value) => (view = value))
	const release = player.connect(audio)
	return {
		player,
		audio,
		reports,
		release,
		view: () => view,
		keys: () => controls,
	}
}

test('an episode plays from the saved place at the chosen speed', async () => {
	const { player, audio, reports, view } = open({ start: 300, length: 900 })
	assert.deepEqual(view(), { state: 'paused', position: 300, duration: 900 })
	player.toggle()
	assert.equal(audio.currentTime, 300)
	assert.equal(audio.playbackRate, 1.5)
	assert.deepEqual(view(), { state: 'playing', position: 300, duration: 1000 })
	audio.at(301)
	assert.deepEqual(reports.at(-1), {
		position: 301,
		duration: 1000,
		playing: true,
	})
	player.toggle()
	assert.equal(audio.paused, true)
	assert.equal(reports.at(-1)?.playing, false)
	player.setSpeed(2)
	assert.equal(audio.playbackRate, 2)
})

test('a place chosen before the first play is where it starts, within the episode', () => {
	const { player, audio, view } = open({ length: 1000 })
	player.seekBy(-15)
	assert.equal(view().position, 0)
	player.seek(5000)
	assert.equal(view().position, 1000)
	player.seek(400)
	player.seekBy(30)
	assert.equal(audio.currentTime, 0, 'nothing is loaded yet')
	player.toggle()
	assert.equal(audio.currentTime, 430)
	player.seekBy(-15)
	assert.equal(audio.currentTime, 415)
})

test('a saved place past the end of the file starts it over', () => {
	const { player, audio } = open({ start: 990, audio: new FakeAudio(600) })
	player.toggle()
	assert.equal(audio.currentTime, 0)
})

test('the end is reported as the whole length, not playing', () => {
	const { player, audio, reports } = open()
	player.toggle()
	audio.at(999.6)
	audio.say('pause', 'ended')
	assert.deepEqual(reports.at(-1), {
		position: 1000,
		duration: 1000,
		playing: false,
	})
})

test('a file that fails says so, and is asked for again from its place', async () => {
	const { player, audio, view } = open()
	player.toggle()
	audio.at(120)
	audio.say('error')
	assert.equal(view().state, 'failed')
	player.toggle()
	assert.equal(audio.loads, 1)
	assert.equal(audio.currentTime, 120)
	assert.equal(audio.playbackRate, 1.5)
	assert.equal(view().state, 'playing')
})

test('a refused play is a failure only when the file is the reason', async () => {
	for (const [refusal, state] of [
		['NotAllowedError', 'paused'],
		['NotSupportedError', 'failed'],
	] as const) {
		const audio = new FakeAudio()
		audio.refusal = refusal
		const { player, view } = open({ audio })
		player.toggle()
		assert.equal(view().state, 'loading')
		await new Promise((resolve) => setTimeout(resolve))
		assert.equal(view().state, state)
	}
})

test('the player keys work before the first play, until the Post is left', () => {
	const { audio, keys, release } = open()
	keys()?.toggle()
	assert.equal(audio.paused, false)
	keys()?.seekBy(10)
	assert.equal(audio.currentTime, 10)
	release()
	assert.equal(audio.paused, true)
	assert.equal(keys(), undefined)
})
