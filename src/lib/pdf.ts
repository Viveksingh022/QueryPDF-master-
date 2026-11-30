import { Document } from "@langchain/core/documents";
import pdfParse from "pdf-parse/lib/pdf-parse.js";

export async function loadPdfPages(buffer: Buffer): Promise<Document[]> {
  const pages: string[] = [];
  await pdfParse(buffer, {
    pagerender: async (pageData: any) => {
      const content = await pageData.getTextContent({
        normalizeWhitespace: true,
        disableCombineTextItems: false,
      });
      const text = content.items.map((item: any) => item.str).join(" ");
      pages.push(text);
      return text;
    },
  });
  return pages.map(
    (text, i) => new Document({ pageContent: text, metadata: { page: i + 1 } })
  );
}