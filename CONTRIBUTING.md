# Contributing

Thanks for helping. This is the source of the VibeSquad helper, the `vibesquad.lol` package on npm.

## Pull requests

- Keep one small and about one thing. A fix and a tidy-up are two pull requests.
- For anything bigger, open an issue first, so we can agree on the way before you put time in.
- Add a test that fails without your change and passes with it.
- Don't add a dependency without asking in an issue first. Everything the helper carries is code that runs on people's computers.
- Run `npm run typecheck` and `npm test` before you send it. See "Working on it" in the README.

## What the helper must never do

A change that does one of these is turned down, however useful it is:

- Send code, or anything else from a project but what the maker chose to post.
- Read a key, token or password that it didn't save itself.
- Talk to any address but VibeSquad's own, or the one on this computer that a test or a local copy gives it.
- Change a setting it didn't make, in Claude Code, git or anywhere else.

## How a change gets in

This repo is a copy. The helper is kept in VibeSquad's own repo, together with the site and the server, and copied here for each release. So we don't merge pull requests here. We read yours, and if it fits, we apply it to our source, with you as its author, under your GitHub noreply address. It then shows up here with the next copy, committed by VibeSquad <hello@vibesquad.lol> with a Co-authored-by line for you, and we close the pull request with a note saying so. We may change it on the way.

By sending a pull request, you agree that your contribution is under the MIT license, like the code in this repo (NOTICE says what isn't).

## Security problems

Don't open an issue for a security problem. Write to security@vibesquad.lol instead. See SECURITY.md.
