import { existsSync } from 'node:fs'
import { appendFile, readFile } from 'node:fs/promises'
import { MockDatabase } from '@did-plc/server'

type Operation = Parameters<MockDatabase['validateAndAddOp']>[1]

/**
 * The in-memory PLC store, plus a log of accepted operations that is replayed
 * on start. Without it every restart would forget the DIDs of the accounts the
 * PDS still holds.
 */
export class PlcFileDatabase extends MockDatabase {
  #file: string

  constructor(file: string) {
    super()
    this.#file = file
  }

  static async open(file: string): Promise<PlcFileDatabase> {
    const database = new PlcFileDatabase(file)
    if (existsSync(file)) {
      for (const line of (await readFile(file, 'utf8')).split('\n')) {
        if (!line) continue
        const { did, operation }: { did: string; operation: Operation } = JSON.parse(line)
        // eslint-disable-next-line no-await-in-loop -- operations build on each other
        await database.replay(did, operation)
      }
    }
    return database
  }

  private replay(did: string, operation: Operation): Promise<void> {
    return super.validateAndAddOp(did, operation)
  }

  override async validateAndAddOp(did: string, operation: Operation): Promise<void> {
    await super.validateAndAddOp(did, operation)
    await appendFile(this.#file, `${JSON.stringify({ did, operation })}\n`)
  }
}
