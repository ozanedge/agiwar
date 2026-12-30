// This edition runs only the game's local order interpreter.
export const bedrockEnabled = () => false;
export async function askJSON(..._args: unknown[]): Promise<any> { throw new Error("Local mode"); }
