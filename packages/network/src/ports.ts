/** The apps, and the PDS and PLC directory they share. */
export const ports = { solid: 3100, effect: 3200, pds: 3301, plc: 3302 }

/** The PDS and PLC directory of an app that has them to itself. */
export const isolatedPorts = {
  solid: { pds: 3101, plc: 3102 },
  effect: { pds: 3201, plc: 3202 },
}
