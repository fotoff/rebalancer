/** Server-side checks for signed trigger changes. */
import { createPublicClient, http, type TypedDataDefinition } from "viem";
import { base } from "viem/chains";
import { triggers } from "./db";
import { log } from "./logger";
import { MAX_AGE_SEC, type Auth } from "./trigger-auth";

const client = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || "https://mainnet.base.org", { timeout: 15_000 }),
});

export function parseAuth(raw: unknown): Auth | null {
  const a = raw as Partial<Auth> | undefined;
  if (!a || typeof a !== "object") return null;
  if (typeof a.nonce !== "string" || !/^[0-9a-f-]{36}$/i.test(a.nonce)) return null;
  if (typeof a.issuedAt !== "number" || !Number.isInteger(a.issuedAt)) return null;
  // Smart-account signatures can be long, but not unbounded.
  if (typeof a.signature !== "string" || !/^0x[0-9a-fA-F]{2,20000}$/.test(a.signature)) return null;
  return { nonce: a.nonce, issuedAt: a.issuedAt, signature: a.signature };
}

/** Returns an error message, or null when the owner really signed this. */
export async function checkSignature(
  owner: string,
  auth: Auth,
  typedData: unknown
): Promise<string | null> {
  const age = Math.floor(Date.now() / 1000) - auth.issuedAt;
  if (age > MAX_AGE_SEC || age < -60) return "Signature expired — sign again";
  let ok = false;
  try {
    // Covers plain wallets and smart accounts (EIP-1271 / ERC-6492).
    ok = await client.verifyTypedData({
      address: owner as `0x${string}`,
      signature: auth.signature,
      ...(typedData as TypedDataDefinition),
    } as Parameters<typeof client.verifyTypedData>[0]);
  } catch (e) {
    log.warn("trigger-auth", "Signature check failed", { error: (e as Error).name });
    return "Could not verify the signature — try again";
  }
  if (!ok) return "Signature does not match the vault owner";
  // Last, so a bad signature cannot burn someone's nonce.
  return triggers.useNonce(auth.nonce) ? null : "Signature already used — sign again";
}
