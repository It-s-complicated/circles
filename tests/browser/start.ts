import { startApps } from '../support.mjs'

/** Runs the built apps on a network of their own for as long as the tests take. */
export default async function start() {
  const apps = await startApps(3, { isBuilt: true })
  return () => apps.stop()
}
