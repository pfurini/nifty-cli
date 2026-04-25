import { Command } from "@cliffy/command"
import { Input, Secret } from "@cliffy/prompt"
import { open } from "@opensrc/deno-open"
import { yellow } from "@std/fmt/colors"
import { DEFAULT_SCOPES } from "../../const.ts"
import { getOption } from "../../config.ts"
import {
  type AccountMetadata,
  addAccount,
  deriveAccountSlug,
  getAccounts,
  hasAccount,
  type TokenBundle,
} from "../../credentials.ts"
import * as keyring from "../../keyring/index.ts"
import {
  AuthError,
  CliError,
  handleError,
  ValidationError,
} from "../../utils/errors.ts"
import { fetchMe } from "../../utils/api.ts"
import { buildAuthorizeUrl, exchangeCode } from "../../utils/oauth.ts"

interface LoginOptions {
  clientId?: string
  clientSecret?: string
  authorizeUrl?: string
  redirectUri?: string
  code?: string
  noBrowser?: boolean
}

function isInteractive(): boolean {
  return Deno.stdin.isTerminal()
}

async function resolveOption(
  name: "client_id" | "client_secret" | "authorize_url" | "redirect_uri",
  cliValue: string | undefined,
  promptOpts: { message: string; secret?: boolean; hint?: string },
): Promise<string> {
  const fromConfig = getOption(name)
  const provided = cliValue ?? fromConfig
  if (provided && provided.trim().length > 0) {
    return provided.trim()
  }

  if (!isInteractive()) {
    throw new ValidationError(
      `${name} is required when stdin is not a TTY`,
      {
        suggestion: `Pass --${
          name.replace("_", "-")
        } <value> or set NIFTY_${name.toUpperCase()}.`,
      },
    )
  }

  const value = promptOpts.secret
    ? await Secret.prompt({
      message: promptOpts.message,
      hint: promptOpts.hint,
    })
    : await Input.prompt({ message: promptOpts.message, hint: promptOpts.hint })
  const trimmed = value.trim()
  if (!trimmed) {
    throw new ValidationError(`${name} is required`)
  }
  return trimmed
}

function stripPasteJunk(s: string): string {
  return s.replace(/^[^a-zA-Z0-9_-]+|[^a-zA-Z0-9_-]+$/g, "")
}

export const loginCommand = new Command()
  .name("login")
  .description("Add a Nifty account credential via OAuth")
  .option("--client-id <id:string>", "OAuth Client ID")
  .option("--client-secret <secret:string>", "OAuth Client Secret")
  .option("--authorize-url <url:string>", "OAuth Authorize URL")
  .option("--redirect-uri <uri:string>", "OAuth Redirect URI")
  .option(
    "--code <code:string>",
    "Authorization code from the redirect URL (skips the paste prompt)",
  )
  .option("--no-browser", "Do not open the authorize URL automatically")
  .action(async (options: LoginOptions) => {
    try {
      const keyringOk = await keyring.isAvailable()
      if (!keyringOk) {
        throw new CliError(
          "No system keyring found. Nifty CLI requires a keyring to store OAuth tokens.",
          {
            suggestion:
              "Install libsecret on Linux, or set NIFTY_ACCESS_TOKEN as a fallback.",
          },
        )
      }

      const client_id = await resolveOption("client_id", options.clientId, {
        message: "OAuth Client ID",
        hint: "From your Nifty App page (Profile → App Center → your app)",
      })
      const client_secret = await resolveOption(
        "client_secret",
        options.clientSecret,
        { message: "OAuth Client Secret", secret: true },
      )
      const authorize_url = await resolveOption(
        "authorize_url",
        options.authorizeUrl,
        {
          message: "OAuth Authorize URL",
          hint: "Copy the Authorize URL from your Nifty App page",
        },
      )
      const redirect_uri = await resolveOption(
        "redirect_uri",
        options.redirectUri,
        {
          message: "OAuth Redirect URI",
          hint: "Must match the Redirect URI configured on your Nifty App",
        },
      )

      const url = buildAuthorizeUrl({
        authorize_url,
        client_id,
        redirect_uri,
        scopes: DEFAULT_SCOPES,
      })

      console.log("Opening authorize URL in your browser:")
      console.log(`  ${url}`)
      console.log()
      console.log(
        "After authorizing, your browser will be redirected to the Redirect URI",
      )
      console.log("with `?code=...` in the address bar. Copy that code value.")
      console.log()

      if (!options.noBrowser) {
        try {
          await open(url)
        } catch (err) {
          console.error(
            yellow(
              `Could not auto-launch browser: ${
                err instanceof Error ? err.message : String(err)
              }. Open the URL manually.`,
            ),
          )
        }
      }

      let code: string
      if (options.code) {
        code = stripPasteJunk(options.code.trim())
      } else if (!isInteractive()) {
        throw new ValidationError(
          "Cannot prompt for the authorization code because stdin is not a TTY",
          {
            suggestion:
              "Run `nifty auth login` in a real terminal, or pass --code <code> after authorizing in the browser.",
          },
        )
      } else {
        const codeRaw = await Secret.prompt({
          message: "Paste the code from the redirect URL",
        })
        code = stripPasteJunk(codeRaw.trim())
      }
      if (!code) {
        throw new ValidationError("No authorization code provided")
      }

      const tokenResponse = await exchangeCode({
        code,
        redirect_uri,
        client_id,
        client_secret,
      })

      const me = await fetchMe({ accessToken: tokenResponse.access_token })
      const slug = deriveAccountSlug(me)

      const nowSec = Math.floor(Date.now() / 1000)
      const bundle: TokenBundle = {
        client_secret,
        access_token: tokenResponse.access_token,
        refresh_token: tokenResponse.refresh_token,
        expires_at: nowSec + tokenResponse.expires_in,
        scopes: tokenResponse.scope,
      }
      const metadata: AccountMetadata = {
        client_id,
        authorize_url,
        redirect_uri,
      }

      const alreadyExists = hasAccount(slug)
      const wasFirst = !alreadyExists && getAccounts().length === 0
      await addAccount(slug, bundle, metadata)

      if (alreadyExists) {
        console.log(`Updated credentials for account: ${slug}`)
      } else {
        console.log(`Logged in to account: ${slug}`)
      }
      printMeSummary(me)
      if (wasFirst) {
        console.log("  Set as default account")
      }

      if (Deno.env.get("NIFTY_ACCESS_TOKEN")) {
        console.log()
        console.log(
          yellow("Warning: NIFTY_ACCESS_TOKEN environment variable is set."),
        )
        console.log(yellow("It takes precedence over stored credentials."))
      }
    } catch (error) {
      if (
        error instanceof CliError ||
        error instanceof AuthError ||
        error instanceof ValidationError
      ) {
        handleError(error, "Failed to login")
      }
      handleError(error, "Failed to login")
    }
  })

function printMeSummary(me: unknown): void {
  if (typeof me !== "object" || me == null) return
  const obj = me as Record<string, unknown>
  const name = pickString(obj, [
    "name",
    "full_name",
    "display_name",
    "first_name",
  ])
  const email = typeof obj.email === "string" ? obj.email : undefined
  if (name && email) {
    console.log(`  User: ${name} <${email}>`)
  } else if (name) {
    console.log(`  User: ${name}`)
  } else if (email) {
    console.log(`  Email: ${email}`)
  }
}

function pickString(
  obj: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === "string" && value.length > 0) return value
  }
  return undefined
}
