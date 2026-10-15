export async function requestLlmInsight(_prompt: string): Promise<string | null> {
  if (!process.env.LLM_API_KEY) return null;
  // O adaptador do provedor será conectado aqui quando uma integração for aprovada.
  return null;
}
