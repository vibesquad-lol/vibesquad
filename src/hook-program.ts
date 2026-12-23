import { answerHook, answerWait } from './hook.ts'

// A program of its own, because it runs so often and the rest of the helper takes longer to load. Whatever goes
// wrong, the agent and the maker hear nothing of it.

async function readInput(): Promise<string> {
  // Claude Code sends it at once. Waiting for more would only hold up the maker.
  const enough = setTimeout(() => process.stdin.destroy(), 1000)
  let text = ''
  try {
    for await (const part of process.stdin.setEncoding('utf8')) text += part
  } finally {
    clearTimeout(enough)
  }
  return text
}

/** The line in hooks.json says which program started it. Without that one, nobody would hear the answer. */
function isAgentThere(): boolean {
  try {
    return process.kill(Number(process.env.VIBESQUAD_FOR) || 0, 0)
  } catch {
    return false
  }
}

// The launcher looks for another Node when this one is too old.
if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)
process.stdout.on('error', () => {})
try {
  const input = await readInput()
  const answer = process.argv[3] === 'posted' ? await answerWait(input, isAgentThere) : await answerHook(process.argv[3], input)
  if (answer) process.stdout.write(`${answer}\n`)
} catch {
  // The next turn is another chance.
}
