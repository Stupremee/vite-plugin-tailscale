import { execSync, spawn, spawnSync } from 'node:child_process'
import type { Plugin, ViteDevServer } from 'vite'

export type TailscaleMode = 'serve' | 'funnel'

export type TailscaleEnvValue = 'url' | 'host'

export interface TailscaleEnvEntry {
  /**
   * Name of the environment variable to set.
   */
  name: string

  /**
   * What value to assign to the environment variable.
   * - `'url'` (default): full URL with `https://` scheme.
   * - `'host'`: hostname only, optionally with `httpsPort`.
   */
  value?: TailscaleEnvValue
}

export interface TailscaleHookContext {
  /** Tailscale DNS hostname without the scheme or port. */
  hostname: string

  /** Hostname including the configured Tailscale HTTPS port, when present. */
  host: string

  /** Full HTTPS URL exposed by Tailscale. */
  url: string

  /** Active Tailscale exposure mode. */
  mode: TailscaleMode

  /** Local Vite port exposed through Tailscale. */
  port: number

  /** Configured Tailscale HTTPS port, when present. */
  httpsPort?: number
}

export type TailscaleHook = (
  hostname: string,
  context: TailscaleHookContext
) => void | Promise<void>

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
   * Environment variables to set once the Tailscale hostname is known.
   *
   * Each entry can be a string (treated as the env var name with `value: 'url'`)
   * or an object with `name` and optional `value`.
   *
   * - `value: 'url'`: full URL, e.g. `https://my-machine.tailnet-abc.ts.net:771`
   * - `value: 'host'`: hostname with optional port, e.g. `my-machine.tailnet-abc.ts.net:771`
   *
   * @default undefined
   */
  env?: (string | TailscaleEnvEntry)[]

  /**
   * Hooks to run after Tailscale exposure starts and the hostname is known.
   *
   * The hostname is passed as the first argument. The second argument also
   * contains the full URL, ports, and active mode. Hook failures are logged
   * without stopping the Vite dev server.
   *
   * @default undefined
   */
  hooks?: TailscaleHook | TailscaleHook[]
}

interface TailscaleStatus {
  Self?: {
    DNSName?: string
  }
}

const PLUGIN_NAME = 'vite-plugin-tailscale'
const DEFAULT_ENABLE_ARG = '--tailscale'

function isEnabled(enableArg: string): boolean {
  return process.argv.includes(enableArg)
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

function setEnvVariables(
  hostname: string,
  env: (string | TailscaleEnvEntry)[] | undefined,
  httpsPort?: number
): void {
  if (!env) {
    return
  }

  const portSuffix = httpsPort !== undefined ? `:${httpsPort}` : ''
  const host = `${hostname}${portSuffix}`
  const url = `https://${host}`

  for (const entry of env) {
    const { name, value } = typeof entry === 'string' ? { name: entry, value: 'url' as const } : entry

    if (!name) {
      continue
    }

    process.env[name] = value === 'host' ? host : url
  }
}

async function runHooks(
  hooks: TailscaleHook | TailscaleHook[] | undefined,
  context: TailscaleHookContext,
  logger: ViteDevServer['config']['logger']
): Promise<void> {
  if (!hooks) {
    return
  }

  const hookList = Array.isArray(hooks) ? hooks : [hooks]

  for (const hook of hookList) {
    try {
      await hook(context.hostname, context)
    } catch (error) {
      const hookError = error instanceof Error ? error : new Error(String(error))
      logger.error(`[${PLUGIN_NAME}] Hook failed: ${hookError.message}`, { error: hookError })
    }
  }
}

export function tailscale(options: TailscaleOptions = {}): Plugin {
  const resolvedOptions: Required<
    Omit<TailscaleOptions, 'hostname' | 'port' | 'httpsPort' | 'env' | 'hooks'>
  > &
    Pick<TailscaleOptions, 'hostname' | 'port' | 'httpsPort' | 'env' | 'hooks'> = {
    hostname: options.hostname,
    autoDetectHostname: options.autoDetectHostname ?? true,
    port: options.port,
    httpsPort: options.httpsPort,
    mode: options.mode ?? 'serve',
    disabled: options.disabled ?? false,
    enableArg: options.enableArg ?? DEFAULT_ENABLE_ARG,
    env: options.env,
    hooks: options.hooks,
  }

  return {
    name: PLUGIN_NAME,
    apply: 'serve',
    configureServer(server) {
      const logger = server.config.logger

      if (resolvedOptions.disabled) {
        return
      }

      if (!isEnabled(resolvedOptions.enableArg)) {
        return
      }

      if (resolvedOptions.mode === 'funnel') {
        logger.warn(
          `[${PLUGIN_NAME}] Funnel mode is enabled. This exposes the dev server to the public internet.`
        )
      }

      const start = async () => {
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

        const cleanup = () => {
          cleanupTailscale(resolvedOptions.mode, port, resolvedOptions.httpsPort)
        }

        server.httpServer?.once('close', cleanup)
        process.once('exit', cleanup)
        process.once('SIGINT', cleanup)
        process.once('SIGTERM', cleanup)

        if (hostname) {
          printUrl(resolvedOptions.mode, hostname, logger, resolvedOptions.httpsPort)
          setEnvVariables(hostname, resolvedOptions.env, resolvedOptions.httpsPort)
          const portSuffix = resolvedOptions.httpsPort !== undefined
            ? `:${resolvedOptions.httpsPort}`
            : ''
          const host = `${hostname}${portSuffix}`
          await runHooks(
            resolvedOptions.hooks,
            {
              hostname,
              host,
              url: `https://${host}`,
              mode: resolvedOptions.mode,
              port,
              httpsPort: resolvedOptions.httpsPort,
            },
            logger
          )
        } else {
          logger.info(
            `[${PLUGIN_NAME}] ${resolvedOptions.mode} started on local port ${port}. Could not detect hostname for URL.`
          )
        }
      }

      if (server.httpServer?.listening) {
        void start()
      } else {
        server.httpServer?.once('listening', () => void start())
      }
    },
  }
}

export default tailscale
