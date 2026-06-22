export type PdfExtractionResult = {
    text: string;
    pageCount: number;
    pagesWithText: number;
};

export const extractTextFromPdfWithMeta = async (file: File): Promise<PdfExtractionResult> => {
    try {
        // Use pdfjs-dist for PDF text extraction
        // We use dynamic import for the worker to ensure it works in Vite
        const pdfjsLib = await import('pdfjs-dist/build/pdf.mjs');
        const workerSrcModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');

        // Ensure the worker version always matches the runtime library version
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrcModule.default;

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

        let fullText = '';
        const numPages = pdf.numPages;
        let pagesWithText = 0;

        for (let pageNum = 1; pageNum <= numPages; pageNum++) {
            const page = await pdf.getPage(pageNum);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map((item: any) => item.str).join(' ');
            if (pageText.trim()) {
                pagesWithText += 1;
            }
            fullText += pageText + '\n';
        }

        return {
            text: fullText.trim(),
            pageCount: numPages,
            pagesWithText,
        };
    } catch (error) {
        console.error('PDF extraction error:', error);
        throw new Error(
            'Gagal mengekstrak teks dari PDF. Pastikan file PDF tidak terenkripsi dan dapat dibaca.'
        );
    }
};

export const extractTextFromPdf = async (file: File): Promise<string> => {
    const result = await extractTextFromPdfWithMeta(file);
    return result.text;
};
