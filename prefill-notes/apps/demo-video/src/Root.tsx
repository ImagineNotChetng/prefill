import { Composition } from "remotion";
import { DURATION, FPS, NotesDemo } from "./NotesDemo";
import { H, W } from "./scenes";

export function RemotionRoot() {
  return <Composition id="NotesDemo" component={NotesDemo} durationInFrames={DURATION} fps={FPS} width={W} height={H} />;
}
