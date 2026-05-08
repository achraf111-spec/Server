import { createServer } from 'node:net'
import { startAdminServer } from './admin/adminServer.js'
import { handleGameplaySocketConnection } from './socket/socketGameplayConnection.js'

const parseOptionalPort = (value: string | undefined): number | undefined => {
	if (!value) return undefined
	const parsed = Number(value)
	return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
		? parsed
		: undefined
}

const parsePort = (value: string | undefined, fallback: number): number => {
	return parseOptionalPort(value) ?? fallback
}

const parseHost = (value: string | undefined, fallback: string): string => {
	const trimmed = value?.trim()
	return trimmed ? trimmed : fallback
}

const DEFAULT_GAMEPLAY_PORT = 8788

const isLoopbackHost = (host: string): boolean =>
	host === '127.0.0.1' || host === 'localhost' || host === '::1'

const isRailwayDeployment = (): boolean =>
	Boolean(
		process.env.RAILWAY_ENVIRONMENT_ID ||
			process.env.RAILWAY_SERVICE_ID ||
			process.env.RAILWAY_PROJECT_ID ||
			process.env.RAILWAY_TCP_APPLICATION_PORT ||
			process.env.RAILWAY_TCP_PROXY_DOMAIN,
	)

const railwayApplicationPort = parseOptionalPort(
	process.env.RAILWAY_TCP_APPLICATION_PORT,
)
const explicitGameplayPort = parseOptionalPort(process.env.GAMEPLAY_PORT)
const genericPort = parseOptionalPort(process.env.PORT)
const PORT =
	explicitGameplayPort ??
	railwayApplicationPort ??
	(isRailwayDeployment() ? DEFAULT_GAMEPLAY_PORT : genericPort) ??
	DEFAULT_GAMEPLAY_PORT
const ADMIN_PORT = parsePort(process.env.ADMIN_PORT, 8789)
const HOST = parseHost(
	process.env.HOST,
	isRailwayDeployment() ? '0.0.0.0' : '127.0.0.1',
)
const RAILWAY_TCP_PROXY_DOMAIN = process.env.RAILWAY_TCP_PROXY_DOMAIN?.trim()
const RAILWAY_TCP_PROXY_PORT = parseOptionalPort(
	process.env.RAILWAY_TCP_PROXY_PORT,
)

interface BigIntWithToJSON {
	prototype: {
		toJSON: () => string
	}
}
;(BigInt as unknown as BigIntWithToJSON).prototype.toJSON = function () {
	return this.toString()
}

const server = createServer(handleGameplaySocketConnection)

server.listen(PORT, HOST, () => {
	console.log(`Gameplay server listening on ${HOST}:${PORT}`)
	if (
		(explicitGameplayPort || railwayApplicationPort) &&
		genericPort &&
		PORT !== genericPort
	) {
		console.log(
			`Gameplay TCP port detected; using ${PORT} instead of generic PORT ${genericPort}.`,
		)
	} else if (
		isRailwayDeployment() &&
		!explicitGameplayPort &&
		!railwayApplicationPort &&
		genericPort &&
		PORT !== genericPort
	) {
		console.log(
			`Railway TCP deployment detected; using default gameplay port ${PORT} instead of generic PORT ${genericPort}.`,
		)
	}
	if (RAILWAY_TCP_PROXY_DOMAIN && RAILWAY_TCP_PROXY_PORT) {
		console.log(
			`Railway TCP proxy available at ${RAILWAY_TCP_PROXY_DOMAIN}:${RAILWAY_TCP_PROXY_PORT} -> internal ${HOST}:${PORT}`,
		)
	} else if (isRailwayDeployment()) {
		console.log(
			'Railway deployment detected with no public TCP proxy configured yet. Create one in Public Networking -> TCP Proxy.',
		)
	}
	if (!isLoopbackHost(HOST)) {
		console.warn(
			'WARNING: Gameplay server is exposed beyond localhost. Use only on a trusted network unless you add your own transport security.',
		)
	}
})
startAdminServer(ADMIN_PORT)
