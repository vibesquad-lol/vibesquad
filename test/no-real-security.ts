import type * as childProcess from 'node:child_process'

/** For tests that run the key code in their own process: the real keychain stops the test instead of opening. */
export function withoutRealSecurity(real: typeof childProcess): typeof childProcess {
  const spawnSync = ((command: string, ...rest: unknown[]) => {
    if (command.endsWith('bin/security') && command.startsWith('/usr/')) throw new Error('This test would open the real keychain.')
    return (real.spawnSync as (...args: unknown[]) => unknown)(command, ...rest)
  }) as typeof childProcess.spawnSync
  return { ...real, spawnSync }
}
