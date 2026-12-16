import { lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

// Linux sun_path has 107 usable bytes. Reserve 48 for Chrome's socket suffix.
export default function setupBrowserEnv() {
  if (process.platform !== 'linux' || Buffer.byteLength(tmpdir()) <= 107 - 48) return

  const previous = process.env.TMPDIR
  const directory = mkdtempSync('/tmp/atoms-pw-')
  const created = lstatSync(directory, { bigint: true })
  function checkDirectory() {
    const current = lstatSync(directory, { bigint: true })
    if (!current.isDirectory() || current.uid !== BigInt(process.getuid!()) ||
        (current.mode & 0o777n) !== 0o700n ||
        current.dev !== created.dev || current.ino !== created.ino) {
      throw new Error(`Playwright 临时目录身份或权限异常，保留现场 ${directory}`)
    }
  }

  checkDirectory()
  process.env.TMPDIR = directory
  return () => {
    if (previous === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = previous
    checkDirectory()
    rmSync(directory, { recursive: true, maxRetries: 3 })
  }
}
