import React from "react";
import { Composition, registerRoot } from "remotion";
import { AlexRunScene } from "./AlexRunScene.js";
import { RigDebug } from "./RigDebug.js";
import { PROTO_FPS, PROTO_FRAMES, PROTO_H, PROTO_W } from "./timeline.js";

export const PROTOTYPE_COMPOSITION_ID = "AlexRunPrototype";

const Silent: React.FC = () => <AlexRunScene withAudio={false} />;
const WithAudio: React.FC = () => <AlexRunScene withAudio />;

const common = { durationInFrames: PROTO_FRAMES, fps: PROTO_FPS, width: PROTO_W, height: PROTO_H } as const;

const Root: React.FC = () => (
  <>
    <Composition id="AlexRunPrototype" component={WithAudio} {...common} />
    <Composition id="AlexRunSilent" component={Silent} {...common} />
    <Composition id="RigDebug" component={RigDebug} {...common} />
  </>
);

registerRoot(Root);
