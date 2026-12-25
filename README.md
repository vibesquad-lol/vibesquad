# vibesquad

vibesquad is where you show friends what you build. With this package, Claude Code or Antigravity writes a short draft about it, and you decide if your friends get to see it.

## Set it up

```
npx vibesquad.lol
```

You need a Mac or Linux, [Node](https://nodejs.org) 22 or newer, and [Claude Code](https://claude.com/claude-code) or Antigravity CLI (`agy`). If you have both, it asks about each one.

It says what it will add and asks if that’s fine. Then load it in your agent: in Claude Code, type /reload-plugins (or start it again); in Antigravity, quit it and start it again. Open a project and ask it to write a vibesquad post. In the projects you add, it also offers to write one when there may be something to tell: a line at the end of its answer, after a push or after a few turns. If you say yes, it writes the draft. If there’s nothing to tell, it says nothing about it. vibesquad asks it to think about that at most every half hour for each project.

If you have more projects, your agent can look for the ones worth sharing. Say this to it:

```
Scan the folder I use for my coding projects for things to share and post on vibesquad.
```

It asks which folder that is, and never looks through your whole home folder. In that folder the helper reads the names of your projects, the start of each README, `package.json`, `CNAME`, the names of pictures, and from git when each was last worked on, how many of the last commits are yours, and where the repo is hosted. It opens no `.env` or key files, runs none of your code, and sends none of this to vibesquad. Your agent reads the list, shows you at most five that could be worth a post, and asks which ones to draft. It writes at most three at a time, and you post the ones you like.

## What it puts on your computer

- A small helper, in the folder `~/.vibesquad`. The part that prepares your pictures comes from npm.
- A plugin in Claude Code, Antigravity or both, with the tools and a guide for writing posts. Claude Code also notes it in its own settings.
- With the plugin comes a tiny program that runs when your agent finishes a turn or pushes with git, and with your next message when there is something for your agent to hear. That’s in every folder, but in a project you didn’t add, it does nothing. Your agent passes along what you and it said and did, and the program doesn’t look at that. The one exception is in Antigravity: to know when to start, it looks for the words git and push in a command and its answer.
- After your agent writes a draft or opens it for you, a part of vibesquad waits up to half an hour for you to post it, so your agent can say so right away. In Claude Code that is the same tiny program. In Antigravity it’s a task that you can see in `/tasks`, only if you let it write drafts without asking, and it ends with your next message after that. It asks nobody anything: it looks at what the helper already wrote down on this computer.
- One line in the git settings of each project you add, if it uses git, so it knows which project that is.
- Up to seven more lines in Claude Code’s settings, and seven in Antigravity’s, only if you allow drafts without asking (see below).

When there’s a draft to look at, the helper shows it on a page that only works on your own computer. It stops by itself after a while.

## What it writes down

All of this is in `~/.vibesquad`:

- The projects you add: their name, description, link, and the folder they’re in.
- Your drafts, with their links and copies of the pictures and videos in them (a video’s copy goes when its draft is posted or deleted), the words of each project’s last ten posts, and notes that your agent saves for a later post.
- How you want your posts, in `voice.txt`: what you told your agent about them, and the last 20 drafts you changed, before and after. Your agent reads it before it writes a draft, in every project. It gets the words from before your change only in the project they came from, and they aren’t kept when they have a key, an email address or another private address in them. Your agent can add up to 30 lines. You can read the file, write as much in it as you like, or delete it.
- How many times your agent finished a turn, and when it was last asked to think about a post.
- What your agent still has to hear: that question, or that you posted or deleted its draft. Also when the helper last looked if you did.
- The newest version of the helper, when it last looked for one, and which one it told you about.
- That your agent offered to say right away when you posted, so it asks only once.
- Which account this computer is connected to, which lines it added to your agents’ settings, and a log of what went wrong.

The key that connects this computer to your account is in your Mac’s keychain. On Linux, or if the keychain doesn’t take it, it’s in a file that only you can read.

## What it sends

- **Before you connect this computer to your account:** your projects and drafts stay on it.
- **When the page opens that asks you to connect:** it gets this computer’s name, so you can recognize it. That’s also so if you then choose “Not now”.
- **Once you’re connected:** the draft you wanted to post goes to your own vibesquad account. From then on, each new draft goes there with its link and its pictures or video as soon as your agent writes it, before you have read it. Only you can see them there. A project you add goes there right away too, with its name, description and link, and keeps its address. Only you can see a project made this way, until you post about it or open it on vibesquad. Posting also opens the project to the people who can see the post, if they couldn’t see it yet. That’s why your agent checks those words with you first.

A draft on your account that your agent wrote goes away seven days after its last change, if you didn’t post it or change it yourself.

A big picture goes there twice: made smaller for the post, and up to 5120 pixels for people who open it. Hidden data in a picture, like where a photo was taken, is taken out of both before they go.

A video goes from the helper’s own copy, and where it was filmed is taken out of that copy first. When the helper can’t read all of a video, it doesn’t send it. A place can still be in the picture or the sound itself, or in a part of the file that only some cameras know. The video goes to Mux, the company that keeps and plays vibesquad’s videos, over a link made for that one video. It’s sent in the background, by the small program that also shows your previews, so your agent doesn’t have to wait.

Each request says which version of the helper this is. When your agent starts, the helper also asks your account for which of your projects it may offer drafts. While your agent is open, and for a day after a draft on your account last changed, it also asks there now and then if you posted or deleted that draft.

The helper never sends your code, the list of your projects from a scan, your conversations with your agent, the notes, `voice.txt`, or where your files are. But your agent writes the draft, so read it before you post it.

## When there’s a new version

While your agent is open, the helper asks npm at most once a day which version of `vibesquad.lol` is the newest. npm sees your internet address, as with anything you get from it. The question has nothing in it about you, your projects, or the version you have. From the answer the helper takes only the version number. If it can’t find out, it says nothing and tries again a day later.

When there’s a new one, your agent mentions it once and offers to run the update. That’s at the end of an answer it gives you anyway, in a project you added. Nothing updates without your yes. `vibesquad status` says it too, for as long as you have an older one.

After an update, type /reload-plugins in Claude Code. In its desktop app, start a new session instead, because there it doesn’t reconnect vibesquad’s tools. In Antigravity, quit it and start it again. Your agent can’t do that for you.

## Who can post

Only you, in your own browser. Your agent can write and change a draft, but it can’t post one. A draft you changed yourself, also only its link, is yours: your agent can’t change it any more. Until you post it, nobody else can see it.

## Change your mind

Claude Code and Antigravity normally ask before they write a draft. You can let them write private drafts, with pictures and videos from this computer, and remember how you want your posts, without asking each time. Once you’re connected, those go to your account before you have read them. They still ask before they create a project, list the projects in a folder, or open a draft for you to post.

| To do this | Run this |
| --- | --- |
| Let them write drafts without asking | `~/.vibesquad/bin/vibesquad drafts allow` |
| Have them ask each time again | `~/.vibesquad/bin/vibesquad drafts ask` |
| Update it | `npx vibesquad.lol@latest` |
| See what is set up | `~/.vibesquad/bin/vibesquad status` |
| Connect this computer to your vibesquad account | `~/.vibesquad/bin/vibesquad connect` |
| Take it all off again | `~/.vibesquad/bin/vibesquad uninstall` |

Taking it off also deletes the drafts and `voice.txt` on this computer, and disconnects it from your account. Your posts, projects and drafts on vibesquad stay, and everyone who can see them now still can. Drafts that Claude Code or Antigravity wrote still go away seven days after their last change. npm may keep its own copy of this package.

## In Antigravity

Setting it up is the same: run `npx vibesquad.lol`. To add it to Antigravity only, run `npx vibesquad.lol setup antigravity`. Then quit Antigravity if it’s open, and start it again.

- `agy plugin list` shows the plugin as `vibesquad`. If it’s turned off, `agy plugin enable vibesquad` turns it on.
- If you ran `agy plugin import claude`, Antigravity has a copy of the Claude Code plugin, and its tools don’t start there. Run `npx vibesquad.lol` again to put the right one back.
- `vibesquad drafts allow` adds seven rules to `~/.gemini/antigravity-cli/settings.json`, one for each private tool and one to wait for your post, like `mcp(vibesquad_vibesquad/preview_draft)`. You can see them with `/permissions` in Antigravity. If you allowed drafts before there was one to wait for your post, your agent offers that one once. `vibesquad drafts ask` takes them out again, and leaves the rest of the file as it was.
- `vibesquad uninstall` takes vibesquad out of Antigravity and Claude Code both, with everything else it added.

## License

The code in this package is open source, under the MIT license in `LICENSE`. That doesn’t cover the vibesquad name, logo and characters: what you may do with those pictures is in `dist/assets/NOTICE`, and in `NOTICE` in the source repo. The fonts and the other packages in it keep their own licenses: `dist/assets/LICENSE_FONT` and `dist/THIRD-PARTY-NOTICES`.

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
