// Server-only Responses API client. Matchmaking and simulation never await model calls.
export const model = process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini";
export const hasKey = () => Boolean(process.env.OPENAI_API_KEY?.trim());

// Bound paid calls across all rooms, including repeated executive orders.
const rpm = Number(process.env.OPENAI_MAX_RPM ?? 20);
const calls: number[] = [];

export async function askJSON(instructions: string, input: string, maxTokens: number) {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw Error("OpenAI is not configured");
  const now = Date.now();
  while (calls.length && calls[0] <= now - 60_000) calls.shift();
  if (!Number.isSafeInteger(rpm) || calls.length >= rpm) throw Error("OpenAI request limit reached");
  calls.push(now);

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
    body: JSON.stringify({
      model, instructions, input, max_output_tokens: maxTokens,
      text: { format: { type: "json_object" } }, store: false,
    }),
  });
  // Never log credentials, error bodies, player orders or raw model output.
  if (!response.ok) throw Error("OpenAI HTTP " + response.status);
  const data = await response.json() as {
    status: string;
    output: { type: string; content?: {type: string; text?: string}[] }[];
  };
  const text = data.output?.find(item => item.type === "message")
    ?.content?.find(part => part.type === "output_text")?.text;
  if (data.status !== "completed" || !text) throw Error("No complete model response");
  const result = JSON.parse(text);
  if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("Expected a JSON object");
  return result as Record<string, unknown>;
}
