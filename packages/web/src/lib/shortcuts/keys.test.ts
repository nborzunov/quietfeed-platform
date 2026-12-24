import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from '../i18n/en.ts'
import {
	ariaKeyShortcuts,
	bindingKeycaps,
	bindingText,
	eventStep,
	isTypingTarget,
} from './keys.ts'

const key = (
	value: string,
	extra: Partial<{
		ctrlKey: boolean
		altKey: boolean
		shiftKey: boolean
		metaKey: boolean
		code: string
		isComposing: boolean
	}> = {},
) => ({
	key: value,
	code: '',
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	metaKey: false,
	isComposing: false,
	...extra,
})

test('letters read in lower case; Shift is kept only with letters and named keys', () => {
	assert.equal(eventStep(key('j')), 'j')
	assert.equal(eventStep(key('A', { shiftKey: true })), 'shift+a')
	assert.equal(eventStep(key('?', { shiftKey: true })), '?')
	assert.equal(eventStep(key('/')), '/')
	assert.equal(eventStep(key('1')), '1')
	assert.equal(eventStep(key('Tab', { shiftKey: true })), 'shift+tab')
	assert.equal(eventStep(key('Escape')), 'escape')
	assert.equal(eventStep(key(' ')), 'space')
	assert.equal(
		eventStep(key('k', { ctrlKey: true, metaKey: true })),
		'ctrl+meta+k',
	)
})

test('Alt reads the physical letter, since it changes the typed character', () => {
	assert.equal(eventStep(key('∂', { altKey: true, code: 'KeyD' })), 'alt+d')
})

test('a non-Latin layout reads the physical letter, so g then n works on a Russian layout', () => {
	assert.equal(eventStep(key('п', { code: 'KeyG' })), 'g')
	assert.equal(eventStep(key('Л', { shiftKey: true, code: 'KeyK' })), 'shift+k')
	// Layout letters that are not on a letter key keep their own character.
	assert.equal(eventStep(key('ö', { code: 'Semicolon' })), 'ö')
})

test('modifier keys alone, dead keys and composing input are no step', () => {
	for (const value of [
		'Shift',
		'Control',
		'Alt',
		'Meta',
		'Dead',
		'Unidentified',
	])
		assert.equal(eventStep(key(value)), null, value)
	assert.equal(eventStep(key('a', { isComposing: true })), null)
})

const element = (
	tagName: string,
	extra: Partial<{
		type: string
		isContentEditable: boolean
		readOnly: boolean
	}> = {},
) => ({ tagName, isContentEditable: false, ...extra })

test('fields where people type never fire shortcuts', () => {
	assert.equal(isTypingTarget(element('INPUT', { type: 'search' })), true)
	assert.equal(isTypingTarget(element('INPUT', { type: 'text' })), true)
	assert.equal(isTypingTarget(element('TEXTAREA')), true)
	assert.equal(isTypingTarget(element('SELECT')), true)
	assert.equal(
		isTypingTarget(element('DIV', { isContentEditable: true })),
		true,
	)
	assert.equal(isTypingTarget(element('INPUT', { type: 'checkbox' })), false)
	assert.equal(isTypingTarget(element('BUTTON')), false)
	assert.equal(isTypingTarget(element('A')), false)
	assert.equal(isTypingTarget(null), false)
})

test('keycaps show chords with a capital letter and sequences step by step', () => {
	assert.deepEqual(bindingKeycaps('shift+a'), [[m.shortcuts.keys.shift, 'A']])
	assert.deepEqual(bindingKeycaps('g n'), [['g'], ['n']])
	assert.deepEqual(bindingKeycaps('escape'), [[m.shortcuts.keys.escape]])
	assert.deepEqual(bindingKeycaps('ctrl+k'), [[m.shortcuts.keys.ctrl, 'k']])
	assert.deepEqual(bindingKeycaps('meta+k', false), [
		[m.shortcuts.keys.meta, 'k'],
	])
	assert.deepEqual(bindingKeycaps('meta+k', true), [
		[m.shortcuts.keys.command, 'k'],
	])
})

test('a binding reads as text: "Shift + A", "g then n"', () => {
	assert.equal(
		bindingText('shift+a'),
		m.shortcuts.chord([m.shortcuts.keys.shift, 'A']),
	)
	assert.equal(bindingText('g n'), m.shortcuts.sequence('g', 'n'))
	assert.equal(bindingText('?'), '?')
	assert.equal(bindingText(null), m.shortcuts.noKey)
})

test('single-step bindings get an aria-keyshortcuts value; sequences none', () => {
	assert.equal(ariaKeyShortcuts('shift+a'), 'Shift+A')
	assert.equal(ariaKeyShortcuts('ctrl++'), 'Control++')
	assert.equal(ariaKeyShortcuts('escape'), 'Escape')
	assert.equal(ariaKeyShortcuts('g n'), undefined)
	assert.equal(ariaKeyShortcuts(null), undefined)
})
