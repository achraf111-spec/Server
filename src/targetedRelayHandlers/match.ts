import type Client from '../Client.js'
import type {
	ActionHandlerArgs,
	ActionStartAnteTimerRequest,
} from '../actions.js'
import type {
	ActionPauseAnteTimer,
	ActionStartAnteTimer,
} from '../actionServerMatch.js'
import {
	normalizeLobbyAnteValue,
	normalizeLobbyAnteTimerValue,
	setLobbyAnteTimerPaused,
	setLobbyAnteTimerRunning,
} from '../lobbyAnteTimer.js'
import { broadcastLobbyMatchAction } from '../lobbyBroadcasts.js'
import { isHeadToHeadLobbyType } from '../lobbyTypes.js'
import { getEnemies } from '../lobbyUtils.js'
import { sendMatchServerAction } from '../protocol/v2/index.js'

type AnteTimerMatchAction = ActionStartAnteTimer | ActionPauseAnteTimer

const sendAnteTimerAction = (
	lobby: NonNullable<Client['lobby']>,
	enemies: Client[],
	action: AnteTimerMatchAction,
) => {
	if (isHeadToHeadLobbyType(lobby.lobbyType)) {
		enemies.forEach((enemy) => sendMatchServerAction(enemy, action))
	} else {
		broadcastLobbyMatchAction(lobby, action)
	}
}

const isClientReadyForAnteTimer = (client: Client) => {
	return !!(
		client.lobby &&
		client.lobby.options.timer === true &&
		client.isInMatch &&
		client.isReady &&
		client.readyBlindKind === 'pvp' &&
		client.readyBlindRow
	)
}

const setGroupAnteTimerController = (client: Client) => {
	const lobby = client.lobby
	if (!lobby) {
		return false
	}

	const clientAnte = normalizeLobbyAnteValue(client.ante)
	if (clientAnte === null) {
		return false
	}

	lobby.anteTimer.controllerId = client.id
	lobby.anteTimer.controllerAnte = clientAnte
	return true
}

const isCurrentGroupAnteTimerController = (client: Client) => {
	const lobby = client.lobby
	if (!lobby || lobby.anteTimer.controllerId !== client.id) {
		return false
	}

	const clientAnte = normalizeLobbyAnteValue(client.ante)
	return (
		clientAnte !== null &&
		lobby.anteTimer.controllerAnte === clientAnte
	)
}

const canClientStartGroupAnteTimer = (client: Client) => {
	if (!isClientReadyForAnteTimer(client)) {
		return false
	}

	const lobby = client.lobby
	if (lobby?.anteTimer.controllerId) {
		return isCurrentGroupAnteTimerController(client)
	}

	return setGroupAnteTimerController(client)
}

const canClientPauseGroupAnteTimer = (client: Client) => {
	const lobby = client.lobby
	if (!lobby) {
		return false
	}

	if (!lobby.anteTimer.controllerId) {
		return isClientReadyForAnteTimer(client)
			? setGroupAnteTimerController(client)
			: false
	}

	return isCurrentGroupAnteTimerController(client)
}

export const startAnteTimerAction = (
	{ time }: ActionHandlerArgs<ActionStartAnteTimerRequest>,
	client: Client,
) => {
	const [lobby, enemies] = getEnemies(client)
	if (!lobby || lobby.options.timer !== true) return

	if (
		!isHeadToHeadLobbyType(lobby.lobbyType) &&
		!canClientStartGroupAnteTimer(client)
	) {
		return
	}

	if (
		isHeadToHeadLobbyType(lobby.lobbyType) &&
		!isClientReadyForAnteTimer(client)
	) {
		return
	}

	const initialSharedTime = lobby.anteTimer.lockedForAnte
		? undefined
		: normalizeLobbyAnteTimerValue(time)
	const normalizedTime = setLobbyAnteTimerRunning(lobby, initialSharedTime)

	sendAnteTimerAction(lobby, enemies, {
		action: 'startAnteTimer',
		time: normalizedTime,
	})
}

export const pauseAnteTimerAction = (client: Client) => {
	const [lobby, enemies] = getEnemies(client)
	if (!lobby || lobby.options.timer !== true) return

	if (
		!isHeadToHeadLobbyType(lobby.lobbyType) &&
		!canClientPauseGroupAnteTimer(client)
	) {
		return
	}

	if (
		isHeadToHeadLobbyType(lobby.lobbyType) &&
		!isClientReadyForAnteTimer(client)
	) {
		return
	}

	const normalizedTime = setLobbyAnteTimerPaused(lobby)

	sendAnteTimerAction(lobby, enemies, {
		action: 'pauseAnteTimer',
		time: normalizedTime,
	})
}
