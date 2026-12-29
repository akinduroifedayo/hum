# Hum landing site

The public Hum page: plain HTML, CSS and JavaScript, in English, with no build step and no dependencies. It is hosted apart from the Hum app and shares no code with it.

## Preview

Open `index.html` in a browser, or serve this folder:

```sh
python3 -m http.server 4180 --directory brand/site
```

Then visit <http://localhost:4180>. Python's server doesn't answer byte-range requests, so the films may not play in Safari. The real host must support them.

## Turn on sign-up

Set `SIGNUP_URL` at the top of `site.js` to the full `https://` sign-up address. The trial buttons switch from "Free trial info" to "Start free trial" and open that address. The `#trial` link goes there too.

While it is empty, or isn't `https://`, they open the invitation page at `#trial`. That page collects nothing. Its words are in the `#signup` section of `index.html`.

## Files

| File | Holds |
| --- | --- |
| `index.html` | Page structure and homepage copy |
| `content.js` | Media paths, screenshot crops, and the tour, guide, FAQ and Hum AI copy |
| `site.js` | Behavior, and the one hash router |
| `styles.css` | Styles. Later rules override earlier ones, so keep their order |
| `assets/` | Images, films, the favicon and the Geist font |
| `NOTICES.txt` | Lucide and Geist licenses. Publish it with the site |

Links people may have saved: `#tour/<screen>`, `#features`, `#feature/<guide>`, `#trial`, and the homepage sections, such as `#work` and `#pm`. Keep them working when you rename things.

Biome skips `brand/`, so `pnpm lint` doesn't check this folder. Use sample data only in new screenshots.

Publishing needs Ife's approval (`specs/hum-brand-and-landing.md`).
