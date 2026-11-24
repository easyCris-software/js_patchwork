import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { TestProject } from 'vitest/node'
import { evidenceDir } from './evidence'

export default async function setup(project: TestProject) {
  const dir = evidenceDir(String(project.config.env.PATCHWORK_E2E_RUN))
  await mkdir(dir, { recursive: true })
  await writeFile(resolve(dir, 'covered.json'), '[]')
}
