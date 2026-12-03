import { readdir } from 'node:fs/promises'
import path from 'node:path'

/** The file the addon's SavedVariables end up in, one per WoW account. */
export const SAVED_VARIABLES_FILE = 'WowForeverSync.lua'

export interface AccountFolder {
  /** The account folder's name under WTF/Account. */
  account: string
  /** Its SavedVariables folder, which is what gets watched. */
  dir: string
  /** Where the addon's file is, or will be after the first logout. */
  file: string
}

/** Every WTF/Account/<account>/SavedVariables folder under the WoW folder. */
export async function findAccountFolders(wowDir: string): Promise<AccountFolder[]> {
  const accountsDir = path.join(wowDir, 'WTF', 'Account')
  let entries
  try {
    entries = await readdir(accountsDir, { withFileTypes: true })
  } catch {
    return []
  }

  const folders: AccountFolder[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'SavedVariables') continue
    const dir = path.join(accountsDir, entry.name, 'SavedVariables')
    try {
      await readdir(dir)
    } catch {
      continue
    }
    folders.push({ account: entry.name, dir, file: path.join(dir, SAVED_VARIABLES_FILE) })
  }
  return folders.sort((a, b) => a.account.localeCompare(b.account))
}
