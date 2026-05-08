import type Lobby from '../Lobby.js'
import { clearPendingBlindReadyState } from '../blindRules.js'
import {
	broadcastLobbyActionExcept,
	broadcastLobbyInfo,
} from '../lobbyBroadcasts.js'
import { getLobbyTeamLives } from '../lobbyPlayerState/queries.js'
import {
	deleteLobbyDisconnectedSlot,
	findLobbyDisconnectedSlot,
	restoreSavedGameState,
} from '../lobbyReconnectState.js'
import { leaveLobbyClient } from '../lobbyDeparture.js'
import { removeLobbyByCode } from '../lobbyRegistry.js'
import { addLobbyPlayer } from '../lobbyRosterState.js'
import { buildJoinedLobbyAction } from '../lobbySnapshots/actions.js'
import {
	sendLobbyServerAction,
	sendMatchServerAction,
} from '../protocol/v2/index.js'
import type { LobbyClient, SavedGameState } from './shared.js'

const syncResolvedTeamBlindStateOnRejoin = (
	lobby: Lobby,
	client: LobbyClient,
	savedState: SavedGameState,
) => {
	if (
		lobby.lobbyType !== 'teams' ||
		!savedState.isInMatch ||
		!savedState.coopBlindActive
	) {
		return
	}

	const teamId = client.team ?? 1
	if (!lobby.teamState.hasResolvedCoopTeam(teamId)) {
		return
	}

	const currentTeamLives = getLobbyTeamLives(lobby, teamId)
	client.lives = currentTeamLives
	client.firstReady = false
	client.coopBlindActive = false
	clearPendingBlindReadyState(client)

	sendMatchServerAction(client, {
		action: 'endPvP',
		lost: currentTeamLives < savedState.lives,
	})
}

const restoreDisconnectedLobbyClient = (
	lobby: Lobby,
	client: LobbyClient,
	savedState: SavedGameState,
) => {
	if (client.lobby && client.lobby !== lobby) {
		leaveLobbyClient(client.lobby, client, removeLobbyByCode)
	}

	restoreSavedGameState(client, savedState)

	addLobbyPlayer(lobby, client)
	client.setLobby(lobby)

	if (client.isOwner) {
		lobby.sessionState.setOwnerId(client.id)
	}
}

const notifyLobbyRejoin = (lobby: Lobby, client: LobbyClient) => {
	sendLobbyServerAction(
		client,
		buildJoinedLobbyAction(lobby, client, 'rejoinedLobby'),
	)

	broadcastLobbyActionExcept(lobby, client.id, {
		action: 'enemyReconnected',
		playerId: client.id,
		username: client.username,
	})

	broadcastLobbyInfo(lobby)
}

export const rejoinLobbyClient = (
	lobby: Lobby,
	newClient: LobbyClient,
	reconnectToken: string,
): boolean => {
	const slot = findLobbyDisconnectedSlot(
		lobby,
		(disconnectedSlot) =>
			disconnectedSlot.savedState.reconnectToken === reconnectToken,
	)

	if (!slot) return false

	const { savedState } = slot
	if (newClient.lobby === lobby && newClient.id !== savedState.id) {
		return false
	}

	clearTimeout(slot.timer)
	deleteLobbyDisconnectedSlot(lobby, savedState.id)

	restoreDisconnectedLobbyClient(lobby, newClient, savedState)
	notifyLobbyRejoin(lobby, newClient)
	syncResolvedTeamBlindStateOnRejoin(lobby, newClient, savedState)
	return true
}
