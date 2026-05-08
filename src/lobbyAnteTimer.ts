import type Lobby from './Lobby.js'
import type { ActionPauseAnteTimer, ActionStartAnteTimer } from './actions.js'

export const normalizeLobbyAnteTimerValue = (time: unknown) =>
	Math.max(0, Math.trunc(Number(time) || 0))

export const normalizeLobbyAnteValue = (ante: unknown) => {
	const value = Number(ante)
	if (!Number.isFinite(value)) {
		return null
	}

	return Math.trunc(value)
}

export class LobbyAnteTimerState {
	time = 0
	started = false
	lockedForAnte = false
	updatedAt: number | null = null
	controllerId: string | null = null
	controllerAnte: number | null = null

	getEffectiveState = () => {
		const baseTime = normalizeLobbyAnteTimerValue(this.time)

		if (!this.started) {
			return {
				time: baseTime,
				timerStarted: false,
			}
		}

		const updatedAt = this.updatedAt
		if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) {
			return {
				time: baseTime,
				timerStarted: true,
			}
		}

		const elapsedSeconds = Math.max(
			0,
			Math.floor((Date.now() - updatedAt) / 1000),
		)
		return {
			time: Math.max(0, baseTime - elapsedSeconds),
			timerStarted: true,
		}
	}

	reset = (time = 0) => {
		this.time = normalizeLobbyAnteTimerValue(time)
		this.started = false
		this.lockedForAnte = false
		this.updatedAt = null
		this.controllerId = null
		this.controllerAnte = null
	}

	setRunning = (time?: number) => {
		const nextTime = time == null ? this.getEffectiveState().time : time
		const normalizedTime = normalizeLobbyAnteTimerValue(nextTime)
		this.time = normalizedTime
		this.started = true
		this.lockedForAnte = true
		this.updatedAt = Date.now()
		return normalizedTime
	}

	setPaused = (time?: number) => {
		const nextTime = time == null ? this.getEffectiveState().time : time
		const normalizedTime = normalizeLobbyAnteTimerValue(nextTime)
		this.time = normalizedTime
		this.started = false
		this.updatedAt = null
		this.lockedForAnte = true
		return normalizedTime
	}

	shouldIncludeTime = () => this.lockedForAnte || this.started
}

export const getEffectiveLobbyAnteTimerState = (lobby: Lobby) => {
	return lobby.anteTimer.getEffectiveState()
}

export const resetLobbyAnteTimer = (
	lobby: Lobby,
	time = Number(lobby.options.timer_base_seconds) || 0,
) => {
	lobby.anteTimer.reset(time)
}

export const setLobbyAnteTimerRunning = (lobby: Lobby, time?: number) => {
	return lobby.anteTimer.setRunning(time)
}

export const setLobbyAnteTimerPaused = (lobby: Lobby, time?: number) => {
	return lobby.anteTimer.setPaused(time)
}

export const shouldIncludeLobbyAnteTimerTime = (lobby: Lobby) =>
	lobby.anteTimer.shouldIncludeTime()

export const buildLobbyAnteTimerAction = (
	lobby: Lobby,
	options?: { includeTime?: boolean },
): ActionStartAnteTimer | ActionPauseAnteTimer => {
	const timerState = getEffectiveLobbyAnteTimerState(lobby)
	const action = timerState.timerStarted ? 'startAnteTimer' : 'pauseAnteTimer'
	if (options?.includeTime === false) {
		return { action }
	}

	return {
		action,
		time: timerState.time,
	}
}
