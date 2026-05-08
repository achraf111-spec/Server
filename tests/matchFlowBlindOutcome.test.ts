import assert from 'node:assert/strict'
import test from 'node:test'
import { InsaneInt } from '../src/InsaneInt.js'
import { attachFreshClientToLobby } from '../src/lobbyClientAttachment.js'
import { DEFAULT_HANDS_PER_ROUND } from '../src/constants.js'
import { readyBlindAction, unreadyBlindAction } from '../src/blindReadyHandlers.js'
import { tryResolveActiveBlind } from '../src/blindOutcome.js'
import { playHandAction } from '../src/blindFlowHandlers.js'
import {
	failRoundAction,
	failTimerAction,
} from '../src/roundFailureHandlers.js'
import {
	newRoundAction,
	setFurthestBlindAction,
	setLocationAction,
	skipAction,
} from '../src/matchStateHandlers.js'
import {
	readySkipBlindAction,
	unreadySkipBlindAction,
} from '../src/teamBlindSkipHandlers.js'
import {
	assertEnvelopeCountByAction,
	assertNoEnvelopeByAction,
	assertSinglePayloadIncludes,
	clearSent,
	createRecordedClient,
	createLobbyMatch,
	getEnvelopesByAction,
	getLatestSnapshotPlayerPayload,
	setTeamLivesForTest,
} from './helpers.js'

test('readyBlindAction starts PvP blind only after matching ready state and resets players for the blind', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	lobby.options.timer_base_seconds = 90
	lobby.anteTimer.setRunning(12)
	clearSent(sender, target)

	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, sender)
	assert.equal(sender.isReady, true)
	assert.equal(sender.firstReady, true)
	assertEnvelopeCountByAction(sender, 'speedrun', 1)
	assertNoEnvelopeByAction(sender, 'startBlind')

	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, target)

	for (const player of [sender, target]) {
		assert.equal(player.isReady, false)
		assert.equal(player.readyBlindRow, null)
		assert.equal(player.readyBlindKind, null)
		assert.equal(player.handsLeft, DEFAULT_HANDS_PER_ROUND)
		assert.equal(player.coopBlindActive, false)
		assertEnvelopeCountByAction(player, 'startBlind', 1)
	}
	assert.equal(lobby.anteTimer.started, false)
	assert.equal(lobby.anteTimer.lockedForAnte, false)
	assert.equal(lobby.anteTimer.time, 90)
})

test('readyBlindAction clears stale team life blockers before a team PvP blind starts', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	const remainingOpponent = createRecordedClient()
	attachFreshClientToLobby(lobby, remainingOpponent)
	remainingOpponent.isInMatch = true
	remainingOpponent.team = 3
	lobby.teamState.setLives(1, 1)
	lobby.teamState.setLives(2, 2)
	lobby.teamState.setLives(3, 2)
	lobby.teamState.addLifeBlocker(1)
	lobby.teamState.addResolvedCoopTeam(1)
	clearSent(sender, target, outsider, remainingOpponent)

	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, sender)
	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, target)
	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, outsider)
	readyBlindAction({ blindRow: 'Boss', blindKind: 'pvp' }, remainingOpponent)

	assert.equal(lobby.teamState.hasLifeBlocker(1), false)
	assert.equal(lobby.teamState.hasResolvedCoopTeam(1), false)
	for (const player of [sender, target, outsider, remainingOpponent]) {
		assertEnvelopeCountByAction(player, 'startBlind', 1)
		player.handsLeft = 0
	}
	sender.score = InsaneInt.fromString('10')
	target.score = InsaneInt.fromString('0')
	outsider.score = InsaneInt.fromString('100')
	remainingOpponent.score = InsaneInt.fromString('50')
	clearSent(sender, target, outsider, remainingOpponent)

	assert.equal(tryResolveActiveBlind(lobby), true)

	assert.equal(lobby.isInGame, true)
	assert.equal(lobby.teamState.getLives(1), 0)
	assert.equal(lobby.teamState.getLives(2), 2)
	assert.equal(lobby.teamState.getLives(3), 1)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, false)
	assert.equal(outsider.isInMatch, true)
	assert.equal(remainingOpponent.isInMatch, true)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertEnvelopeCountByAction(target, 'lose', 1)
	assertNoEnvelopeByAction(outsider, 'win')
	assertNoEnvelopeByAction(remainingOpponent, 'win')
})

