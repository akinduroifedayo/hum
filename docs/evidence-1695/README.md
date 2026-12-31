# The screen before and after #1695

Invented data only. It shows that today's web panel says the same on the base (`e08094a`) and on this branch.

1. Start the stub AI: `node docs/evidence-1695/stub.mjs`. It listens on this machine alone and always picks the shared part.
2. In a checkout of each version run `node .agents/skills/verify-hum/scripts/hum-verify.mjs start --evidence <new folder> --web-port 586N --server-port 486N --pg-port 5486N`, with `HUM_AI_CONFIG` set to `ai.json` here and `HUM_AI_SECRET_KEY` to `node -p 'Buffer.alloc(32,7).toString("base64")'`. Wait for `HUM_VERIFY_READY`.
3. In each checkout run `node docs/evidence-1695/scene.mjs http://127.0.0.1:586N 5486N <output folder>`.
4. Compare: `diff <base output>/answers.json <branch output>/answers.json` prints nothing. It holds the panel's words, the list and the summary answer for one match, two matches and AI off.
