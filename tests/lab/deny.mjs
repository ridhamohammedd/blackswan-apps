// Loaded only by the disposable test child. It can accept local requests but never connect out.
import net from 'node:net'
import {syncBuiltinESMExports} from 'node:module'
function deny(){console.error('Unexpected outbound request');process.exit(81)}
net.Socket.prototype.connect=deny
globalThis.fetch=deny
syncBuiltinESMExports()