test('readyBlindAction rejects invalid row/kind combinations and unready clears pending state', () => {
	const { sender } = createLobbyMatch('1v1', true)

	readyBlindAction({ blindRow: 'Boss', blindKind: 'small' }, sender)
	assert.equal(sender.isReady, false)
	assert.equal(sender.readyBlindRow, null)
	assertSinglePayloadIncludes(sender, 'error', {
		message: 'Invalid blind ready target.',
	})

	sender.isReady = true
	sender.readyBlindRow = 'Small'
	sender.readyBlindKind = 'small'
	unreadyBlindAction(sender)

	assert.equal(sender.isReady, false)
	assert.equal(sender.readyBlindRow, null)
	assert.equal(sender.readyBlindKind, null)
})

test('readySkipBlindAction requires team consensus and sends skip only to active teammates', () => {
	const { sender, target, outsider } = createLobbyMatch('teams', true)
	clearSent(sender, target, outsider)

	readySkipBlindAction({ blindRow: 'Small' }, sender)
	assert.equal(sender.skipReadyBlindRow, 'Small')
	assertNoEnvelopeByAction(sender, 'teamSkipBlind')

	readySkipBlindAction({ blindRow: 'Small' }, target)

	for (const teammate of [sender, target]) {
		assert.equal(teammate.skipReadyBlindRow, null)
		assertSinglePayloadIncludes(teammate, 'skipBlind', { blindRow: 'Small' })
	}
	assertNoEnvelopeByAction(outsider, 'teamSkipBlind')
})

test('readySkipBlindAction ignores invalid contexts and unready clears skip state', () => {
	const { lobby, sender } = createLobbyMatch('teams', true)

	readySkipBlindAction({ blindRow: 'Boss' as never }, sender)
	assert.equal(sender.skipReadyBlindRow, null)

	readySkipBlindAction({ blindRow: 'Big' }, sender)
	assert.equal(sender.skipReadyBlindRow, 'Big')

	unreadySkipBlindAction(sender)
	assert.equal(sender.skipReadyBlindRow, null)

	lobby.lobbyType = 'ffa'
	readySkipBlindAction({ blindRow: 'Small' }, sender)
	assert.equal(sender.skipReadyBlindRow, null)
})

test('playHandAction updates score and resolves PvP blind winners without ending the match early', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	target.score = InsaneInt.fromString('5')
	target.handsLeft = 0
	clearSent(sender, target)

	playHandAction({ score: '10', handsLeft: 0 }, sender)

	assert.equal(sender.score.toString(), '10')
	assert.equal(sender.handsLeft, 0)
	assert.equal(target.lives, 4)
	assert.equal(lobby.isInGame, true)
	assert.ok(
		getEnvelopesByAction(target, 'enemyInfo').some(
			(envelope) => envelope.payload.playerId === sender.id,
		),
	)
	assertSinglePayloadIncludes(sender, 'endPvp', { lost: false })
	assertSinglePayloadIncludes(target, 'endPvp', { lost: true })
})

test('playHandAction clamps reported hands left before storing match state', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	target.handsLeft = 1
	target.score = InsaneInt.fromString('1')
	clearSent(sender, target)

	playHandAction({ score: '10', handsLeft: -3 }, sender)

	assert.equal(lobby.isInGame, true)
	assert.equal(sender.handsLeft, 0)
	assertSinglePayloadIncludes(target, 'enemyInfo', {
		playerId: sender.id,
		handsLeft: 0,
	})
	assertNoEnvelopeByAction(sender, 'endPvp')
	assertNoEnvelopeByAction(target, 'endPvp')
})

test('tryResolveActiveBlind finalizes the match when a PvP result leaves one player alive', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	sender.lives = 1
	target.lives = 1
	sender.score = InsaneInt.fromString('20')
	target.score = InsaneInt.fromString('5')
	sender.handsLeft = 0
	target.handsLeft = 0

	assert.equal(tryResolveActiveBlind(lobby), true)

	assert.equal(lobby.isInGame, false)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, false)
	assertEnvelopeCountByAction(sender, 'win', 1)
	assertEnvelopeCountByAction(target, 'lose', 1)
})

test('tryResolveActiveBlind removes eliminated FFA players while the remaining players continue', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('ffa', true)
	sender.lives = 1
	target.lives = 2
	outsider.lives = 2
	sender.score = InsaneInt.fromString('10')
	target.score = InsaneInt.fromString('100')
	outsider.score = InsaneInt.fromString('50')
	for (const player of [sender, target, outsider]) {
		player.handsLeft = 0
		clearSent(player)
	}

	assert.equal(tryResolveActiveBlind(lobby), true)

	assert.equal(lobby.isInGame, true)
	assert.equal(sender.lives, 0)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, true)
	assert.equal(outsider.isInMatch, true)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertNoEnvelopeByAction(sender, 'endPvp')
	assertSinglePayloadIncludes(target, 'endPvp', { lost: false })
	assertSinglePayloadIncludes(outsider, 'endPvp', { lost: true })
	const eliminatedSnapshot = getLatestSnapshotPlayerPayload(target, sender.id)
	assert.equal(eliminatedSnapshot.isInMatch, false)
})

