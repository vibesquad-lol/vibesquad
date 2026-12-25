import { AGENT_GETS_IT, Problem } from './places.ts'

// What the tools say when something can't be done. An agent reads these and acts on them, so each says what to do next.
const SAFE = 'The draft is safe on this computer.'
const UPDATE = `Ask the maker if they want to update it. Only after a clear yes, run \`${AGENT_GETS_IT}\`, and ask them to restart their agent.`
const sentences = {
  // About this computer
  not_set_up: `vibesquad isn't set up on this computer. The maker may have taken it off. Ask them if they want it, and only after a clear yes, run \`${AGENT_GETS_IT}\`.`,
  busy: 'Another agent is still working on this project’s draft. Try again in a minute.',
  no_desk: `The preview page couldn’t start on this computer. ${SAFE} Try again, and if it keeps happening, look in ~/.vibesquad/log.`,
  // About the request
  missing: 'Something is missing.',
  no_folder: 'vibesquad needs to know which project this is. Call this again with folder: the full path of the folder you are working in.',
  no_words: 'A headline needs some words in it.',
  has_a_key: 'This looks like it has a key, a token or a password in it.',
  no_project: 'This folder isn’t a vibesquad project yet. Ask the maker what to call it, then use setup_project (vibesquad project).',
  project_gone: 'This project isn’t on the maker’s account any more. Ask them if it should be there, then use setup_project (vibesquad project).',
  not_a_project: 'The home folder can’t be a project. Run this in the folder of what the maker is building.',
  git_refused: 'Git couldn’t save which project this is. Check that the maker can change this repo’s settings, then try again.',
  git_slow: 'Git didn’t answer in this folder. Try again, and if it keeps happening, look at this repo’s settings.',
  other_name: 'This folder is already a project with another name.',
  no_draft: 'There is no open draft for this project. Write one with preview_draft (vibesquad draft preview).',
  the_makers_now: 'The maker changed this draft by hand, so it’s theirs now. Put new work in a new draft with preview_draft (vibesquad draft preview).',
  no_such_picture: 'There is no picture or video with that id in the draft. get_status (vibesquad draft status) lists them.',
  no_file: 'There is no file there, or it can’t be read. Give the full path of a picture or a video.',
  wrong_kind: 'That isn’t a picture or a video vibesquad can use. Give it a PNG, JPEG, WebP or GIF, or an MP4, MOV or WebM video.',
  one_video: 'A video goes alone in a post, without another video or a picture. Take out what is there first, with remove_media (vibesquad draft remove).',
  video_too_long: 'That video is too long. It can be at most 3 minutes.',
  video_unclear: 'vibesquad can’t read all of that video, so it can’t make sure that where it was filmed isn’t in it. It wasn’t sent. Save it again as an MP4, then try again.',
  video_not_sent: 'The video didn’t get to vibesquad.',
  video_off: 'vibesquad doesn’t take videos from a computer right now. The maker can add it to the draft on vibesquad.',
  too_big: 'That picture is too big to send. Made ready for a post, it can be at most 10 MB.',
  too_many_dots: 'That picture has too many pixels. Make it smaller, then try again.',
  too_many_pictures: 'A post can have four pictures, and this one has four. Take one out first.',
  private_data_in_picture: 'That picture still has private information in it, so it wasn’t sent. Take a new screenshot and use that.',
  too_long: 'That is too long.',
  bad_name: 'A project’s name needs 1 to 60 characters.',
  bad_description: 'A project’s description can be at most 280 characters.',
  bad_link: 'That link doesn’t work for a project. Use a public web address, like plantparole.com, or leave it out.',
  bad_slug: 'A project’s address is 1 to 60 lowercase letters or numbers, with single hyphens between words.',
  address_taken: 'Someone already has that project address. Ask the maker which of the ideas they like, then call this again with it as the address.',
  voice_full: 'It wasn’t saved: there are 30 lines or more about how the maker wants their posts, and an agent can’t add another. They are under said. Ask the maker which one this can take the place of, and give that one as replaces.',
  // From the site
  not_connected: 'This computer isn’t connected to the maker’s account yet.',
  disconnected: `This computer isn’t connected to the maker’s account any more. ${SAFE} submit_draft (vibesquad submit) asks them to connect it again.`,
  offline: `vibesquad.lol can’t be reached right now. ${SAFE} Try again when there is internet.`,
  try_later: `Something went wrong on vibesquad’s side. ${SAFE} Try again in a minute.`,
  slow_down: `That was a lot at once. ${SAFE} Try again in a minute.`,
  agent_off: `The maker turned drafting off for this project, so nothing was sent. ${SAFE} They can turn it on again on the project’s page on vibesquad, with “Let my agent draft posts”.`,
  enough_for_today: `The maker’s account reached today’s limit. ${SAFE} Try again tomorrow.`,
  suspended: 'The maker’s account is paused. They can write to support@vibesquad.lol.',
  too_many_computers: 'The maker has ten computers connected. They can disconnect one in Settings.',
  other_draft: 'Another of the maker’s computers already started today’s draft for this project.',
  draft_changed: 'The draft changed somewhere else. Look at it with get_status (vibesquad draft status), then try again.',
  draft_gone: 'This draft isn’t on the maker’s account any more. They threw it away, or nobody changed it for seven days. Put new work in a new one with preview_draft (vibesquad draft preview).',
  not_found: 'That isn’t on the site any more. Look at the draft with get_status (vibesquad draft status).',
  wrong_day: `The date on this computer looks wrong, so the draft wasn’t sent. ${SAFE} Ask the maker to check the clock.`,
  code_old: 'This link is old. Ask your agent to post it again.',
  code_used: 'This link is old. Ask your agent to post it again.',
  code_wrong: 'This link is old. Ask your agent to post it again.',
  helper_too_old: `This vibesquad helper is too old for vibesquad.lol. ${SAFE} ${UPDATE}`,
  not_understood: `vibesquad answered something that this helper doesn’t know. ${SAFE} It may help to update. ${UPDATE}`,
  unsure: 'vibesquad couldn’t do that. Try again.',
} as const
export type Word = keyof typeof sentences

/** Something that can't be done. `more` goes into the answer next to the sentence. */
export class Refusal extends Problem {
  constructor(readonly word: Word, message: string, readonly more: object = {}) {
    super(message)
  }
}

export const isWord = (word: unknown): word is Word => typeof word === 'string' && Object.hasOwn(sentences, word)
export const refusal = (word: Word, more?: object, message: string = sentences[word]) => new Refusal(word, message, more)
export const wordOf = (error: unknown): Word | undefined => (error instanceof Refusal ? error.word : undefined)
