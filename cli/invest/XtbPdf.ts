import { defineService } from '@nzyme/ioc/Service.js';

import { XTB_PDF_PASSWORD } from '../secrets.js';

/** Reads the text of a PDF mailed by XTB; they are all encrypted with one password from its app. */
export type XtbPdfReader = (file: string) => string;

export const UmbraXtbPdf = defineService({
    name: 'UmbraXtbPdf',
    deps: { password: XTB_PDF_PASSWORD },
    setup:
        ({ password }): XtbPdfReader =>
        file => {
            const pdf = Bun.spawnSync(['pdftotext', '-layout', '-upw', password, file, '-']);
            if (pdf.exitCode !== 0) {
                // The message is pdftotext's own; it never holds the password, which is only an argument.
                throw new Error(`pdftotext failed: ${pdf.stderr.toString().trim()}`);
            }
            return pdf.stdout.toString();
        },
});
