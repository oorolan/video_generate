"use client";

import { Player } from "@remotion/player";
import { ShortVideoComposition } from "@video-gen/remotion";
import type { RemotionVideoProps } from "@video-gen/shared";

export function RemotionPreview({ props }: { props: RemotionVideoProps }) {
  return (
    <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-xl">
      <Player
        component={ShortVideoComposition}
        inputProps={props}
        durationInFrames={Math.max(30, props.durationInFrames || 300)}
        compositionWidth={props.width || 1080}
        compositionHeight={props.height || 1920}
        fps={props.fps || 30}
        controls
        style={{
          width: "100%",
          aspectRatio: "9 / 16",
        }}
      />
    </div>
  );
}
