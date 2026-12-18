import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

test("comment recording waits for rewind before replaying a finished clip", async () => {
  const path = new URL("../src/comments/Thread.tsx", import.meta.url);
  const source = ts.createSourceFile(
    path.pathname,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const component = source.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) && node.name?.text === "CommentRecording",
  );
  assert.ok(component);
  const js = ts.transpileModule(component.getText(), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const calls: (string | number)[] = [];
  const rewind = Promise.withResolvers<void>();
  const player = {
    seekTo(seconds: number) {
      calls.push(seconds);
      return rewind.promise;
    },
    play() {
      calls.push("play");
    },
  };
  const render = new Function(
    "React",
    "TextButton",
    "workOrderCopy",
    "useAudioPlayer",
    "useAudioPlayerStatus",
    `${js}\nreturn CommentRecording({ source: { uri: "clip" } });`,
  );
  const button: { onPress: () => Promise<void> } = render(
    { createElement: (_type: unknown, props: unknown) => props },
    "TextButton",
    { playVoiceNote: () => "Play" },
    () => player,
    () => ({
      playing: false,
      currentTime: 2.5,
      duration: 2.5,
      didJustFinish: false,
    }),
  );

  const replay = button.onPress();
  assert.deepEqual(calls, [0]);
  rewind.resolve();
  await replay;
  assert.deepEqual(calls, [0, "play"]);
});
