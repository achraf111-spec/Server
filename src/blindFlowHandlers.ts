import type Client from './Client.js'
import { InsaneInt } from './InsaneInt.js'
import type { ActionHandlerArgs, ActionPlayHand } from './actions.js'
import { broadcastLobbyPlayerState } from './lobbyPlayerState/broadcasts.js'
import { getEnemies } from './lobbyUtils.js'
import { reconcileActiveMatchState } from './matchResolution.js'
import { sendSystemError } from './protocol/v2/index.js'
import { handleTeamCoopBlindPlayHand } from './teamBlindFlowHandlers.js'

const normalizeHandsLeft = (handsLeft: number) =>
	Math.max(0, Math.floor(handsLeft))

export const playHandAction = (
	{ handsLeft, score, blindTarget }: ActionHandlerArgs<ActionPlayHand>,
	client: Client,
) => {
	const [lobby] = getEnemies(client)

	if (lobby === null) {
		sendSystemError(client, 'Matches can no longer be stopped manually.')
		return
	}

	if (!lobby.isInGame || !client.isInMatch) {
		return
	}

	client.score = InsaneInt.fromString(String(score))
	client.handsLeft = normalizeHandsLeft(Number(handsLeft))

	broadcastLobbyPlayerState(lobby, client)

	if (handleTeamCoopBlindPlayHand(blindTarget, client)) {
		return
	}

	reconcileActiveMatchState(lobby)
}
