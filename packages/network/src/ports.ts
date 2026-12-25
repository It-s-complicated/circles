/** The apps, and what they share. Only `pnpm dev:two` has the second PDS. */
export const ports = { solid: 3100, effect: 3200, pds: 3301, plc: 3302, secondPds: 3303 }

/** The PDS and PLC directory of an app that has them to itself. */
export const isolatedPorts = {
  solid: { pds: 3101, plc: 3102 },
  effect: { pds: 3201, plc: 3202 },
}
