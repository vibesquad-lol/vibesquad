import { answerHook } from './hook.ts'

// A program of its own, because it runs after every turn and the rest of the helper takes longer to load. Whatever goes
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

// The launcher looks for another Node when this one is too old.
if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)
process.stdout.on('error', () => {})
try {
  const answer = await answerHook(process.argv[3], await readInput())
  if (answer) process.stdout.write(`${answer}\n`)
} catch {
  // The next turn is another chance.
}
