# Tabrega

A free, open source, self-hosted web app for playing, practicing and collecting guitar tabs and scores.

> **Status:** early development. The first version works, but expect rough edges and breaking changes.

> **AI disclaimer:** Tabrega is developed heavily with AI tools, including its design, code and documentation. Review it yourself before relying on it.

## What it does

- **Player:** tab and standard notation, speed control, looping, metronome, count-in, and mute/solo per track
- **Speed trainer:** repeats a passage and speeds up as you go
- **Jam:** improvise over blues, rock, metal and jazz backing tracks, or build your own. A large neck shows the scale, the current chord and where the next one is close
- **Library:** upload songs and keep them as plain files on your own server, with search, favorites and setlists
- **Linked collections:** paste a link to a song or a collection hosted elsewhere, then play it or save a copy
- **Keyboard:** find, open and practice songs without the mouse. Press `?` for the keys
- **Themes:** Songbook, Gruvbox, Catppuccin, Nord and Solarized, each light and dark
- **Editor:** click the tab and type frets, or edit the song as text. Both views stay in step, and you can play from any beat

## Quick start

You need [Podman](https://podman.io).

```sh
git clone https://github.com/ozencb/tabrega.git
cd tabrega
podman build --format docker -t tabrega .
mkdir -p data
podman run -d --name tabrega --userns=keep-id:uid=1000,gid=1000 \
  -v ./data:/data:Z -p 127.0.0.1:3000:3000 tabrega
```

Then open <http://localhost:3000>. To start Tabrega at boot on Linux, use [deploy/tabrega.container](deploy/tabrega.container).

To run it without a container, use Node 22.18 or later: `npm ci && npm run build && npm start`. On some systems, `npm ci` also needs Python and a C++ compiler for the database library. The first build downloads 40 MB of instrument sounds.

### Settings

Pass these to `podman run` with `-e NAME=value`.

| Setting | Default | Meaning |
|---|---|---|
| `PUBLIC_ORIGIN` | none | The address you open Tabrega at, such as `https://tabs.example.com`. Needed for any domain name. `localhost`, IP addresses and local names such as `nas.local` work without it. |
| `ALLOW_PRIVATE_SOURCES` | `false` | Set to `true` to link songs from your own network. |
| `DATA_DIR` | `/data` in the container, `./data` outside | Where songs and the database are kept. |
| `PORT` | `3000` | The port to listen on. |

### Security

**There are no user accounts.** Anyone who can reach Tabrega can change and delete its songs, so by default only your own computer can connect. To use it from other devices, put it behind a proxy that requires a login, or on a private network such as a VPN.

Use HTTPS when you open it from another device. Over plain HTTP, browsers turn off the audio feature that keeps playback steady, so sound can stutter.

## Songs and exercises to start with

This repository has two small collections. In Tabrega, choose **Add > Link a collection or file** and paste one of these:

- **Songs:** `https://github.com/ozencb/tabrega/blob/main/collections/songs/collection.json`
  Nine melodies in the public domain, from "Twinkle, Twinkle, Little Star" to the opening of "Für Elise". Some have several parts, so you can mute one and play it yourself.
- **Exercises:** `https://github.com/ozencb/tabrega/blob/main/collections/exercises/collection.json`
  Eleven exercises for guitar, bass and drums, including scales, picking, chords and a twelve-bar blues. They work well with the speed trainer.

The arrangements and exercises are free to use for anything ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)).

## Your songs

Songs are plain files in `data/library`. You can add, edit, move or delete them there yourself, then choose **Rescan** in the menu next to "My library". The folder can also be a git repository.

`data/app.db` holds favorites, setlists, linked sources and practice settings. To back up everything, stop Tabrega and copy the `data` folder. If you lose `app.db`, your songs are still there.

### Song format

Tabrega's native format is [alphaTex](https://alphatab.net/docs/alphatex/introduction) (`.atex`), a readable text format that works well in git:

```
\title "Ode to Joy"
\artist "Ludwig van Beethoven"
\tempo 108
\track "Lead"
\tuning (E4 B3 G3 D3 A2 E2)

0.1.4 0.1.4 1.1.4 3.1.4 | 3.1.4 1.1.4 0.1.4 3.2.4 |
```

Each note is `fret.string.duration`. MusicXML files (`.musicxml`) play too, but can't be edited. Guitar Pro files are not supported yet.

## Share a collection

A collection is a folder of song files with a `collection.json` index, hosted anywhere that serves static files.

```sh
npm ci
npm run make-index -- path/to/songs --name "My tabs"
```

Push the folder to a public GitHub repository, and anyone can add it with **Add > Link a collection or file**. Run the command again when songs change. It keeps any `tags` and `license` you add to the index by hand.

## Copyright

Tabrega does not include or provide copyrighted tabs. You are responsible for having the rights to the songs you host, link or share.

## Contributing

Read [AGENTS.md](AGENTS.md) for project rules and the commit message convention. They apply to people and AI agents alike.

## License

[MIT](LICENSE). Scores are rendered by [alphaTab](https://github.com/CoderLine/alphaTab), which is licensed under MPL-2.0. Jams use the MuseScore General sounds, which have an [MIT license](web/public/jam-sounds/LICENSE.md).
