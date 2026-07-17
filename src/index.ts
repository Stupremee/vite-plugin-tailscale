import { execSync, spawn, spawnSync } from 'node:child_process'
import type { Plugin, ViteDevServer } from 'vite'

export type TailscaleMode = 'serve' | 'funnel'

export interface TailscaleOptions {
  /**
   * Tailscale hostname used in the printed URL.
   * Example: `my-machine.tailnet-abc.ts.net`
   *
   * Ignored when `autoDetectHostname` is `true` (default) and detection succeeds.
   *
   * @default undefined
   */
  hostname?: string

  /**
   * Automatically detect the Tailscale hostname from `tailscale status --json`.
   *
   * @default true
   */
  autoDetectHostname?: boolean

  /**
   * Local port to expose. Defaults to the port the Vite dev server binds to.
   *
   * @default undefined
   */
  port?: number

  /**
   * Tailscale HTTPS server port. Mirrors the `--https <PORT>` CLI flag.
   * When set, the Tailnet URL is printed as `https://<hostname>:<httpsPort>`.
   *
   * @default undefined
   */
  httpsPort?: number

  /**
   * Exposure mode.
   * - `serve`: only reachable inside your Tailnet (default)
   * - `funnel`: reachable from the public internet (must be enabled explicitly)
   *
   * @default 'serve'
   */
  mode?: TailscaleMode

  /**
   * Disable the plugin entirely. Useful for CI environments.
   *
   * @default false
   */
  disabled?: boolean

  /**
   * CLI argument that enables Tailscale exposure. The plugin only runs when
   * this argument is present in `process.argv`.
   *
   * @default '--tailscale'
   */
  enableArg?: string

  /**
   * Also enable the plugin when this environment variable is set to `'true'`.
   *
   * @default 'TAILSCALE'
   */
  enableEnv?: string | false
}

interface TailscaleStatus {
  Self?: {
    DNSName?: string
  }
}

const PLUGIN_NAME = 'vite-plugin-tailscale'
const DEFAULT_ENABLE_ARG = '--tailscale'
const DEFAULT_ENABLE_ENV = 'TAILSCALE'

function isEnabled(options: Required<Pick<TailscaleOptions, 'enableArg' | 'enableEnv'>>): boolean {
  if (process.argv.includes(options.enableArg)) {
    return true
  }

  if (options.enableEnv !== false && process.env[options.enableEnv] === 'true') {
    return true
  }

  return false
}

function stripTrailingDot(value: string): string {
  return value.endsWith('.') ? value.slice(0, -1) : value
}

function detectHostname(): string | undefined {
  try {
    const output = execSync('tailscale status --json', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 10_000,
    })

    const status: TailscaleStatus = JSON.parse(output) as TailscaleStatus
    const dnsName = status.Self?.DNSName

    if (dnsName) {
      return stripTrailingDot(dnsName)
    }
  } catch {
    // Fall through to undefined.
  }

  return undefined
}

function getServerPort(server: ViteDevServer, configuredPort?: number): number | undefined {
  if (configuredPort !== undefined) {
    return configuredPort
  }

  const address = server.httpServer?.address()

  if (address !== null && typeof address === 'object') {
    return address.port
  }

  const vitePort = server.config.server.port
  if (vitePort !== undefined) {
    return vitePort
  }

  return undefined
}

function runTailscale(
  mode: TailscaleMode,
  port: number,
  logger: ViteDevServer['config']['logger'],
  httpsPort?: number
): void {
  const command = mode === 'funnel' ? 'tailscale funnel' : 'tailscale serve'
  const [cmd, ...baseArgs] = command.split(' ')
  const args = [...baseArgs]

  if (httpsPort !== undefined) {
    args.push('--https', String(httpsPort))
  }

  args.push('--bg', `http://localhost:${port}`)

  const child = spawn(cmd, args, {
    detached: false,
    stdio: 'pipe',
  })

  child.on('error', (error) => {
    logger.error(`[${PLUGIN_NAME}] Failed to start ${mode}: ${error.message}`, { error })
  })

  child.stderr?.on('data', (data: Buffer) => {
    const message = data.toString().trim()
    if (message) {
      logger.warn(`[${PLUGIN_NAME}] ${message}`)
    }
  })

  child.stdout?.on('data', (data: Buffer) => {
    const message = data.toString().trim()
    if (message) {
      logger.info(`[${PLUGIN_NAME}] ${message}`)
    }
  })
}

