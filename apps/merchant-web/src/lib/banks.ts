/** Banks a store can be paid to; `value` is the bankCode the API stores. */
export const BANKS = [
  { value: 'BDO', label: 'BDO Unibank' },
  { value: 'BPI', label: 'BPI' },
  { value: 'CHINABANK', label: 'China Bank' },
  { value: 'CIMB', label: 'CIMB Bank' },
  { value: 'DBP', label: 'DBP' },
  { value: 'EASTWEST', label: 'EastWest Bank' },
  { value: 'GOTYME', label: 'GoTyme Bank' },
  { value: 'LANDBANK', label: 'LANDBANK' },
  { value: 'METROBANK', label: 'Metrobank' },
  { value: 'PNB', label: 'PNB' },
  { value: 'PSBANK', label: 'PSBank' },
  { value: 'RCBC', label: 'RCBC' },
  { value: 'SEABANK', label: 'MariBank (SeaBank)' },
  { value: 'SECURITYBANK', label: 'Security Bank' },
  { value: 'UNIONBANK', label: 'UnionBank' },
] as const;

export const bankName = (code: string | null): string =>
  BANKS.find((b) => b.value === code)?.label ?? code ?? '';
