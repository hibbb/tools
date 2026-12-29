// Fixed mainnet scope shared by the migration client and the server.
export const historyContracts = {
  legacy: '0x314159265dd8dbb310642f98f50c066173c1259b',
  registry: '0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e',
  public1: '0x4976fb03c32e5b8cfe2b6ccb31c09ba78ebaba41',
  public2: '0x231b0ee14048e9dccd1d247744d114a4eb5e8e63',
  public3: '0xf29100983e058b709f3d539b0c765937b804ac15',
} as const
export const historyBlocks = {
  legacy: 3327417n,
  registry: 9380380n,
  public1: 9412610n,
  public2: 16925619n,
  public3: 22764828n,
} as const
