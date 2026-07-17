import assert from 'node:assert'
import { EventEmitter } from 'node:events'
import { describe, it } from 'node:test'
import tailscale, { tailscale as namedTailscale } from '../src/index.ts'

describe('vite-plugin-tailscale', () => {
  it('exports a default function', () => {
    assert.strictEqual(typeof tailscale, 'function')
  })

  it('exports a named function', () => {
    assert.strictEqual(typeof namedTailscale, 'function')
  })

  it('returns a Vite plugin shape', () => {
    const plugin = tailscale()
    assert.strictEqual(plugin.name, 'vite-plugin-tailscale')
    assert.strictEqual(plugin.apply, 'serve')
    assert.strictEqual(typeof plugin.configureServer, 'function')
  })

  it('defaults to serve mode', () => {
    const plugin = tailscale()
    assert.strictEqual(plugin.name, 'vite-plugin-tailscale')
  })

  it('accepts funnel mode', () => {
    const plugin = tailscale({ mode: 'funnel' })
    assert.strictEqual(plugin.name, 'vite-plugin-tailscale')
  })

  it('runs hooks with the resolved hostname and URL context', async () => {
    const enableArg = '--tailscale-hook-test'
    const calls = []
    const httpServer = new EventEmitter()
    httpServer.listening = true
    httpServer.address = () => ({ address: '127.0.0.1', family: 'IPv4', port: 5173 })

    const plugin = tailscale({
      enableArg,
      hostname: 'dev.example.ts.net',
      httpsPort: 8443,
      hooks: [
        (hostname, context) => calls.push({ hostname, context }),
        async (hostname, context) => calls.push({ hostname, context }),
      ],
    })

    const server = {
      config: {
        logger: {
          info() {},
          warn() {},
          error() {},
        },
        server: {},
      },
      httpServer,
    }

    process.argv.push(enableArg)
    try {
      assert.strictEqual(typeof plugin.configureServer, 'function')
      plugin.configureServer(server)
      await new Promise((resolve) => setImmediate(resolve))
    } finally {
      process.argv.splice(process.argv.indexOf(enableArg), 1)
    }

    assert.strictEqual(calls.length, 2)
    assert.deepStrictEqual(calls[0], {
      hostname: 'dev.example.ts.net',
      context: {
        hostname: 'dev.example.ts.net',
        host: 'dev.example.ts.net:8443',
        url: 'https://dev.example.ts.net:8443',
        mode: 'serve',
        port: 5173,
        httpsPort: 8443,
      },
    })
  })
})
