import { assertEquals } from "@std/assert"
import { fromFileUrl } from "@std/path"

// `src/credentials.ts` and `src/config.ts` use top-level await that touches
// the real keyring + filesystem. We spawn a subprocess with a temp HOME so
// each test gets a clean environment, mirroring linear-cli's approach.

const credentialsUrl = new URL("../src/credentials.ts", import.meta.url)
const keyringUrl = new URL("../src/keyring/index.ts", import.meta.url)
const denoJsonPath = fromFileUrl(new URL("../deno.json", import.meta.url))
const denoDir = Deno.env.get("DENO_DIR") ??
  (Deno.build.os === "darwin"
    ? `${Deno.env.get("HOME")}/Library/Caches/deno`
    : `${Deno.env.get("HOME")}/.cache/deno`)

async function runSubprocess(
  tempDir: string,
  code: string,
): Promise<{ stdout: string; stderr: string; success: boolean }> {
  const isWindows = Deno.build.os === "windows"
  const env: Record<string, string> = isWindows
    ? { APPDATA: tempDir, SystemRoot: Deno.env.get("SystemRoot") ?? "" }
    : {
      HOME: tempDir,
      XDG_CONFIG_HOME: tempDir,
      DENO_DIR: denoDir,
      PATH: Deno.env.get("PATH") ?? "",
      NO_COLOR: "1",
    }

  const command = new Deno.Command("deno", {
    args: ["eval", `--config=${denoJsonPath}`, code],
    cwd: tempDir,
    env,
    stdout: "piped",
    stderr: "piped",
  })

  const result = await command.output()
  return {
    stdout: new TextDecoder().decode(result.stdout).trim(),
    stderr: new TextDecoder().decode(result.stderr),
    success: result.success,
  }
}

Deno.test("addAccount + getAccountTokenBundle round-trip via mock keyring", async () => {
  const tempDir = await Deno.makeTempDir()
  try {
    const code = `
import { _setBackend } from "${keyringUrl}";
const _store = new Map<string, string>();
_setBackend({
  async get(account: string) { return _store.get(account) ?? null; },
  async set(account: string, password: string) { _store.set(account, password); },
  async delete(account: string) { _store.delete(account); },
  async isAvailable() { return true; },
});
const credentials = await import("${credentialsUrl}");
const bundle = {
  client_secret: "secret",
  access_token: "atok",
  refresh_token: "rtok",
  expires_at: 9999999999,
  scopes: "task project",
};
await credentials.addAccount("alice@team", bundle, {
  client_id: "cid",
  authorize_url: "https://example/authorize",
  redirect_uri: "https://example/cb",
});
const got = credentials.getAccountTokenBundle("alice@team");
const meta = credentials.getAccountMetadata("alice@team");
const accounts = credentials.getAccounts();
const def = credentials.getDefaultAccount();
console.log(JSON.stringify({ got, meta, accounts, def }));
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.got.access_token, "atok")
    assertEquals(result.got.refresh_token, "rtok")
    assertEquals(result.got.expires_at, 9999999999)
    assertEquals(result.meta.client_id, "cid")
    assertEquals(result.accounts, ["alice@team"])
    assertEquals(result.def, "alice@team")
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test("removeAccount reassigns default to next account", async () => {
  const tempDir = await Deno.makeTempDir()
  try {
    const code = `
import { _setBackend } from "${keyringUrl}";
const _store = new Map<string, string>();
_setBackend({
  async get(a: string) { return _store.get(a) ?? null; },
  async set(a: string, p: string) { _store.set(a, p); },
  async delete(a: string) { _store.delete(a); },
  async isAvailable() { return true; },
});
const credentials = await import("${credentialsUrl}");
const bundle = (token: string) => ({
  client_secret: "s", access_token: token, refresh_token: "r",
  expires_at: 9999999999, scopes: "",
});
const meta = { client_id: "c", authorize_url: "https://e/a", redirect_uri: "https://e/cb" };
await credentials.addAccount("alpha", bundle("a"), meta);
await credentials.addAccount("beta", bundle("b"), meta);
const before = credentials.getDefaultAccount();
await credentials.removeAccount("alpha");
const after = credentials.getDefaultAccount();
console.log(JSON.stringify({ before, after, accounts: credentials.getAccounts() }));
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.before, "alpha")
    assertEquals(result.after, "beta")
    assertEquals(result.accounts, ["beta"])
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test("deriveAccountSlug - prefers email@teamSlug", async () => {
  const tempDir = await Deno.makeTempDir()
  try {
    const code = `
import { _setBackend } from "${keyringUrl}";
_setBackend({
  async get(_a: string) { return null; },
  async set(_a: string, _p: string) {},
  async delete(_a: string) {},
  async isAvailable() { return true; },
});
const { deriveAccountSlug } = await import("${credentialsUrl}");
console.log(JSON.stringify({
  emailTeam: deriveAccountSlug({ email: "a@b.com", team: { url_slug: "acme" } }),
  workspaceSlug: deriveAccountSlug({ email: "a@b.com", workspace: { slug: "wkz" } }),
  emailOnly: deriveAccountSlug({ email: "a@b.com" }),
  idOnly: deriveAccountSlug({ id: "user_42" }),
}));
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.emailTeam, "a@b.com@acme")
    assertEquals(result.workspaceSlug, "a@b.com@wkz")
    assertEquals(result.emailOnly, "a@b.com")
    assertEquals(result.idOnly, "user_42")
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})
