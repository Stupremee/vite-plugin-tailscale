# vite-plugin-tailscale

A Vite plugin that exposes your dev server through [Tailscale](https://tailscale.com). By default it uses **Tailscale Serve** (Tailnet only). **Tailscale Funnel** (public internet) is available but must be enabled explicitly.

The plugin only runs when the `--tailscale` argument is passed to the Vite dev command, so it stays out of the way during normal development.

## Install

```bash
pnpm add -D vite-plugin-tailscale
```

## Usage

Add the plugin to your Vite config:

```ts
import { defineConfig } from 'vite'
import tailscale from 'vite-plugin-tailscale'

export default defineConfig({
  plugins: [
    tailscale(),
  ],
})
```

Start the dev server with the `--tailscale` flag:

```bash
pnpm vite --tailscale
```

Or set the `TAILSCALE` environment variable:

```bash
TAILSCALE=true pnpm vite
```

Your dev server is now reachable at `https://<your-machine>.<tailnet>.ts.net` from any device on your Tailnet.

## Options

```ts
tailscale({
  /**
   * Exposure mode.
   * - `'serve'` (default): Tailnet only.
   * - `'funnel'`: public internet. Must be enabled explicitly.
   */
  mode: 'serve',

  /**
   * Tailscale hostname used in the printed URL.
   * When omitted, the plugin tries to auto-detect it from `tailscale status --json`.
   */
  hostname: undefined,

  /**
   * Auto-detect the Tailscale hostname.
   */
  autoDetectHostname: true,

  /**
   * Local port to expose. Defaults to the port Vite binds to.
   */
  port: undefined,

  /**
   * Tailscale HTTPS server port. Mirrors the `--https <PORT>` CLI flag so the
   * Tailnet URL becomes `https://<hostname>:<httpsPort>`.
   */
  httpsPort: undefined,

  /**
   * Disable the plugin entirely.
   */
  disabled: false,

  /**
   * CLI argument that enables Tailscale exposure.
   */
  enableArg: '--tailscale',

  /**
   * Environment variable that can also enable the plugin when set to `'true'`.
   * Set to `false` to disable the env-var fallback.
   */
  enableEnv: 'TAILSCALE',

  /**
   * Environment variable name to set to the full public URL, including `https://`
   * and the configured `httpsPort` if any.
   * Example value: `https://my-machine.tailnet-abc.ts.net:771`
   */
  urlEnv: undefined,

  /**
   * Environment variable name to set to the hostname (and `httpsPort` if any),
   * without the `https://` scheme.
   * Example value: `my-machine.tailnet-abc.ts.net:771`
   */
  hostEnv: undefined,
})
```

## Funnel

To expose the dev server publicly via Tailscale Funnel:

```ts
import { defineConfig } from 'vite'
import tailscale from 'vite-plugin-tailscale'

export default defineConfig({
  plugins: [
    tailscale({ mode: 'funnel' }),
  ],
})
```

```bash
pnpm vite --tailscale
```

A warning is printed to remind you that the server is now public.

## Requirements

- [Tailscale](https://tailscale.com) must be installed, running, and logged in.
- Funnel mode requires Funnel to be enabled for your tailnet.

## License

MIT
