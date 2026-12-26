# Evidence for #1464, part 3: after main's key API and proposal queue

- Server and web app: `d747ebe00b4d4b3c90510bf60d693534a1bc8323`
- Viewport: 1280 x 800 at scale 2. All data is invented.

| File | What it shows |
| --- | --- |
| `11-kept-proposal.png` | Priya Nair has an integration's proposal open while it is rejected elsewhere. It leaves the queue and stays open, still marked Integration |
| `compat-readback-2.json` | A decided proposal's entry, with and without `x-hum-audit-sources`. The field that names an integration now says so as `program`. Every other shape in `compat-readback.json` is unchanged |

No password, token or whole key is here. The picture shows the last characters of a throwaway key, as Hum's own screen does.
