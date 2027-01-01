# Tabrega

A free, open source, self-hosted guitar tab player and library. Open Guitar Pro, MusicXML, alphaTex and text tabs in the browser, practice with them, and keep them on your own server.

**[Try the demo](https://tabrega.ozenc.dev)**. Your changes stay in your browser tab.

> **Status:** early development. The first version works, but expect rough edges and breaking changes.

> **AI disclaimer:** Tabrega is developed heavily with AI tools, including its design, code and documentation. Review it yourself before relying on it.

![The player, showing Für Elise as notation and tab](docs/images/player.png)

| Jam | Library | Editor | Chord finder |
|---|---|---|---|
| ![A blues jam with the scale on a guitar neck](docs/images/jam.png) | ![The song library](docs/images/library.png) | ![Editing a song on the tab](docs/images/editor.png) | ![Shapes for a chord, on a neck and as small diagrams](docs/images/tools.png) |

On a phone:

| Player | Jam | Library | Editor | Chord finder |
|---|---|---|---|---|
| ![The player on a phone](docs/images/phone-player.png) | ![A blues jam on a phone](docs/images/phone-jam.png) | ![The song library on a phone](docs/images/phone-library.png) | ![Editing a song on a phone](docs/images/phone-editor.png) | ![Shapes for a chord on a phone](docs/images/phone-tools.png) |

## What it does

- **Player:** tab and standard notation, speed control, looping, metronome, count-in, and mute/solo per track. A neck view shows where the notes you hear are fretted, and the rest of the bar if you turn that on in Settings
- **Transpose and retune:** move a song to another key, tuning or capo position. Tabrega finds new frets and saves the result as a new song
- **Speed trainer:** repeats a passage and speeds up as you go
- **Tuner:** tune by microphone or by ear. Opened from a song, it uses that song's tuning
- **Metronome:** accents, subdivisions, odd meters and tap tempo, without opening a song
- **Chord finder:** shapes for any chord in your tuning, and names for what you tap on the neck or hold on a MIDI keyboard
- **Fretboard quiz:** learn where the notes are by tapping the neck, playing your instrument or naming marked places. What you miss comes up more often
- **Ear training:** recognize intervals and chords by ear, and play back short phrases on the neck, your instrument or a MIDI keyboard
- **Jam:** improvise over blues, rock, metal and jazz backing tracks, or build your own. A large neck shows the scale, the current chord and where the next one is close
- **Library:** import Guitar Pro and MusicXML files, paste text tabs, or upload alphaTex, and keep your songs as plain files on your own server, with search, favorites and setlists
- **Linked collections:** paste a link to a song or a collection hosted elsewhere, then play it or save a copy
- **Print and export:** print the tracks on screen (or save them as PDF), and download any song as its own file or for Guitar Pro
- **Keyboard:** find, open and practice songs without the mouse. Press `?` for the keys
- **Light and dark:** in [Nord](https://www.nordtheme.com) colours, following your system or your choice
- **Left-handed necks:** turn them on in Settings
- **On your phone or tablet:** add Tabrega to the home screen to open it like an app. The screen stays on while music plays
- **Editor:** click the tab and type frets, or edit the song as text. Both views stay in step, and you can play from any beat

## Quick start

You need [Podman](https://podman.io).

```sh
mkdir -p data
podman run -d --name tabrega --userns=keep-id:uid=1000,gid=1000 \
  -v ./data:/data:Z -p 127.0.0.1:3000:3000 ghcr.io/ozencb/tabrega:latest
```

Then open <http://localhost:3000>. To start Tabrega at boot on Linux, use [deploy/tabrega.container](deploy/tabrega.container).

### Without a container

You need Node 26 or later. Download `tabrega-<version>.tar.gz` from the [latest release](https://github.com/ozencb/tabrega/releases/latest), which is already built, then in its folder:

```sh
npm ci --omit=dev --ignore-scripts --workspace server --workspace shared
npm start
```

The database library comes ready-made for Linux, macOS and Windows on x64 and ARM64, so no compiler is needed. [deploy/tabrega.service](deploy/tabrega.service) is a systemd unit for running it on a server or in an LXC container.

To update, replace everything except your data folder, and run the `npm ci` command again.

### From source

`npm ci --ignore-scripts && npm run build && npm start`, or `podman build --format docker -t tabrega .` for a container. The first build downloads 40 MB of instrument sounds.

### Settings

Pass these to `podman run` with `-e NAME=value`, or set them as environment variables.

| Setting | Default | Meaning |
|---|---|---|
| `PUBLIC_ORIGIN` | none | The address you open Tabrega at, such as `https://tabs.example.com`. Needed for any domain name. `localhost`, IP addresses and local names such as `nas.local` work without it. |
| `ALLOW_PRIVATE_SOURCES` | `false` | Set to `true` to link songs from your own network. |
| `DATA_DIR` | `/data` in the container, `./data` outside | Where songs and the database are kept. |
| `DEMO_MODE` | `false` | Set to `true` to [host a public demo](#host-a-demo) that visitors cannot change. |
| `PORT` | `3000` | The port to listen on. |
| `HOST` | `0.0.0.0` in the container, `127.0.0.1` outside | The address to listen on. Outside the container, set it to `0.0.0.0` to let other devices connect. |

### Security

**There are no user accounts.** Anyone who can reach Tabrega can change and delete its songs, so by default only your own computer can connect. To use it from other devices, put it behind a proxy that requires a login, or on a private network such as a VPN.

Use HTTPS when you open it from another device. Over plain HTTP, browsers turn off the audio feature that keeps playback steady, so sound can stutter. They also block the microphone and MIDI keyboards, which some of the tools use, let the screen turn off while you play, and may not offer to install Tabrega. Safari has no MIDI at all, so MIDI keyboards do not work on an iPhone or iPad.

### Host a demo

With `DEMO_MODE=true`, the server refuses every change. Visitors can play, jam and try the editor, and their favorites, setlists and practice settings stay in their own browser tab.

Put songs you may share in `data/library`. To prepare setlists, start Tabrega without `DEMO_MODE` first. Visitors can download the songs, and nothing limits how many requests they make, so put a proxy with rate limiting in front.

## Songs and exercises to start with

This repository has two small collections. In Tabrega, choose **Add > Link a collection or file** and paste one of these:

- **Songs:** `https://github.com/ozencb/tabrega/blob/main/collections/songs/collection.json`
  "Capricho árabe" by Francisco Tárrega, complete, for guitar in drop D. The tab is made from the [Mutopia Project edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1951) by Glen Larsen and Franck Decrock, with frets and strings added. Like that edition, it is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

  "In the Hall of the Mountain King" by Edvard Grieg, arranged for two guitars, bass and drums. Mute a part and play it yourself. It is free to use for anything ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)).
- **Exercises:** `https://github.com/ozencb/tabrega/blob/main/collections/exercises/collection.json`
  A neoclassical technical death metal etude for two guitars in D standard, bass and drums. It covers pedal-tone riffs, odd meters, harmonized sweeps, a bass break, tapping, alternate picking and twin leads, and works well with the speed trainer. It is free to use for anything ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)).

## Your songs

Songs are plain files in `data/library`. You can add, edit, move or delete them there yourself, then choose **Rescan** in the menu next to "My library". The folder can also be a git repository.

`data/app.db` holds favorites, setlists, linked sources and practice settings. To back up everything, stop Tabrega and copy the `data` folder. If you lose `app.db`, your songs are still there.

What the fretboard quiz and ear training learn about you stays in your browser. It is not in the backup, and other devices do not see it.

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

Each note is `fret.string.duration`.

Guitar Pro 3 to 8 files (`.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gp`) and MusicXML files (`.musicxml`, `.mxl`) become alphaTex when you upload them, so you can edit them. Tabrega does not keep the original, so keep your own copy. If a file can't be converted with the same notes and rhythm, it is not added. If only playing marks such as bends are lost, Tabrega tells you which.

To add a plain text tab, choose **Add > Paste a text tab**. Text tabs rarely say how long notes last, so Tabrega guesses the rhythm from the spacing. Check it by ear and fix it in the editor. Repeat signs and notes such as "x4" are not applied, and Tabrega lists everything it ignored. Only paste tabs that you have the right to use.

To change the key, tuning or capo of an alphaTex song, choose **Transpose or retune** in its menu. Ties, hammer-ons and slides stay on one string, and Tabrega checks every pitch before it saves the new song. It tells you if a note does not fit, or if something such as a chord diagram had to go. Check the fingering by playing it.

`.musicxml` files that you put in the library folder yourself, or that are in a linked collection, play as they are. To edit one, upload it, or save a copy of the linked song. Guitar Pro and `.mxl` files in the library folder are ignored. Upload them instead.

## Share a collection

A collection is a folder of song files with a `collection.json` index, hosted anywhere that serves static files.

```sh
npm ci --ignore-scripts
npm run make-index -- path/to/songs --name "My tabs"
```

Push the folder to a public GitHub repository, and anyone can add it with **Add > Link a collection or file**. Run the command again when songs change. It keeps any `tags` and `license` you add to the index by hand.

## Copyright

Tabrega does not include or provide copyrighted tabs. You are responsible for having the rights to the songs you import, host, link or share.

## Contributing

Read [AGENTS.md](AGENTS.md) for project rules and the commit message convention. They apply to people and AI agents alike.

## License

[MIT](LICENSE). Scores are rendered by [alphaTab](https://github.com/CoderLine/alphaTab), which is licensed under MPL-2.0. Songs play with its Sonivox sounds, under the Apache 2.0 license, served with the app at `/soundfont/sonivox-LICENSE.txt`. Jams use the MuseScore General sounds, which have an [MIT license](web/public/jam-sounds/LICENSE.md). The built app lists the licenses of everything in it at `/licenses.md`.
