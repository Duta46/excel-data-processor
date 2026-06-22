export type ExcelRow = unknown[] & {
  __searchContext?: string;
  __level?: number;
  __isVisible?: boolean;
  __isLeaf?: boolean;
  __path?: string;
  __hasChildren?: boolean;
  __isDataGroup?: boolean;
  __isGroup?: boolean;
  __isExpanded?: boolean;
  __paguRevisi?: number;
  __realisasi?: number;
  __persentaseRealisasi?: number;
  __sisaAnggaran?: number;
  __dataCount?: number;
  __fullSearchContext?: string;
};
export type ExcelData = ExcelRow[];

export interface BudgetAllocation {
  kode: string;
  uraian: string;
  jumlah: number;
}

export interface ActivityAttachment {
  attachmentId: string;
  activityId: string;
  fileName: string;
  storedFileName: string;
  filePath: string;
  uploadedAt: string;
}

export interface ActivityFollowUpItem {
  text: string;
  targetMonth: string;
}

export interface Activity {
  id: string;
  nama: string;
  category?: string;
  status?: string;
  lokasi?: string;
  penyelenggara?: string;
  keterangan?: string;
  tanggal_rencana?: string;
  tanggal_mulai?: string;
  tanggal_akhir?: string;
  waktu_mulai?: string;
  waktu_akhir?: string;
  tanggal_realisasi?: string;
  tujuan_kegiatan?: string;
  kl_unit_terkait?: string;
  penanggung_jawab?: string;
  capaian?: string;
  pending_issue?: string;
  rencana_tindak_lanjut?: string;
  tanggal_tindak_lanjut?: string;
  rtl_items?: ActivityFollowUpItem[];
  layanan?: string;
  komponen_kegiatan?: string;
  rb?: string;
  kesesuaian_pk?: string;
  alokasi_anggaran?: number | null;
  realisasi_anggaran?: number | null;
  allocations: BudgetAllocation[];
  attachments: ActivityAttachment[];
  // Admin-only fields (populated when admin views all activities)
  userName?: string | null;
  userEmail?: string | null;
  unitName?: string | null;
  unitId?: number | null;
  terlaksana?: string | null;
  included_in_rkb?: boolean;
  included_in_lkbb?: boolean;
}

export interface ProcessingResult {
  finalData: ExcelData;
  totals: number[];

  accountNameMap: Map<string, string>;
  reportDate?: string | null;
  reportType?: string | null;
  processedAt?: string | null;
  jumlahSeluruhnya?: {
    paguRevisi: number;
    realisasi: number;
    sisaAnggaran: number;
  } | null;
}

export interface AccountLevel7Data {
  kode: string;
  kodeLengkap?: string;
  uraian: string;
  pagu: number;
  realisasi: number;
  realisasiBulanIni: number;
  persentase: number;
  sisa: number;
}

export interface ProcessedResultRow {
  id: string;
  file_name: string | null;
  processed_data: ExcelData | null;
  totals: number[] | null;
  account_name_map: Record<string, string> | null;
  report_type: string | null;
  report_date: string | null;
  created_at: string;
  user_id: string;
}


export interface AiMessage {
  id: string;
  sender: 'user' | 'assistant';
  content: string;
  timestamp: string;
}
