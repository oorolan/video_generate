import { NextResponse } from "next/server";
import { TtsProviderSchema, findCuratedVoice } from "@video-gen/shared";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

function toEdgeRate(speed?: number): string | undefined {
  if (typeof speed !== "number" || Math.abs(speed - 1) < 0.02) return undefined;
  const pct = Math.round((speed - 1) * 100);
  const clamped = Math.max(-40, Math.min(50, pct));
  return `${clamped >= 0 ? "+" : ""}${clamped}%`;
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    provider?: string;
    voiceId?: string;
    text?: string;
    speed?: number;
    stability?: number;
    style?: number;
  };

  const provider = TtsProviderSchema.catch("edge_tts").parse(body.provider || "edge_tts");
  const voice = findCuratedVoice(body.voiceId || "", provider);
  const sampleText = (body.text || voice.sampleText).slice(0, 220);

  try {
    if (provider === "openai") {
      const keys = await getUserResolvedKeys(supabase, user.id);
      if (!keys.openaiApiKey) {
        return NextResponse.json(
          { error: "Configura tu OpenAI API Key en Claves API para preescuchar voces OpenAI." },
          { status: 400 },
        );
      }
      const speed = typeof body.speed === "number" ? Math.max(0.75, Math.min(1.5, body.speed)) : 1;
      const res = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${keys.openaiApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: voice.id,
          input: sampleText,
          speed,
          format: "mp3",
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        throw new Error(`OpenAI TTS (${res.status}): ${await res.text()}`);
      }
      const audioBuffer = Buffer.from(await res.arrayBuffer());
      return new NextResponse(audioBuffer, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
      });
    }

    if (provider === "elevenlabs") {
      const keys = await getUserResolvedKeys(supabase, user.id);
      if (!keys.elevenlabsApiKey) {
        return NextResponse.json(
          { error: "Configura tu ElevenLabs API Key en Claves API para preescuchar estas voces." },
          { status: 400 },
        );
      }
      const voiceSettings: Record<string, number> = {
        stability: typeof body.stability === "number" ? Math.max(0, Math.min(1, body.stability)) : 0.5,
        similarity_boost: 0.75,
        style: typeof body.style === "number" ? Math.max(0, Math.min(1, body.style)) : 0.35,
      };
      if (typeof body.speed === "number") {
        voiceSettings.speed = Math.max(0.7, Math.min(1.2, body.speed));
      }

      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice.id}`, {
        method: "POST",
        headers: {
          "xi-api-key": keys.elevenlabsApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: sampleText,
          model_id: "eleven_multilingual_v2",
          voice_settings: voiceSettings,
        }),
        signal: AbortSignal.timeout(18_000),
      });
      if (!res.ok) {
        throw new Error(`ElevenLabs (${res.status}): ${await res.text()}`);
      }
      const audioBuffer = Buffer.from(await res.arrayBuffer());
      return new NextResponse(audioBuffer, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
      });
    }

    // Default: Edge-TTS (free)
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice.id, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const rate = toEdgeRate(body.speed);
    const { audioStream } = tts.toStream(sampleText, rate ? { rate } : undefined);

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on("data", (chunk: Buffer) => chunks.push(chunk));
      audioStream.on("error", reject);
      audioStream.on("end", () => resolve());
    });

    const audioBuffer = Buffer.concat(chunks);
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Error generando muestra de voz: ${(err as Error).message}` },
      { status: 500 },
    );
  }
}