test('tryResolveActiveBlind removes eliminated teams after team PvP while remaining teams continue', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	const remainingOpponent = createRecordedClient()
	attachFreshClientToLobby(lobby, remainingOpponent)
	remainingOpponent.isInMatch = true
	remainingOpponent.team = 3
	lobby.teamState.setLives(1, 1)
	lobby.teamState.setLives(2, 2)
	lobby.teamState.setLives(3, 2)

	sender.score = InsaneInt.fromString('10')
	target.score = InsaneInt.fromString('0')
	outsider.score = InsaneInt.fromString('100')
	remainingOpponent.score = InsaneInt.fromString('50')
	for (const player of [sender, target, outsider, remainingOpponent]) {
		player.handsLeft = 0
		clearSent(player)
	}

	assert.equal(tryResolveActiveBlind(lobby), true)

	assert.equal(lobby.isInGame, true)
	assert.equal(lobby.teamState.getLives(1), 0)
	assert.equal(lobby.teamState.getLives(2), 2)
	assert.equal(lobby.teamState.getLives(3), 1)
	for (const eliminatedTeammate of [sender, target]) {
		assert.equal(eliminatedTeammate.isInMatch, false)
		assertEnvelopeCountByAction(eliminatedTeammate, 'lose', 1)
		assertNoEnvelopeByAction(eliminatedTeammate, 'endPvp')
	}
	assert.equal(outsider.isInMatch, true)
	assert.equal(remainingOpponent.isInMatch, true)
	assertSinglePayloadIncludes(outsider, 'endPvp', { lost: false })
	assertSinglePayloadIncludes(remainingOpponent, 'endPvp', { lost: true })
	const eliminatedSnapshot = getLatestSnapshotPlayerPayload(outsider, sender.id)
	assert.equal(eliminatedSnapshot.isInMatch, false)
})

test('failRoundAction uses the life blocker and newRoundAction reopens the next loss', () => {
	const { sender } = createLobbyMatch('1v1', true)
	sender.lives = 4

	failRoundAction(sender)
	failRoundAction(sender)
	assert.equal(sender.lives, 3)
	assert.equal(sender.livesBlocker, true)

	newRoundAction(sender)
	assert.equal(sender.livesBlocker, false)

	failRoundAction(sender)
	assert.equal(sender.lives, 2)
})

test('failTimerAction always costs a life in solo modes and can finish the match', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	sender.lives = 1
	target.lives = 2

	failTimerAction(sender)

	assert.equal(sender.lives, 0)
	assert.equal(lobby.isInGame, false)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertEnvelopeCountByAction(target, 'win', 1)
})

test('failTimerAction never stores negative lives for an active zero-life player', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('1v1', true)
	outsider.isInMatch = false
	sender.lives = 0
	target.lives = 2
	clearSent(sender, target)

	failTimerAction(sender)

	assert.equal(sender.lives, 0)
	assert.equal(lobby.isInGame, false)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertEnvelopeCountByAction(target, 'win', 1)
})

test('failTimerAction removes an eliminated FFA player without ending the match while others remain', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('ffa', true)
	sender.lives = 1
	target.lives = 2
	outsider.lives = 2
	clearSent(sender, target, outsider)

	failTimerAction(sender)

	assert.equal(lobby.isInGame, true)
	assert.equal(sender.lives, 0)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, true)
	assert.equal(outsider.isInMatch, true)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertNoEnvelopeByAction(target, 'win')
	assertNoEnvelopeByAction(outsider, 'win')
	const eliminatedSnapshot = getLatestSnapshotPlayerPayload(target, sender.id)
	assert.equal(eliminatedSnapshot.isInMatch, false)
})

