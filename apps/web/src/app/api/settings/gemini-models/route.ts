import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  allowSharedServerApiKeys,
  fetchUserApiKeysRow,
  safeDecrypt,
} from "@/lib/userApiKeys";

const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

function rankModelName(name: string): number {
  const lower = name.toLowerCase();
  let score = 0;
  if (lower.includes("pro")) score += 100;
  if (lower.includes("flash")) score += 50;
  if (lower.includes("lite")) score -= 10;
  // Prefer newer version numbers (e.g. 2.5 > 2.0, 3.1 > 3.0)
  const versionMatch = lower.match(/(\d+(?:\.\d+)?)/);
  if (versionMatch) score += Math.round(parseFloat(versionMatch[1]) * 10);
  // Prefer non-preview? preview is fine; stable slightly preferred
  if (lower.includes("preview")) score -= 2;
  if (lower.includes("latest")) score += 1;
  return score;
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { apiKey?: string };
  let apiKey = body.apiKey?.trim() || "";

  if (!apiKey) {
    try {
      const { row } = await fetchUserApiKeysRow(supabase, user.id);
      apiKey = safeDecrypt(row?.encrypted_gemini_api_key);
    } catch {
      apiKey = "";
    }
  }

  if (!apiKey && allowSharedServerApiKeys()) {
    apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  }

  if (!apiKey) {
    return NextResponse.json(
      { error: "Falta tu Gemini API Key. Configúrala en /settings primero." },
      { status: 400 },
    );
  }

  try {
    const res = await fetch(`${GEMINI_MODELS_URL}?key=${encodeURIComponent(apiKey)}&pageSize=1000`, {
      method: "GET",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json(
        { error: `No se pudieron listar los modelos (${res.status}). ${text.slice(0, 200)}` },
        { status: 502 },
      );
    }
    const json = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const models = (json.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m) => (m.name ?? "").replace(/^models\//, "").trim())
      .filter(Boolean);

    const unique = Array.from(new Set(models)).sort((a, b) => rankModelName(b) - rankModelName(a));

    const bestModel = unique.length > 0 ? unique[0] : "";

    return NextResponse.json({ models: unique, bestModel });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
