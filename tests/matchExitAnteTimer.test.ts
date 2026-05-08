import assert from 'node:assert/strict'
import test from 'node:test'
import {
	buildLobbyAnteTimerAction,
	normalizeLobbyAnteValue,
	normalizeLobbyAnteTimerValue,
} from '../src/lobbyAnteTimer.js'
import { returnToLobbyAction } from '../src/matchExitHandlers.js'
import {
	pauseAnteTimerAction,
	startAnteTimerAction,
} from '../src/targetedRelayHandlers/match.js'
import { setAnteAction } from '../src/matchStateHandlers.js'
import {
	assertEnvelopeCountByAction,
	assertHasEnvelopeByAction,
	assertNoEnvelopeByAction,
	assertSinglePayloadIncludes,
	clearSent,
	createLobbyMatch,
} from './helpers.js'

test('returnToLobbyAction removes an active player from match state and broadcasts lobby state', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('ffa', true)
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	sender.firstReady = true
	sender.coopBlindActive = true
	sender.score = { toString: () => '99' } as never
	sender.handsLeft = 3
	sender.lives = 2
	clearSent(target, outsider)

	returnToLobbyAction(sender)

	assert.equal(sender.isInMatch, false)
	assert.equal(sender.isReady, false)
	assert.equal(sender.readyBlindRow, null)
	assert.equal(sender.readyBlindKind, null)
	assert.equal(sender.firstReady, false)
	assert.equal(sender.coopBlindActive, false)
	assert.equal(sender.score.toString(), '0')
	assert.equal(sender.handsLeft, 0)
	assert.equal(sender.lives, 0)
	assert.equal(sender.location, 'Returned to Lobby')
	assertHasEnvelopeByAction(target, 'snapshot')
	assertHasEnvelopeByAction(outsider, 'snapshot')
	assert.equal(lobby.isInGame, true)
})

test('returnToLobbyAction can finish a head-to-head match when only one active player remains', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	clearSent(sender, target)

	returnToLobbyAction(sender)

	assert.equal(lobby.isInGame, false)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, false)
	assertEnvelopeCountByAction(target, 'win', 1)
	assertNoEnvelopeByAction(sender, 'win')
})

test('returnToLobbyAction on a non-match lobby member updates location without corrupting match state', () => {
	const { lobby, sender, target } = createLobbyMatch('ffa', true)
	sender.isInMatch = false
	clearSent(target)

	returnToLobbyAction(sender)

	assert.equal(sender.isInMatch, false)
	assert.equal(sender.location, 'Returned to Lobby')
	assert.equal(lobby.isInGame, true)
	assertHasEnvelopeByAction(target, 'snapshot')
})

test('ante timer normalizes values and builds running/paused actions', () => {
	const { lobby } = createLobbyMatch('teams', true)

	assert.equal(normalizeLobbyAnteTimerValue(-3), 0)
	assert.equal(normalizeLobbyAnteTimerValue(12.9), 12)
	assert.equal(normalizeLobbyAnteTimerValue('bad'), 0)
	assert.equal(normalizeLobbyAnteValue(-3), -3)
	assert.equal(normalizeLobbyAnteValue(12.9), 12)
	assert.equal(normalizeLobbyAnteValue('bad'), null)

	lobby.anteTimer.setRunning(19.8)
	assert.deepEqual(buildLobbyAnteTimerAction(lobby), {
		action: 'startAnteTimer',
		time: 19,
	})
	lobby.anteTimer.setPaused(7.4)
	assert.deepEqual(buildLobbyAnteTimerAction(lobby), {
		action: 'pauseAnteTimer',
		time: 7,
	})
	assert.deepEqual(buildLobbyAnteTimerAction(lobby, { includeTime: false }), {
		action: 'pauseAnteTimer',
	})
})

test('startAnteTimerAction in group lobbies requires ready PvP context and broadcasts to active match players', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	sender.ante = -2
	clearSent(sender, target, outsider)

	startAnteTimerAction({ time: 25 }, sender)
	assert.equal(lobby.anteTimer.started, false)
	assertNoEnvelopeByAction(target, 'startAnteTimer')

	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	startAnteTimerAction({ time: 25 }, sender)

	assert.equal(lobby.anteTimer.started, true)
	assert.equal(lobby.anteTimer.controllerId, sender.id)
	assert.equal(lobby.anteTimer.controllerAnte, -2)
	for (const player of [sender, target, outsider]) {
		assertSinglePayloadIncludes(player, 'startAnteTimer', { time: 25 })
	}
})

test('ante timer actions are ignored when the lobby timer option is disabled', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	lobby.options.timer = false
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	clearSent(sender, target, outsider)

	startAnteTimerAction({ time: 25 }, sender)

	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.lockedForAnte, false)
	assert.equal(lobby.anteTimer.controllerId, null)
	for (const player of [sender, target, outsider]) {
		assertNoEnvelopeByAction(player, 'startAnteTimer')
	}

	lobby.anteTimer.controllerId = sender.id
	lobby.anteTimer.controllerAnte = sender.ante
	lobby.anteTimer.setRunning(20)
	pauseAnteTimerAction(sender)

	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')
	assertNoEnvelopeByAction(target, 'pauseAnteTimer')
	assertNoEnvelopeByAction(outsider, 'pauseAnteTimer')
})

