# VibeSquad

VibeSquad is where you show friends what you build. With this package, Claude Code writes a short draft about it, and you decide if your friends get to see it.

## Set it up

```
npx vibesquad.lol
```

You need a Mac or Linux, [Node](https://nodejs.org) 22 or newer, and [Claude Code](https://claude.com/claude-code). Only Claude Code for now.

It says what it will add and asks if that’s fine. Then restart Claude Code, open a project, and ask it to write a VibeSquad post. In the projects you add, it also suggests a draft by itself now and then, at most once an hour for each project.

## What it puts on your computer

- A small helper, in the folder `~/.vibesquad`. The part that prepares your pictures comes from npm.
- A plugin in Claude Code, with the tools and a guide for writing posts. Claude Code notes it in its own settings.
- With the plugin comes a tiny program that runs each time Claude Code finishes a turn, in every folder. In a project you didn’t add, it does nothing.
- One line in the git settings of each project you add, if it uses git, so it knows which project that is.
- Up to six more lines in Claude Code’s settings, only if you allow drafts without asking (see below).

When there’s a draft to look at, the helper shows it on a page that only works on your own computer. It stops by itself after a while.

## What it writes down

All of this is in `~/.vibesquad`:

- The projects you add: their name, description, link, and the folder they’re in.
- Your drafts, with copies of the pictures in them, and notes that Claude Code saves for a later post.
- How many times Claude Code finished a turn, and when it last suggested a post.
- Which account this computer is connected to, which lines it added to Claude Code’s settings, and a log of what went wrong.

The key that connects this computer to your account is in your Mac’s keychain. On Linux, or if the keychain doesn’t take it, it’s in a file that only you can read.

## What it sends

- **Before you connect this computer to your account:** your projects and drafts stay on it.
- **When the page opens that asks you to connect:** it gets this computer’s name, so you can recognize it. That’s also so if you then choose “Not now”.
- **Once you’re connected:** the draft you wanted to post goes to your own VibeSquad account. From then on, each new draft and its pictures go there as soon as Claude Code writes them, before you have read them. Only you can see them there. A project you add goes there right away too, with its name, description and link, and keeps its address. Only you can see a project made this way, until you post about it or open it on VibeSquad. Posting also opens the project to the people who can see the post, if they couldn’t see it yet. That’s why Claude Code checks those words with you first.

A draft on your account that Claude Code wrote goes away seven days after its last change, if you didn’t post it or change it yourself.

Hidden data in a picture, like where a photo was taken, is taken out before it goes.

Each request says which version of the helper this is. When Claude Code starts, the helper also asks your account for which of your projects it may suggest drafts.

The helper never sends your code, your conversations with Claude Code, the notes, or where your files are. But Claude Code writes the draft, so read it before you post it.

## Who can post

Only you, in your own browser. Claude Code can write and change a draft, but it can’t post one. Until you post it, nobody else can see it.

## Change your mind

Claude Code normally asks before it writes a draft. You can let it write private drafts, with pictures from this computer, without asking each time. Once you’re connected, those go to your account before you have read them. It still asks before it creates a project or opens a draft for you to post.

| To do this | Run this |
| --- | --- |
| Let it write drafts without asking | `~/.vibesquad/bin/vibesquad drafts allow` |
| Have it ask each time again | `~/.vibesquad/bin/vibesquad drafts ask` |
| Update it | `npx vibesquad.lol` |
| See what is set up | `~/.vibesquad/bin/vibesquad status` |
| Take it all off again | `~/.vibesquad/bin/vibesquad uninstall` |

Taking it off also deletes the drafts on this computer, and disconnects it from your account. Your posts, projects and drafts on VibeSquad stay, and everyone who can see them now still can. Drafts that Claude Code wrote still go away seven days after their last change. npm may keep its own copy of this package.

## License

The code in this package is open source, under the MIT license in `LICENSE`. That doesn’t cover the VibeSquad name, logo and characters: what you may do with those pictures is in `dist/assets/NOTICE`, and in `NOTICE` in the source repo. The fonts and the other packages in it keep their own licenses: `dist/assets/LICENSE_FONT` and `dist/THIRD-PARTY-NOTICES`.

## Working on it

The source is at <https://github.com/vibesquad-lol/vibesquad>. You need Node 22 or newer, git and openssl.

```sh
npm ci
npm run typecheck
npm test
npm run build
```

The tests set the helper up in homes of their own, with stand-ins for Claude Code, npm and the Mac's keychain, so they change nothing on your computer and use no internet.

`npm ci` runs one package's install script, esbuild's, which `allowScripts` in package.json approves for that version only. After changing esbuild's version, approve the new one with `npm install-scripts approve esbuild --allow-scripts-pin`.

`npm run build` makes `dist/`, which is what the package carries. To try your build for real, run `node dist/cli.mjs`. This replaces the VibeSquad on this computer with your build, as `npx vibesquad.lol` sets up the published one. `npx vibesquad.lol` puts the published one back.

The helper talks to vibesquad.lol. To try it against a copy of VibeSquad on your own computer, start Claude Code with `VIBESQUAD_SITE` and `VIBESQUAD_API` set to that copy's addresses. They only take addresses on this computer, like `http://127.0.0.1:8790`, so a key never goes anywhere else.

How to send a change is in [CONTRIBUTING.md](CONTRIBUTING.md).
