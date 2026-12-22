"use client";

import { useMemo } from "react";
import { Player } from "@remotion/player";
import { ShortVideoComposition } from "@video-gen/remotion";
import { toBrowserLocalMediaUrl, type RemotionVideoProps } from "@video-gen/shared";

export function RemotionPreview({ props }: { props: RemotionVideoProps }) {
  const width = props.width || 1080;
  const height = props.height || 1920;
  const isWide = width > height;
  const isSquare = width === height;
  const aspectRatio = isWide ? "16 / 9" : isSquare ? "1 / 1" : "9 / 16";

  const resolvedProps = useMemo<RemotionVideoProps>(() => {
    return {
      ...props,
      audioUrl: toBrowserLocalMediaUrl(props.audioUrl),
      musicUrl: toBrowserLocalMediaUrl(props.musicUrl),
      backgroundLoopUrl: toBrowserLocalMediaUrl(props.backgroundLoopUrl),
      brandLogo: props.brandLogo
        ? {
            ...props.brandLogo,
            localUri: toBrowserLocalMediaUrl(props.brandLogo.localUri) || props.brandLogo.localUri,
          }
        : undefined,
      scenes: (props.scenes ?? []).map((s) => ({
        ...s,
        assetUrl: toBrowserLocalMediaUrl(s.assetUrl) || s.assetUrl,
        pipCard: s.pipCard
          ? {
              ...s.pipCard,
              mediaUrl: s.pipCard.mediaUrl ? toBrowserLocalMediaUrl(s.pipCard.mediaUrl) : undefined,
            }
          : undefined,
      })),
    };
  }, [props]);

  return (
    <div
      className={`mx-auto w-full overflow-hidden rounded-2xl border border-gray-200 bg-zinc-950 shadow-lg ${
        isWide ? "max-w-[540px]" : isSquare ? "max-w-[360px]" : "max-w-[290px]"
      }`}
    >
      <Player
        component={ShortVideoComposition}
        inputProps={resolvedProps}
        durationInFrames={Math.max(30, resolvedProps.durationInFrames || 300)}
        compositionWidth={width}
        compositionHeight={height}
        fps={resolvedProps.fps || 30}
        controls
        style={{
          width: "100%",
          aspectRatio,
        }}
      />
    </div>
  );
}
