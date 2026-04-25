import { parse } from "@std/toml"
import { join } from "@std/path"
import { load } from "@std/dotenv"
import * as v from "valibot"

let config: Record<string, unknown> = {}

async function loadConfigFromPath(
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    const file = await Deno.readTextFile(path)
    return parse(file) as Record<string, unknown>
  } catch {
    return null
  }
}

async function loadConfig() {
  const globalConfigPaths: string[] = []
  if (Deno.build.os === "windows") {
    const appData = Deno.env.get("APPDATA")
    if (appData) {
      globalConfigPaths.push(join(appData, "nifty", "nifty.toml"))
    }
  } else {
    const xdgConfigHome = Deno.env.get("XDG_CONFIG_HOME")
    const homeDir = Deno.env.get("HOME")
    if (xdgConfigHome) {
      globalConfigPaths.push(join(xdgConfigHome, "nifty", "nifty.toml"))
    } else if (homeDir) {
      globalConfigPaths.push(join(homeDir, ".config", "nifty", "nifty.toml"))
    }
  }

  const projectConfigPaths = [
    "./nifty.toml",
    "./.nifty.toml",
  ]
  try {
    const gitProcess = await new Deno.Command("git", {
      args: ["rev-parse", "--show-toplevel"],
    }).output()
    const gitRoot = new TextDecoder().decode(gitProcess.stdout).trim()
    projectConfigPaths.push(join(gitRoot, "nifty.toml"))
    projectConfigPaths.push(join(gitRoot, ".nifty.toml"))
    projectConfigPaths.push(join(gitRoot, ".config", "nifty.toml"))
  } catch {
    // Not in a git repository; ignore additional paths.
  }

  for (const path of globalConfigPaths) {
    const globalConfig = await loadConfigFromPath(path)
    if (globalConfig) {
      config = globalConfig
      break
    }
  }

  for (const path of projectConfigPaths) {
    const projectConfig = await loadConfigFromPath(path)
    if (projectConfig) {
      config = { ...config, ...projectConfig }
      break
    }
  }
}

async function loadEnvFiles() {
  let envVars: Record<string, string> = {}
  if (await Deno.stat(".env").catch(() => null)) {
    envVars = await load()
  } else {
    try {
      const gitRoot = new TextDecoder()
        .decode(
          await new Deno.Command("git", {
            args: ["rev-parse", "--show-toplevel"],
          })
            .output()
            .then((output) => output.stdout),
        )
        .trim()

      const gitRootEnvPath = join(gitRoot, ".env")
      if (await Deno.stat(gitRootEnvPath).catch(() => null)) {
        envVars = await load({ envPath: gitRootEnvPath })
      }
    } catch {
      // Silently continue if not in a git repo
    }
  }

  const ALLOWED_ENV_VAR_PREFIXES = ["NIFTY_", "GH_", "GITHUB_"]
  for (const [key, value] of Object.entries(envVars)) {
    if (ALLOWED_ENV_VAR_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      if (Deno.env.get(key) !== undefined) continue
      Deno.env.set(key, value)
    }
  }
}

await loadEnvFiles()
await loadConfig()

const TRUTHY = ["true", "yes", "y", "on", "1", "t"]
const FALSY = ["false", "no", "n", "off", "0", "f"]

function coerceBool(value: unknown): boolean | undefined {
  if (value === true) return true
  if (value === false) return false
  if (value == null) return undefined
  if (typeof value === "string") {
    const lower = value.toLowerCase()
    if (TRUTHY.includes(lower)) return true
    if (FALSY.includes(lower)) return false
  }
  return undefined
}

const BooleanLike = v.pipe(v.unknown(), v.transform(coerceBool))

const OptionsSchema = v.object({
  account: v.optional(v.string()),
  client_id: v.optional(v.string()),
  client_secret: v.optional(v.string()),
  authorize_url: v.optional(v.string()),
  redirect_uri: v.optional(v.string()),
  /** Escape hatch: bypass the keyring + refresh flow. Env var only. */
  access_token: v.optional(v.string()),
  debug: v.optional(BooleanLike),
})

export type Options = v.InferOutput<typeof OptionsSchema>
export type OptionName = keyof Options

function getRawOption(optionName: OptionName, cliValue?: string): unknown {
  return cliValue ??
    Deno.env.get("NIFTY_" + optionName.toUpperCase()) ??
    config[optionName]
}

export function getOption<T extends OptionName>(
  optionName: T,
  cliValue?: string,
): Options[T] {
  const raw = getRawOption(optionName, cliValue)
  const result = v.safeParse(OptionsSchema, { [optionName]: raw })
  if (result.success) {
    return result.output[optionName] as Options[T]
  }
  return undefined as Options[T]
}

let cliAccount: string | undefined

export function setCliAccount(account: string | undefined) {
  cliAccount = account
}

export function getCliAccount(): string | undefined {
  return cliAccount
}
