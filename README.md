# Tabrega

A free, open source, self-hosted web app for playing, practicing and collecting guitar tabs and scores.

> **Status:** early development. There is nothing to install yet.

> **AI disclaimer:** Tabrega is developed heavily with AI tools, including its design, code and documentation. Review it yourself before relying on it.

## Planned for the first release

- **Player:** tab and standard notation, speed control, looping, metronome, count-in, and mute/solo per track
- **Speed trainer:** repeats a passage and speeds up as you go
- **Library:** upload songs and keep them as plain files on your own server, with search, favorites and setlists
- **Linked collections:** paste a link to a song or a collection hosted elsewhere, then play it or save a copy
- **Text editing:** fix a song as text and see the score update live

A full in-browser score editor is planned for later.

## Song format

Tabrega's native format is [alphaTex](https://alphatab.net/docs/alphatex/introduction), a readable text format that works well in git. MusicXML files will also play, but won't be editable. Guitar Pro files are not supported yet.

A collection will be a folder of song files with a `collection.json` index, hosted anywhere that serves static files, such as a GitHub repository.

## Security

The first release will have no user accounts. Anyone who can reach an instance can change its library, so run it on a private network or behind a proxy that requires a login.

## Copyright

Tabrega does not include or provide copyrighted tabs. You are responsible for having the rights to the songs you host, link or share.

## Contributing

Read [AGENTS.md](AGENTS.md) for project rules and the commit message convention. They apply to people and AI agents alike.

## License

[MIT](LICENSE). Scores are rendered by [alphaTab](https://github.com/CoderLine/alphaTab), which is licensed under MPL-2.0.
