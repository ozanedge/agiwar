import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

// The game identity can invoke only this gate. It has no Bedrock or ledger permissions.
export const bedrockEnabled = () => process.env.BEDROCK_ENABLED === "on";
let client: LambdaClient | undefined;
let nextAttempt = 0;

export async function askJSON(instructions: string, input: string, maxTokens: number) {
  if (!bedrockEnabled() || Date.now() < nextAttempt) throw Error("Local decisions active");
  // Shed bursts before they reach AWS. Only the durable gate authorizes paid calls.
  nextAttempt = Date.now() + 5000;
  client ??= new LambdaClient({ region: "us-west-2", maxAttempts: 1 });
  const response = await client.send(new InvokeCommand({
    FunctionName: "agiwar-bedrock",
    InvocationType: "RequestResponse",
    Payload: Buffer.from(JSON.stringify({ instructions, input, maxTokens })),
  }), { abortSignal: AbortSignal.timeout(13_000) });
  if (response.FunctionError || !response.Payload) throw Error("Gateway unavailable");
  const { text } = JSON.parse(new TextDecoder().decode(response.Payload));
  if (typeof text !== "string") throw Error("No Bedrock response");
  const result = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, ""));
  if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("Expected a JSON object");
  return result as Record<string, unknown>;
}
