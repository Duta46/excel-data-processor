const ZIP_SIGNATURES = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
  [0x50, 0x4b, 0x07, 0x08],
];

const XLS_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export const MAX_EXCEL_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_EXCEL_AI_BYTES = 5 * 1024 * 1024;
export const MAX_EXCEL_TEXT_SHEETS = 5;
export const MAX_EXCEL_TEXT_ROWS_PER_SHEET = 200;
export const MAX_EXCEL_TEXT_CHARS = 20000;
export const EXCEL_UPLOAD_SIZE_LABEL = '10 MB';
export const EXCEL_AI_SIZE_LABEL = '5 MB';

const hasSignature = (bytes: Uint8Array, signature: number[]): boolean =>
  signature.every((value, index) => bytes[index] === value);

const hasAnyZipSignature = (bytes: Uint8Array): boolean =>
  ZIP_SIGNATURES.some(signature => hasSignature(bytes, signature));

const isExcelExtension = (fileName: string): boolean =>
  fileName.endsWith('.xlsx') || fileName.endsWith('.xls');

const getExpectedSignatureLabel = (fileName: string): string =>
  fileName.endsWith('.xlsx') ? 'ZIP workbook (.xlsx)' : 'OLE workbook (.xls)';

export async function readValidatedExcelFile(
  file: File,
  options?: {
    maxBytes?: number;
    maxBytesLabel?: string;
    contextLabel?: string;
  }
): Promise<ArrayBuffer> {
  const lowerName = file.name.toLowerCase();
  const maxBytes = options?.maxBytes ?? MAX_EXCEL_UPLOAD_BYTES;
  const maxBytesLabel = options?.maxBytesLabel ?? EXCEL_UPLOAD_SIZE_LABEL;
  const contextLabel = options?.contextLabel ?? 'File Excel';

  if (!isExcelExtension(lowerName)) {
    throw new Error(`${contextLabel} harus berformat .xls atau .xlsx.`);
  }

  if (file.size <= 0) {
    throw new Error(`${contextLabel} kosong atau rusak.`);
  }

  if (file.size > maxBytes) {
    throw new Error(`${contextLabel} melebihi batas ${maxBytesLabel}.`);
  }

  const headerBuffer = await file.slice(0, 8).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuffer);
  const hasValidSignature = lowerName.endsWith('.xlsx')
    ? hasAnyZipSignature(headerBytes)
    : hasSignature(headerBytes, XLS_SIGNATURE);

  if (!hasValidSignature) {
    throw new Error(
      `${contextLabel} tidak memiliki signature ${getExpectedSignatureLabel(lowerName)} yang valid.`
    );
  }

  return file.arrayBuffer();
}