test('failTimerAction removes an eliminated team without ending the match while other teams remain', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	const remainingOpponent = createRecordedClient()
	attachFreshClientToLobby(lobby, remainingOpponent)
	remainingOpponent.isInMatch = true
	remainingOpponent.team = 3
	setTeamLivesForTest(lobby, 1, 1)
	setTeamLivesForTest(lobby, 2, 2)
	setTeamLivesForTest(lobby, 3, 2)
	clearSent(sender, target, outsider, remainingOpponent)

	failTimerAction(sender)

	assert.equal(lobby.isInGame, true)
	assert.equal(lobby.teamState.getLives(1), 0)
	for (const eliminatedTeammate of [sender, target]) {
		assert.equal(eliminatedTeammate.isInMatch, false)
		assertEnvelopeCountByAction(eliminatedTeammate, 'lose', 1)
	}
	for (const remainingPlayer of [outsider, remainingOpponent]) {
		assert.equal(remainingPlayer.isInMatch, true)
		assertNoEnvelopeByAction(remainingPlayer, 'win')
		assertNoEnvelopeByAction(remainingPlayer, 'lose')
	}
	const eliminatedSnapshot = getLatestSnapshotPlayerPayload(outsider, sender.id)
	assert.equal(eliminatedSnapshot.isInMatch, false)
})

test('failRoundAction removes an eliminated team when round-loss death is enabled', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('teams', true)
	const remainingOpponent = createRecordedClient()
	attachFreshClientToLobby(lobby, remainingOpponent)
	remainingOpponent.isInMatch = true
	remainingOpponent.team = 3
	lobby.options.death_on_round_loss = true
	setTeamLivesForTest(lobby, 1, 1)
	setTeamLivesForTest(lobby, 2, 2)
	setTeamLivesForTest(lobby, 3, 2)
	clearSent(sender, target, outsider, remainingOpponent)

	failRoundAction(sender)

	assert.equal(lobby.isInGame, true)
	assert.equal(lobby.teamState.getLives(1), 0)
	assert.equal(sender.isInMatch, false)
	assert.equal(target.isInMatch, false)
	assert.equal(outsider.isInMatch, true)
	assert.equal(remainingOpponent.isInMatch, true)
	assertEnvelopeCountByAction(sender, 'lose', 1)
	assertEnvelopeCountByAction(target, 'lose', 1)
	assertNoEnvelopeByAction(outsider, 'win')
	assertNoEnvelopeByAction(remainingOpponent, 'win')
	const eliminatedSnapshot = getLatestSnapshotPlayerPayload(remainingOpponent, target.id)
	assert.equal(eliminatedSnapshot.isInMatch, false)
})

test('failTimerAction ignores players already ready for the PvP blind', () => {
	const { sender } = createLobbyMatch('1v1', true)
	sender.lives = 3
	sender.isReady = true
	sender.readyBlindRow = 'Boss'
	sender.readyBlindKind = 'pvp'

	failTimerAction(sender)

	assert.equal(sender.lives, 3)
	assert.equal(sender.livesBlocker, false)
})

test('failTimerAction still costs a life outside accepted PvP-ready state', () => {
	const staleReadyState = createLobbyMatch('1v1', true).sender
	staleReadyState.lives = 3
	staleReadyState.readyBlindRow = 'Boss'
	staleReadyState.readyBlindKind = 'pvp'

	failTimerAction(staleReadyState)
	assert.equal(staleReadyState.lives, 2)

	const nonPvpReadyState = createLobbyMatch('1v1', true).sender
	nonPvpReadyState.lives = 3
	nonPvpReadyState.isReady = true
	nonPvpReadyState.readyBlindRow = 'Boss'
	nonPvpReadyState.readyBlindKind = 'boss'

	failTimerAction(nonPvpReadyState)
	assert.equal(nonPvpReadyState.lives, 2)
})

test('setLocation, skip, and survival furthest-blind updates mutate only active match clients', () => {
	const { lobby, sender, target, outsider } = createLobbyMatch('ffa', true)
	lobby.gameMode = 'survival'
	target.lives = 0
	outsider.lives = 0
	target.furthestBlind = 1
	outsider.furthestBlind = 2
	clearSent(sender)

	setLocationAction({ location: 'loc_shop' }, sender)
	skipAction({ skips: 2 }, sender)
	setFurthestBlindAction({ furthestBlind: 3 }, sender)

	assert.equal(sender.location, 'loc_shop')
	assert.equal(sender.skips, 2)
	assert.equal(sender.furthestBlind, 3)
	assert.equal(lobby.isInGame, false)
	assertEnvelopeCountByAction(sender, 'win', 1)
})

test('skipAction clamps negative reported skip counts before broadcasting state', () => {
	const { sender, target } = createLobbyMatch('1v1', true)
	sender.skips = 4
	clearSent(sender, target)

	skipAction({ skips: -2 }, sender)

	assert.equal(sender.skips, 0)
	assertSinglePayloadIncludes(target, 'enemyInfo', {
		playerId: sender.id,
		skips: 0,
	})
})
