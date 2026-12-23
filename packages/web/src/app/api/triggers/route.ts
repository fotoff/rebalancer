import { NextRequest, NextResponse } from "next/server";
import { triggers } from "@/lib/db";
import { checkRateLimit, verifyApiKey } from "@/lib/api-security";
import {
  apiError,
  badRequest,
  isValidAddress,
  isValidTxHash,
  normalizeAddress,
  notFound,
  parseAddress,
  unauthorized,
} from "@/lib/api-utils";
import { recordCheck } from "@/lib/automation";
import { log } from "@/lib/logger";
import {
  createTriggerTypedData,
  triggerActionTypedData,
  type TriggerActionName,
} from "@/lib/trigger-auth";
import { checkSignature, parseAuth } from "@/lib/trigger-verify";

async function readBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const rl = checkRateLimit(request, 60);
  if (rl) return rl;

  const { searchParams } = new URL(request.url);

  // Bot-only listings; these include owners' signatures.
  if (searchParams.get("autoEnabled") === "true" || searchParams.get("pending") === "true") {
    if (!verifyApiKey(request)) return unauthorized("API key required");
    recordCheck(request.headers);
    return NextResponse.json(
      searchParams.get("pending") === "true" ? triggers.getPending() : triggers.getAutoEnabled()
    );
  }

  const address = searchParams.get("address");
  if (!address) return badRequest("Missing address");
  const addr = parseAddress(address);
  if (!addr) return badRequest("Invalid address format");
  return NextResponse.json(triggers.getByUser(addr, searchParams.get("pairId") ?? undefined));
}

/** Create a trigger. Requires the owner's EIP-712 signature over every field. */
export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 20);
  if (rl) return rl;

  const body = await readBody(request);
  if (!body) return badRequest("Invalid JSON");
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");

  const auth = parseAuth(body.auth);
  if (!auth) return unauthorized("Wallet signature required — reload the page");

  const userAddress = str("userAddress");
  const fromToken = str("fromToken");
  const toToken = str("toToken");
  const priceToken = str("priceToken");
  if (!isValidAddress(userAddress)) return badRequest("Invalid userAddress");
  if (!isValidAddress(fromToken)) return badRequest("Invalid fromToken address");
  if (!isValidAddress(toToken)) return badRequest("Invalid toToken address");
  const from = normalizeAddress(fromToken);
  const to = normalizeAddress(toToken);
  if (from === to) return badRequest("Tokens must differ");

  const direction = str("direction");
  if (!["1to2", "2to1"].includes(direction)) return badRequest("Invalid direction");
  const metric = str("metric");
  if (!["price", "ratio"].includes(metric)) return badRequest("Invalid metric");
  const type = str("type");
  if (!["gte", "lte", "eq"].includes(type)) return badRequest("Invalid type");
  if (metric === "price" && ![from, to].includes(normalizeAddress(priceToken))) {
    return badRequest("priceToken must be one of the pair's tokens");
  }

  const { value, amount } = body;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return badRequest("value must be a positive number");
  }
  const amountMode = str("amountMode");
  if (!["percent", "tokens"].includes(amountMode)) return badRequest("Invalid amountMode");
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > 1e15) {
    return badRequest("amount must be a positive number");
  }
  if (amountMode === "percent" && amount > 100) return badRequest("percent amount cannot exceed 100");

  const fields = {
    userAddress: normalizeAddress(userAddress),
    fromToken: from,
    toToken: to,
    direction,
    metric,
    priceToken: metric === "price" ? normalizeAddress(priceToken) : undefined,
    type,
    value,
    amountMode,
    amount,
  };
  const err = await checkSignature(fields.userAddress, auth, createTriggerTypedData({ ...fields, ...auth }));
  if (err) return unauthorized(err);

  const trigger = triggers.create({
    ...fields,
    id: crypto.randomUUID(),
    // Derived here, not taken from the client.
    pairId: [from, to].sort().join("-"),
    autoEnabled: true,
    auth,
  });
  log.info("triggers", "Trigger created", { id: trigger.id, user: trigger.userAddress });
  return NextResponse.json(trigger);
}

/** Bot actions (API key): claim before broadcasting, finish with the outcome. */
function botPatch(id: string, body: Record<string, unknown>) {
  if (body.claim === true) {
    if (typeof body.txHash !== "string" || !isValidTxHash(body.txHash)) return badRequest("Invalid txHash");
    return triggers.claim(id, body.txHash)
      ? NextResponse.json({ ok: true })
      : apiError("VALIDATION_ERROR", "Trigger is not active", 409);
  }
  if (body.finish === true) {
    if (body.status !== "triggered" && body.status !== "disabled") return badRequest("Invalid status");
    const note = typeof body.autoTaskId === "string" ? body.autoTaskId : null;
    return triggers.finish(id, body.status, note)
      ? NextResponse.json({ ok: true })
      : apiError("VALIDATION_ERROR", "Trigger is not executing", 409);
  }
  return badRequest("Unknown bot action");
}

/** Owner turns a trigger on or off (signed), or the bot reports progress. */
export async function PATCH(request: NextRequest) {
  const isBot = verifyApiKey(request);
  if (!isBot) {
    const rl = checkRateLimit(request, 20);
    if (rl) return rl;
  }
  const body = await readBody(request);
  if (!body || typeof body.id !== "string") return badRequest("Missing id");
  if (isBot) return botPatch(body.id, body);
  return ownerAction(body, ["enable", "disable"]);
}

export async function DELETE(request: NextRequest) {
  const rl = checkRateLimit(request, 20);
  if (rl) return rl;
  const body = await readBody(request);
  if (!body || typeof body.id !== "string") return badRequest("Missing id");
  return ownerAction(body, ["delete"]);
}

async function ownerAction(body: Record<string, unknown>, allowed: TriggerActionName[]) {
  const id = body.id as string;
  const action = body.action as TriggerActionName;
  if (!allowed.includes(action)) return badRequest("Invalid action");
  const auth = parseAuth(body.auth);
  if (!auth) return unauthorized("Wallet signature required — reload the page");

  const existing = triggers.getById(id);
  if (!existing) return notFound("Trigger not found");
  const owner = existing.user_address;
  const err = await checkSignature(
    owner,
    auth,
    triggerActionTypedData({ userAddress: owner, action, triggerId: id, ...auth })
  );
  if (err) return unauthorized(err);

  // Mid-trade the row is the only record of the transaction in flight.
  if (triggers.isExecuting(id)) {
    return apiError("VALIDATION_ERROR", "This trigger is executing right now — try again in a few minutes", 409);
  }
  if (action === "enable" && !existing.auth_sig) {
    return apiError("VALIDATION_ERROR", "This trigger predates wallet signatures — delete it and add it again", 409);
  }
  if (action === "delete") triggers.delete(id);
  else triggers.setEnabled(id, action === "enable");
  log.info("triggers", `Trigger ${action}`, { id, user: owner });
  return NextResponse.json({ ok: true });
}
