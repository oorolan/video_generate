import { NextResponse } from "next/server";
import { findCuratedVoice } from "@video-gen/shared";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    voiceId?: string;
    text?: string;
  };

  const voice = findCuratedVoice(body.voiceId || "es-MX-DaliaNeural");
  const sampleText = (body.text || voice.sampleText).slice(0, 180);

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice.id, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(sampleText);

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
