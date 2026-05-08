import { createServer } from 'node:net'
import {
	createAdminSignatureVerifier,
	loadAdminPublicKey,
} from './adminAuth.js'
import { createAdminHandlers } from './adminCommands.js'
import { handleIncomingAdminMessage } from './adminSocketDispatch.js'

export const startAdminServer = (port: number) => {
	const { key: adminPublicKey, path: adminPublicKeyPath } = loadAdminPublicKey()

	if (!adminPublicKey) {
		console.log(
			'Admin server disabled: no readable admin_public.pem found. Set ADMIN_PUBLIC_KEY_PATH or place admin_public.pem in the project root or .github directory to enable it.',
		)
		return
	}

	const verifyAdminSignature = createAdminSignatureVerifier(adminPublicKey)

	const adminHandlers = createAdminHandlers()

	const adminServer = createServer((socket) => {
		socket.on('data', (data) => {
			const messages = data.toString().split('\n')
			for (const msg of messages) {
				if (!msg) continue
				handleIncomingAdminMessage(
					msg,
					socket,
					verifyAdminSignature,
					adminHandlers,
				)
			}
		})
	})

	adminServer.listen(port, '127.0.0.1', () => {
		console.log(
			`Admin server listening on 127.0.0.1:${port} using ${adminPublicKeyPath}`,
		)
	})
}
