import { assertEquals } from "@std/assert"
import { fromFileUrl } from "@std/path"

// `getResolvedAccessToken` triggers a refresh when the cached bundle is
// expired. We isolate the test in a subprocess (the credentials module
// uses top-level await) and stub `fetch` for the OAuth endpoint.

const credentialsUrl = new URL("../../src/credentials.ts", import.meta.url)
const keyringUrl = new URL("../../src/keyring/index.ts", import.meta.url)
const apiUrl = new URL("../../src/utils/api.ts", import.meta.url)
const denoJsonPath = fromFileUrl(new URL("../../deno.json", import.meta.url))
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

Deno.test("getResolvedAccessToken returns cached token when not expired", async () => {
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
const futureExpires = Math.floor(Date.now() / 1000) + 3600;
await credentials.addAccount("alice", {
  client_secret: "s", access_token: "fresh-tok", refresh_token: "r",
  expires_at: futureExpires, scopes: "",
}, { client_id: "c", authorize_url: "https://e/a", redirect_uri: "https://e/cb" });

let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (..._args: unknown[]) => {
  calls += 1;
  return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
};

const { getResolvedAccessToken } = await import("${apiUrl}");
const token = await getResolvedAccessToken("alice");
console.log(JSON.stringify({ token, fetchCalls: calls }));

globalThis.fetch = realFetch;
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.token, "fresh-tok")
    assertEquals(result.fetchCalls, 0)
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test("getResolvedAccessToken refreshes and persists when expired", async () => {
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
const pastExpires = Math.floor(Date.now() / 1000) - 10;
await credentials.addAccount("alice", {
  client_secret: "s", access_token: "stale-tok", refresh_token: "rtok",
  expires_at: pastExpires, scopes: "",
}, { client_id: "cid", authorize_url: "https://e/a", redirect_uri: "https://e/cb" });

let lastBody: any = null;
let lastAuth = "";
const realFetch = globalThis.fetch;
globalThis.fetch = async (input: any, init: any) => {
  lastBody = init?.body ? JSON.parse(init.body) : null;
  lastAuth = init?.headers?.["Authorization"] ?? "";
  return new Response(JSON.stringify({
    access_token: "new-tok",
    token_type: "Bearer",
    refresh_token: "new-rtok",
    expires_in: 3600,
    scope: "task project",
  }), { status: 200, headers: { "content-type": "application/json" } });
};

const { getResolvedAccessToken } = await import("${apiUrl}");
const token = await getResolvedAccessToken("alice");

const persisted = credentials.getAccountTokenBundle("alice");
console.log(JSON.stringify({
  token,
  persistedAccess: persisted?.access_token,
  persistedRefresh: persisted?.refresh_token,
  bodyGrant: lastBody?.grant_type,
  bodyRefresh: lastBody?.refresh_token,
  authPrefix: lastAuth.startsWith("Basic "),
}));

globalThis.fetch = realFetch;
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.token, "new-tok")
    assertEquals(result.persistedAccess, "new-tok")
    assertEquals(result.persistedRefresh, "new-rtok")
    assertEquals(result.bodyGrant, "refresh_token")
    assertEquals(result.bodyRefresh, "rtok")
    assertEquals(result.authPrefix, true)
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test("getResolvedAccessToken honors NIFTY_ACCESS_TOKEN escape hatch", async () => {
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
Deno.env.set("NIFTY_ACCESS_TOKEN", "env-token");
await import("${credentialsUrl}");
const { getResolvedAccessToken } = await import("${apiUrl}");
const token = await getResolvedAccessToken();
console.log(JSON.stringify({ token }));
`
    const { stdout, stderr, success } = await runSubprocess(tempDir, code)
    if (!success) {
      throw new Error(`subprocess failed:\nstdout=${stdout}\nstderr=${stderr}`)
    }
    const result = JSON.parse(stdout)
    assertEquals(result.token, "env-token")
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})
