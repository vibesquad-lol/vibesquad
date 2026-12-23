import { run } from './run.ts'

/** `agy -p` and its other names. The last two are flags that only such a run has. */
export const isPrintRun = (line: string) => /\s--?(p|print|prompt|input-format|output-format)(?=[=\s]|$)/.test(line)

let known: boolean | undefined

/**
 * Whether the agent only prints one answer and then ends. It ends after everything that it has in the background, so it
 * can't wait for the maker. This looks at the command line of the program that started this one and at no other, only for
 * that flag, and keeps nothing else of it. When that can't be read, it is taken for one: then nothing waits.
 */
export function onlyPrints(): boolean {
  if (known === undefined) {
    const { ok, stdout } = run('/bin/ps', ['-ww', '-o', 'args=', '-p', String(process.ppid)], { timeout: 2000 })
    known = !ok || !stdout.trim() || isPrintRun(stdout)
  }
  return known
}
