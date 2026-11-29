import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, mkdirSync, cpSync, renameSync, mkdtempSync } from 'node:fs'
import { resolve, join, dirname, relative, isAbsolute } from 'node:path'

const [action, source, destination] = process.argv.slice(2)
if (!['backup', 'restore'].includes(action) || !source || !destination) {
  throw new Error('Usage: node scripts/recovery.js backup|restore SOURCE_DIRECTORY NEW_DIRECTORY. Stop application writes first.')
}
const sourceDirectory = resolve(source)
const destinationDirectory = resolve(destination)
const destinationRelative = relative(sourceDirectory, destinationDirectory)
if (existsSync(destinationDirectory) || (!destinationRelative.startsWith('..') && !isAbsolute(destinationRelative))) {
  throw new Error('Choose a fresh destination outside the source directory.')
}
const sourceDatabase = join(sourceDirectory, 'vex.db')
if (!existsSync(sourceDatabase)) throw new Error('Source vex.db is missing.')
mkdirSync(dirname(destinationDirectory), { recursive: true })
const stagingDirectory = mkdtempSync(join(dirname(destinationDirectory), '.recovery-'))
const database = new DatabaseSync(sourceDatabase, { readOnly: true })
try {
  await backup(database, join(stagingDirectory, 'vex.db'))
} finally {
  database.close()
}
const restoredDatabase = new DatabaseSync(join(stagingDirectory, 'vex.db'), { readOnly: true })
try {
  const checks = restoredDatabase.prepare('PRAGMA integrity_check').all()
  if (checks.length !== 1 || checks[0].integrity_check !== 'ok') throw new Error('Database integrity check failed.')
} finally {
  restoredDatabase.close()
}
const archiveDirectory = join(sourceDirectory, 'archive')
if (existsSync(archiveDirectory)) {
  cpSync(archiveDirectory, join(stagingDirectory, 'archive'), { recursive: true })
}
renameSync(stagingDirectory, destinationDirectory)
console.log('Verified database and archive copied to', destinationDirectory)
