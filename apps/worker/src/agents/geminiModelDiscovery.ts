const modelDiscoveryCache = new Map<string, { models: string[]; expires: number }>();

export async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  const cached = modelDiscoveryCache.get(apiKey);
  if (cached && cached.expires > Date.now()) return cached.models;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=1000`,
    );
    if (!res.ok) return cached?.models ?? [];
    const json = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const models = (json.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m) => (m.name ?? "").replace(/^models\//, "").trim())
      .filter(Boolean);
    const unique = Array.from(new Set(models));
    modelDiscoveryCache.set(apiKey, { models: unique, expires: Date.now() + 30 * 60 * 1000 });
    return unique;
  } catch {
    return cached?.models ?? [];
  }
}