test('pauseAnteTimerAction lets only the active group controller pause after the first lock', () => {
	const { lobby, sender, target } = createLobbyMatch('teams', true)
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	startAnteTimerAction({ time: 40 }, sender)
	clearSent(sender, target)

	pauseAnteTimerAction(target)
	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')

	pauseAnteTimerAction(sender)
	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.controllerId, sender.id)
	assertSinglePayloadIncludes(target, 'pauseAnteTimer', { time: 40 })
})

test('group ante timer controller cannot pause after moving to a different ante', () => {
	const { lobby, sender, target } = createLobbyMatch('teams', true)
	sender.ante = 2
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	startAnteTimerAction({ time: 45 }, sender)
	clearSent(sender, target)

	sender.ante = 3
	pauseAnteTimerAction(sender)

	assert.equal(lobby.anteTimer.started, true)
	assert.equal(lobby.anteTimer.controllerId, sender.id)
	assert.equal(lobby.anteTimer.controllerAnte, 2)
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')
	assertNoEnvelopeByAction(target, 'pauseAnteTimer')
})

test('group ante timer cannot be re-owned by another ready player after lock', () => {
	const { lobby, sender, target } = createLobbyMatch('teams', true)
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	target.isReady = true
	target.readyBlindRow = 'Boss'
	target.readyBlindKind = 'pvp'
	startAnteTimerAction({ time: 45 }, sender)
	clearSent(sender, target)

	startAnteTimerAction({ time: 10 }, target)
	pauseAnteTimerAction(target)

	assert.equal(lobby.anteTimer.started, true)
	assert.equal(lobby.anteTimer.controllerId, sender.id)
	assert.equal(lobby.anteTimer.controllerAnte, sender.ante)
	assertNoEnvelopeByAction(sender, 'startAnteTimer')
	assertNoEnvelopeByAction(target, 'startAnteTimer')
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')
	assertNoEnvelopeByAction(target, 'pauseAnteTimer')
})

test('head-to-head ante timer relays only to enemies and never echoes to sender', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'
	clearSent(sender, target)

	startAnteTimerAction({ time: 31 }, sender)
	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(sender, 'startAnteTimer')
	assertSinglePayloadIncludes(target, 'startAnteTimer', { time: 31 })

	clearSent(target)
	pauseAnteTimerAction(sender)
	assert.equal(lobby.anteTimer.started, false)
	assertSinglePayloadIncludes(target, 'pauseAnteTimer', { time: 31 })
})

test('head-to-head ante timer ignores non-PvP ready states without mutating timer state', () => {
	const { lobby, sender, target } = createLobbyMatch('1v1', true)
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = null
	clearSent(sender, target)

	startAnteTimerAction({ time: 31 }, sender)

	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.lockedForAnte, false)
	assertNoEnvelopeByAction(sender, 'startAnteTimer')
	assertNoEnvelopeByAction(target, 'startAnteTimer')

	lobby.anteTimer.setRunning(20)
	pauseAnteTimerAction(sender)

	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')
	assertNoEnvelopeByAction(target, 'pauseAnteTimer')
})

test('setAnteAction resets and broadcasts timer state only for the current timer controller', () => {
	const { lobby, sender, target } = createLobbyMatch('teams', true)
	lobby.options.timer = true
	lobby.options.timer_base_seconds = 90
	lobby.anteTimer.controllerId = sender.id
	lobby.anteTimer.controllerAnte = sender.ante
	lobby.anteTimer.setRunning(30)
	clearSent(sender, target)

	setAnteAction({ ante: sender.ante + 1 }, target)
	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(target, 'pauseAnteTimer')

	setAnteAction({ ante: sender.ante + 1 }, sender)
	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.controllerId, null)
	assertSinglePayloadIncludes(target, 'pauseAnteTimer', { time: 90 })
})

test('setAnteAction preserves negative ante values and ignores active lobby spectators', () => {
	const { lobby, sender, target } = createLobbyMatch('teams', true)
	lobby.options.timer = true
	lobby.options.timer_base_seconds = 90
	lobby.anteTimer.controllerId = sender.id
	lobby.anteTimer.controllerAnte = sender.ante
	lobby.anteTimer.setRunning(30)
	clearSent(sender, target)

	setAnteAction({ ante: -3 }, sender)

	assert.equal(sender.ante, -3)
	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.controllerId, null)
	assertSinglePayloadIncludes(target, 'pauseAnteTimer', { time: 90 })

	lobby.anteTimer.controllerId = sender.id
	lobby.anteTimer.controllerAnte = sender.ante
	lobby.anteTimer.setRunning(30)
	clearSent(sender, target)
	setAnteAction({ ante: 4.9 }, sender)

	assert.equal(sender.ante, 4)
	assert.equal(lobby.anteTimer.started, false)
	assertSinglePayloadIncludes(target, 'pauseAnteTimer', { time: 90 })

	target.isInMatch = false
	target.ante = 2
	lobby.anteTimer.controllerId = target.id
	lobby.anteTimer.controllerAnte = target.ante
	lobby.anteTimer.setRunning(30)
	clearSent(sender, target)

	setAnteAction({ ante: 5 }, target)

	assert.equal(target.ante, 2)
	assert.equal(lobby.anteTimer.started, true)
	assertNoEnvelopeByAction(sender, 'pauseAnteTimer')
})
