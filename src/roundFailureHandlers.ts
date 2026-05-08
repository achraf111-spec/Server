import type Client from './Client.js'
import { loseClientLife } from './clientState.js'
import { loseLobbyTeamLife } from './lobbyPlayerState/lives.js'
import {
	resolveSoloEliminations,
	resolveTeamsGameOver,
} from './matchGameOver.js'

type ActiveRoundFailureLobby = NonNullable<Client['lobby']>

const getActiveRoundFailureLobby = (
	client: Client,
): ActiveRoundFailureLobby | null => {
	const lobby = client.lobby
	if (!lobby || !client.isInMatch) {
		return null
	}

	return lobby
}

const isClientReadyForPvpBlind = (client: Client) =>
	client.isReady && client.readyBlindKind === 'pvp' && client.readyBlindRow != null

const resolveTeamRoundFailure = (
	lobby: ActiveRoundFailureLobby,
	client: Client,
) => {
	const teamId = client.team ?? 1
	const remainingLives = loseLobbyTeamLife(lobby, teamId)
	if (remainingLives <= 0) {
		resolveTeamsGameOver(lobby, teamId)
	}
}

const finalizeSoloRoundFailure = (
	lobby: ActiveRoundFailureLobby,
) => {
	resolveSoloEliminations(lobby)
}

export const failRoundAction = (client: Client) => {
	const lobby = getActiveRoundFailureLobby(client)
	if (!lobby) return

	if (lobby.lobbyType === 'teams') {
		if (lobby.options.death_on_round_loss) {
			resolveTeamRoundFailure(lobby, client)
		}
		return
	}

	if (lobby.options.death_on_round_loss) {
		loseClientLife(client)
	}
	finalizeSoloRoundFailure(lobby)
}

export const failTimerAction = (client: Client) => {
	const lobby = getActiveRoundFailureLobby(client)
	if (!lobby) return
	if (isClientReadyForPvpBlind(client)) return

	if (lobby.lobbyType === 'teams') {
		resolveTeamRoundFailure(lobby, client)
		return
	}

	loseClientLife(client)
	finalizeSoloRoundFailure(lobby)
}