function cleanupTailscale(
  mode: TailscaleMode,
  port: number,
  httpsPort?: number
): void {
  const command = mode === 'funnel' ? 'tailscale funnel' : 'tailscale serve'
  const [cmd, ...baseArgs] = command.split(' ')
  const args = [...baseArgs]

  if (httpsPort !== undefined) {
    args.push('--https', String(httpsPort))
  }

  args.push(`http://localhost:${port}`, 'off')

  try {
    spawnSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    })
  } catch {
    // Best-effort cleanup; do not crash the Vite shutdown sequence.
  }
}

function printUrl(
  mode: TailscaleMode,
  hostname: string,
  logger: ViteDevServer['config']['logger'],
  httpsPort?: number
): void {
  const portSuffix = httpsPort !== undefined ? `:${httpsPort}` : ''
  const suffix = mode === 'funnel' ? ' (public)' : ' (Tailnet only)'
  logger.info(`[${PLUGIN_NAME}] ${mode} → https://${hostname}${portSuffix}${suffix}`)
}

export function tailscale(options: TailscaleOptions = {}): Plugin {
  const resolvedOptions: Required<Omit<TailscaleOptions, 'hostname' | 'port' | 'httpsPort'>> &
    Pick<TailscaleOptions, 'hostname' | 'port' | 'httpsPort'> = {
    hostname: options.hostname,
    autoDetectHostname: options.autoDetectHostname ?? true,
    port: options.port,
    httpsPort: options.httpsPort,
    mode: options.mode ?? 'serve',
    disabled: options.disabled ?? false,
    enableArg: options.enableArg ?? DEFAULT_ENABLE_ARG,
    enableEnv: options.enableEnv ?? DEFAULT_ENABLE_ENV,
  }

  return {
    name: PLUGIN_NAME,
    apply: 'serve',
    configureServer(server) {
      const logger = server.config.logger

      if (resolvedOptions.disabled) {
        return
      }

      if (!isEnabled(resolvedOptions)) {
        return
      }

      if (resolvedOptions.mode === 'funnel') {
        logger.warn(
          `[${PLUGIN_NAME}] Funnel mode is enabled. This exposes the dev server to the public internet.`
        )
      }

      const start = () => {
        const port = getServerPort(server, resolvedOptions.port)

        if (port === undefined) {
          logger.error(`[${PLUGIN_NAME}] Could not determine the Vite dev server port.`)
          return
        }

        let hostname = resolvedOptions.hostname

        if (!hostname && resolvedOptions.autoDetectHostname) {
          hostname = detectHostname()
        }

        runTailscale(resolvedOptions.mode, port, logger, resolvedOptions.httpsPort)

        if (hostname) {
          printUrl(resolvedOptions.mode, hostname, logger, resolvedOptions.httpsPort)
        } else {
          logger.info(
            `[${PLUGIN_NAME}] ${resolvedOptions.mode} started on local port ${port}. Could not detect hostname for URL.`
          )
        }

        const cleanup = () => {
          cleanupTailscale(resolvedOptions.mode, port, resolvedOptions.httpsPort)
        }

        server.httpServer?.once('close', cleanup)
        process.once('exit', cleanup)
        process.once('SIGINT', cleanup)
        process.once('SIGTERM', cleanup)
      }

      if (server.httpServer?.listening) {
        start()
      } else {
        server.httpServer?.once('listening', start)
      }
    },
  }
}

export default tailscale
