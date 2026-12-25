/**
 * Butuan City barangays with their PSGC codes, from the Philippine Statistics Authority.
 *
 * Source: PSA PSGC publication datafile, 3rd quarter 2026 (publication date 30 September 2026),
 * https://psa.gov.ph/classification/psgc, sheet "PSGC", rows under City of Butuan (1630400000)
 * at level "Bgy". Names and codes are copied as published, in PSA code order; pickers sort them.
 */
export const BUTUAN_BARANGAYS_SOURCE = 'PSA PSGC 3Q 2026 (30 September 2026)';

/** PSGC code of the City of Butuan itself. */
export const BUTUAN_CITY_PSGC = '1630400000';

export interface Barangay {
  /** 10-digit PSA PSGC code; stable, stored in the database. */
  code: string;
  name: string;
}

export const BUTUAN_BARANGAYS: readonly Barangay[] = [
  { code: '1630400002', name: 'Agao Pob.' },
  { code: '1630400003', name: 'Agusan Pequeño' },
  { code: '1630400004', name: 'Ambago' },
  { code: '1630400006', name: 'Amparo' },
  { code: '1630400007', name: 'Ampayon' },
  { code: '1630400008', name: 'Anticala' },
  { code: '1630400009', name: 'Antongalon' },
  { code: '1630400010', name: 'Aupagan' },
  { code: '1630400012', name: 'Baan KM 3' },
  { code: '1630400013', name: 'Babag' },
  { code: '1630400014', name: 'Bading Pob.' },
  { code: '1630400016', name: 'Bancasi' },
  { code: '1630400017', name: 'Banza' },
  { code: '1630400018', name: 'Baobaoan' },
  { code: '1630400019', name: 'Basag' },
  { code: '1630400020', name: 'Bayanihan Pob.' },
  { code: '1630400021', name: 'Bilay' },
  { code: '1630400022', name: 'Bit-os' },
  { code: '1630400023', name: 'Bitan-agan' },
  { code: '1630400024', name: 'Bobon' },
  { code: '1630400025', name: 'Bonbon' },
  { code: '1630400026', name: 'Bugabus' },
  { code: '1630400027', name: 'Buhangin Pob.' },
  { code: '1630400029', name: 'Cabcabon' },
  { code: '1630400031', name: 'Camayahan' },
  { code: '1630400033', name: 'Baan Riverside Pob.' },
  { code: '1630400036', name: 'Dankias' },
  { code: '1630400037', name: 'Imadejas Pob.' },
  { code: '1630400038', name: 'Diego Silang Pob.' },
  { code: '1630400039', name: 'Doongan' },
  { code: '1630400040', name: 'Dumalagan' },
  { code: '1630400043', name: 'Golden Ribbon Pob.' },
  { code: '1630400044', name: 'Dagohoy Pob.' },
  { code: '1630400045', name: 'Jose Rizal Pob.' },
  { code: '1630400047', name: 'Holy Redeemer Pob.' },
  { code: '1630400048', name: 'Humabon Pob.' },
  { code: '1630400049', name: 'Kinamlutan' },
  { code: '1630400051', name: 'Lapu-lapu Pob.' },
  { code: '1630400052', name: 'Lemon' },
  { code: '1630400053', name: 'Leon Kilat Pob.' },
  { code: '1630400054', name: 'Libertad' },
  { code: '1630400055', name: 'Limaha Pob.' },
  { code: '1630400056', name: 'Los Angeles' },
  { code: '1630400057', name: 'Lumbocan' },
  { code: '1630400060', name: 'Maguinda' },
  { code: '1630400061', name: 'Mahay' },
  { code: '1630400062', name: 'Mahogany Pob.' },
  { code: '1630400063', name: 'Maibu' },
  { code: '1630400064', name: 'Mandamo' },
  { code: '1630400065', name: 'Manila de Bugabus' },
  { code: '1630400066', name: 'Maon Pob.' },
  { code: '1630400067', name: 'Masao' },
  { code: '1630400068', name: 'Maug' },
  { code: '1630400069', name: 'Port Poyohon Pob.' },
  { code: '1630400070', name: 'New Society Village Pob.' },
  { code: '1630400071', name: 'Ong Yiu Pob.' },
  { code: '1630400072', name: 'Pianing' },
  { code: '1630400073', name: 'Pinamanculan' },
  { code: '1630400074', name: 'Rajah Soliman Pob.' },
  { code: '1630400075', name: 'San Ignacio Pob.' },
  { code: '1630400076', name: 'San Mateo' },
  { code: '1630400077', name: 'San Vicente' },
  { code: '1630400078', name: 'Sikatuna Pob.' },
  { code: '1630400079', name: 'Silongan Pob.' },
  { code: '1630400080', name: 'Sumilihon' },
  { code: '1630400082', name: 'Tagabaca' },
  { code: '1630400083', name: 'Taguibo' },
  { code: '1630400084', name: 'Taligaman' },
  { code: '1630400085', name: 'Tandang Sora Pob.' },
  { code: '1630400086', name: 'Tiniwisan' },
  { code: '1630400087', name: 'Tungao' },
  { code: '1630400089', name: 'Urduja Pob.' },
  { code: '1630400090', name: 'Villa Kananga' },
  { code: '1630400091', name: 'Obrero Pob.' },
  { code: '1630400092', name: 'Bugsukan' },
  { code: '1630400093', name: 'De Oro' },
  { code: '1630400094', name: 'Dulag' },
  { code: '1630400095', name: 'Florida' },
  { code: '1630400096', name: 'Nong-nong' },
  { code: '1630400097', name: 'Pagatpatan' },
  { code: '1630400098', name: 'Pangabugan' },
  { code: '1630400099', name: 'Salvacion' },
  { code: '1630400100', name: 'Santo Niño' },
  { code: '1630400101', name: 'Sumile' },
  { code: '1630400102', name: 'Don Francisco' },
  { code: '1630400103', name: 'Pigdaulan' },
];

const byCode = new Map(BUTUAN_BARANGAYS.map((b) => [b.code, b]));
export const findBarangay = (code: string | null | undefined): Barangay | undefined =>
  code ? byCode.get(code) : undefined;
export const isButuanBarangay = (code: string): boolean => byCode.has(code);
