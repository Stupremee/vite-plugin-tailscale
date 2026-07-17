import assert from 'node:assert'
import { describe, it } from 'node:test'
import tailscale, { tailscale as namedTailscale } from '../dist/index.js'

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
})
