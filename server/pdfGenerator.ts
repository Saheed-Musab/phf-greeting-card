import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export interface PdfGreetingRecord {
  id: string;
  sender_name: string;
  recipient_name: string;
  greeting_message: string;
  sender_group?: string | null;
  recipient_group?: string | null;
  submitted_at: string;
  status?: string;
}

export type PdfCardLayout = 2 | 4;

export interface PdfExportOptions {
  layout: PdfCardLayout;
  title?: string;
  exportedAt?: string;
  logoPath?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// PMC'26 Official Palette
const EMERALD_DARK = '#022c22';
const EMERALD_MAIN = '#064e3b';
const EMERALD_SOFT = '#065f46';
const GOLD_MAIN = '#b45309';
const GOLD_BRIGHT = '#d97706';
const GOLD_LIGHT = '#fcd34d';
const IVORY = '#fdfbf5';
const WHITE = '#ffffff';
const TEXT_DARK = '#111827';
const TEXT_MUTED = '#4b5563';
const BORDER_SUBTLE = '#d6c7a1';

// A4 portrait dimensions in PDF points
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 28;
const MARGIN_Y = 28;

function resolveLogoBuffer(explicitPath?: string): Buffer | null {
  const candidates = [
    explicitPath,
    path.resolve(process.cwd(), 'public/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg'),
    path.resolve(__dirname, '../public/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg'),
    path.resolve(__dirname, 'public/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg'),
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p);
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function formatSubmissionDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Draw an understated 8-point Islamic geometric star (two overlapping rotated squares).
 */
function drawIslamicStar(
  doc: PDFKit.PDFDocument,
  cx: number,
  cy: number,
  radius: number,
  strokeColor: string,
  lineWidth = 0.6,
  opacity = 0.35
) {
  doc.save();
  doc.strokeOpacity(opacity);
  doc.lineWidth(lineWidth);
  doc.strokeColor(strokeColor);

  const s = radius * Math.SQRT2 * 0.68;
  // Square 1 (0 deg)
  doc.rect(cx - s / 2, cy - s / 2, s, s).stroke();
  // Square 2 (45 deg)
  doc.translate(cx, cy);
  doc.rotate(45);
  doc.rect(-s / 2, -s / 2, s, s).stroke();
  doc.restore();
}

/**
 * Subtle geometric diamond lattice in the header band.
 */
function drawHeaderPattern(doc: PDFKit.PDFDocument, x: number, y: number, w: number, h: number) {
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.strokeColor(GOLD_LIGHT);
  doc.strokeOpacity(0.11);
  doc.lineWidth(0.5);

  const step = 18;
  for (let gx = x - h; gx < x + w + h; gx += step) {
    doc.moveTo(gx, y).lineTo(gx + h, y + h).stroke();
    doc.moveTo(gx + h, y).lineTo(gx, y + h).stroke();
  }
  doc.restore();
}

/**
 * Choose the largest readable font size so the verbatim message fits cleanly inside boxHeight.
 */
function fitMessageFontSize(
  doc: PDFKit.PDFDocument,
  message: string,
  boxWidth: number,
  boxHeight: number,
  maxSize: number,
  minSize: number
): { fontSize: number; lineGap: number } {
  doc.font('Times-Italic');
  for (let size = maxSize; size >= minSize; size -= 0.5) {
    const lineGap = Math.max(1.5, size * 0.28);
    doc.fontSize(size);
    const measured = doc.heightOfString(message, {
      width: boxWidth,
      lineGap,
      align: 'center',
    });
    if (measured <= boxHeight) {
      return { fontSize: size, lineGap };
    }
  }
  return { fontSize: minSize, lineGap: Math.max(1.0, minSize * 0.2) };
}

function drawGreetingCard(
  doc: PDFKit.PDFDocument,
  greeting: PdfGreetingRecord,
  x: number,
  y: number,
  w: number,
  h: number,
  layout: PdfCardLayout,
  cardNumber: number,
  logoBuffer: Buffer | null
) {
  const isCompact = layout === 4;
  const cornerRadius = isCompact ? 10 : 12;
  const headerH = isCompact ? 50 : 60;
  const footerH = isCompact ? 48 : 54;
  const padX = isCompact ? 14 : 26;

  doc.save();

  // Outer card background & rounded clip
  doc.roundedRect(x, y, w, h, cornerRadius).fill(IVORY);
  doc.roundedRect(x, y, w, h, cornerRadius).clip();

  // Top Emerald Header Band
  doc.rect(x, y, w, headerH).fill(EMERALD_MAIN);
  drawHeaderPattern(doc, x, y, w, headerH);

  // Darker emerald accent bar + refined gold rule beneath header
  doc.rect(x, y + headerH - 4, w, 4).fill(EMERALD_DARK);
  doc.rect(x, y + headerH, w, 1.8).fill(GOLD_BRIGHT);

  // Decorative Islamic corner stars in header
  drawIslamicStar(doc, x + 16, y + headerH / 2, isCompact ? 9 : 11, GOLD_LIGHT, 0.7, 0.35);
  drawIslamicStar(doc, x + w - 16, y + headerH / 2, isCompact ? 9 : 11, GOLD_LIGHT, 0.7, 0.35);

  // Header Logo Medallion + Official Title
  const logoSize = isCompact ? 26 : 34;
  const logoX = isCompact ? x + 28 : x + padX + 10;
  const logoY = y + (headerH - 4 - logoSize) / 2;

  if (logoBuffer) {
    doc.save();
    doc.circle(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2 + 1.5).fill(GOLD_LIGHT);
    doc.circle(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2).clip();
    doc.image(logoBuffer, logoX, logoY, { width: logoSize, height: logoSize });
    doc.restore();
  } else {
    doc.save();
    doc.circle(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2).fill(EMERALD_DARK);
    doc.circle(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2).lineWidth(1).strokeColor(GOLD_LIGHT).stroke();
    doc.fillColor(GOLD_LIGHT).font('Helvetica-Bold').fontSize(isCompact ? 6.5 : 8);
    doc.text('PMC', logoX, logoY + logoSize / 2 - 4, { width: logoSize, align: 'center', lineBreak: false });
    doc.restore();
  }

  const titleX = logoX + logoSize + (isCompact ? 8 : 12);
  const titleW = x + w - titleX - (isCompact ? 26 : 36);
  doc.fillColor(GOLD_LIGHT)
    .font('Helvetica-Bold')
    .fontSize(isCompact ? 8.5 : 12.5)
    .text("PMC'26 DIGITAL GREETINGS", titleX, y + (isCompact ? 14 : 16), {
      width: titleW,
      align: isCompact ? 'left' : 'center',
      characterSpacing: isCompact ? 0.5 : 1.1,
      lineBreak: false,
    });
  doc.fillColor('#d1fae5')
    .font('Helvetica')
    .fontSize(isCompact ? 6 : 7.5)
    .text('Official Commemorative Greeting Card', titleX, y + (isCompact ? 28 : 34), {
      width: titleW,
      align: isCompact ? 'left' : 'center',
      lineBreak: false,
    });

  // Inner subtle ornamental frame around body
  const frameInset = isCompact ? 8 : 11;
  doc.roundedRect(
    x + frameInset,
    y + headerH + frameInset,
    w - frameInset * 2,
    h - headerH - frameInset * 2,
    cornerRadius - 4
  )
    .lineWidth(0.75)
    .strokeColor(BORDER_SUBTLE)
    .stroke();

  // Subtle corner Islamic stars inside body frame
  drawIslamicStar(doc, x + frameInset + 10, y + headerH + frameInset + 10, isCompact ? 5 : 6.5, GOLD_MAIN, 0.5, 0.25);
  drawIslamicStar(doc, x + w - frameInset - 10, y + headerH + frameInset + 10, isCompact ? 5 : 6.5, GOLD_MAIN, 0.5, 0.25);
  drawIslamicStar(doc, x + frameInset + 10, y + h - frameInset - 10, isCompact ? 5 : 6.5, GOLD_MAIN, 0.5, 0.25);
  drawIslamicStar(doc, x + w - frameInset - 10, y + h - frameInset - 10, isCompact ? 5 : 6.5, GOLD_MAIN, 0.5, 0.25);

  // Recipient Section (prominent)
  const contentW = w - padX * 2;
  let cursorY = y + headerH + (isCompact ? 16 : 20);

  doc.fillColor(GOLD_MAIN)
    .font('Helvetica-Bold')
    .fontSize(isCompact ? 6 : 7.5)
    .text('SPECIALLY PRESENTED TO', x + padX, cursorY, {
      width: contentW,
      align: 'center',
      characterSpacing: 1.2,
    });
  cursorY += isCompact ? 10 : 12;

  const recipientFontMax = isCompact ? 13 : 18;
  const recipientFontSize = greeting.recipient_name.length > 34 ? recipientFontMax - 3 : greeting.recipient_name.length > 24 ? recipientFontMax - 1.5 : recipientFontMax;
  doc.fillColor(EMERALD_DARK)
    .font('Times-Bold')
    .fontSize(recipientFontSize)
    .text(greeting.recipient_name, x + padX, cursorY, {
      width: contentW,
      align: 'center',
      ellipsis: true,
      lineBreak: true,
    });
  cursorY += doc.heightOfString(greeting.recipient_name, { width: contentW, align: 'center' }) + 1;

  if (greeting.recipient_group && greeting.recipient_group.trim()) {
    doc.fillColor(EMERALD_SOFT)
      .font('Helvetica')
      .fontSize(isCompact ? 7 : 8.5)
      .text(greeting.recipient_group.trim(), x + padX, cursorY, {
        width: contentW,
        align: 'center',
        lineBreak: false,
      });
    cursorY += isCompact ? 10 : 13;
  } else {
    cursorY += 4;
  }

  // Ornamental gold divider line
  const divW = isCompact ? 56 : 90;
  doc.moveTo(x + (w - divW) / 2, cursorY)
    .lineTo(x + (w + divW) / 2, cursorY)
    .lineWidth(0.9)
    .strokeColor(GOLD_BRIGHT)
    .stroke();
  cursorY += isCompact ? 8 : 11;

  // Message Panel (white with soft border)
  const footerTopY = y + h - footerH - frameInset;
  const msgPanelX = x + padX;
  const msgPanelW = contentW;
  const msgPanelH = Math.max(48, footerTopY - cursorY - 6);
  const msgPadX = isCompact ? 10 : 18;
  const msgPadY = isCompact ? 8 : 12;

  doc.roundedRect(msgPanelX, cursorY, msgPanelW, msgPanelH, 6)
    .fill(WHITE)
    .lineWidth(0.6)
    .strokeColor('#e5dec9')
    .stroke();

  // Verbatim message preserving punctuation and line breaks
  const innerMsgW = msgPanelW - msgPadX * 2;
  const innerMsgH = msgPanelH - msgPadY * 2;
  const verbatimMessage = greeting.greeting_message.replace(/\r\n/g, '\n');
  const { fontSize, lineGap } = fitMessageFontSize(
    doc,
    verbatimMessage,
    innerMsgW,
    innerMsgH,
    isCompact ? 10 : 12.5,
    isCompact ? 6.5 : 8
  );

  doc.font('Times-Italic').fontSize(fontSize);
  const measuredMsgH = doc.heightOfString(verbatimMessage, {
    width: innerMsgW,
    lineGap,
    align: 'center',
  });
  const msgTextY = cursorY + msgPadY + Math.max(0, (innerMsgH - measuredMsgH) / 2);

  doc.save();
  doc.rect(msgPanelX + msgPadX / 2, cursorY + 2, msgPanelW - msgPadX, msgPanelH - 4).clip();
  doc.fillColor(TEXT_DARK)
    .font('Times-Italic')
    .fontSize(fontSize)
    .text(verbatimMessage, msgPanelX + msgPadX, msgTextY, {
      width: innerMsgW,
      lineGap,
      align: 'center',
    });
  doc.restore();

  // Footer Section (Sender + Date + Identity Stamp)
  const senderTopY = footerTopY + 2;
  doc.moveTo(x + padX, senderTopY)
    .lineTo(x + w - padX, senderTopY)
    .lineWidth(0.5)
    .strokeColor(BORDER_SUBTLE)
    .stroke();

  doc.fillColor(GOLD_MAIN)
    .font('Helvetica-Bold')
    .fontSize(isCompact ? 5.5 : 6.5)
    .text('WITH WARM REGARDS FROM', x + padX, senderTopY + 6, {
      width: contentW,
      align: 'center',
      characterSpacing: 0.9,
      lineBreak: false,
    });

  const senderDisplay = greeting.sender_group && greeting.sender_group.trim()
    ? `${greeting.sender_name}  •  ${greeting.sender_group.trim()}`
    : greeting.sender_name;
  doc.fillColor(EMERALD_MAIN)
    .font('Helvetica-Bold')
    .fontSize(isCompact ? 8 : 10.5)
    .text(senderDisplay, x + padX, senderTopY + (isCompact ? 14 : 16), {
      width: contentW,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });

  const footerMetaY = y + h - frameInset - (isCompact ? 12 : 14);
  doc.fillColor(TEXT_MUTED)
    .font('Helvetica')
    .fontSize(isCompact ? 6 : 7)
    .text(`Submitted: ${formatSubmissionDate(greeting.submitted_at)}`, x + padX, footerMetaY, {
      width: contentW / 2,
      align: 'left',
      lineBreak: false,
    });
  doc.fillColor(GOLD_MAIN)
    .font('Helvetica-Bold')
    .fontSize(isCompact ? 6 : 7)
    .text(`PMC'26  •  Card #${cardNumber}`, x + padX + contentW / 2, footerMetaY, {
      width: contentW / 2,
      align: 'right',
      lineBreak: false,
    });

  doc.restore();

  // Outer card emerald/gold border drawn outside clip for crispness
  doc.roundedRect(x, y, w, h, cornerRadius)
    .lineWidth(1.2)
    .strokeColor(EMERALD_MAIN)
    .stroke();
}

/**
 * Generate a multi-page A4 PDF buffer containing professionally designed PMC'26 greeting cards.
 */
export async function generateGreetingsPdfBuffer(
  greetings: PdfGreetingRecord[],
  options: PdfExportOptions
): Promise<Buffer> {
  const layout: PdfCardLayout = options.layout === 4 ? 4 : 2;
  const logoBuffer = resolveLogoBuffer(options.logoPath);

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: false,
      size: 'A4',
      margin: 0,
      info: {
        Title: options.title || "PMC'26 Digital Greetings Collection",
        Author: "PMC'26 Digital Greetings Platform",
        Subject: 'Digital Greeting Cards',
        Creator: "PMC'26 Digital Greetings Platform",
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const cols = layout === 4 ? 2 : 1;
    const rows = 2;
    const gapX = layout === 4 ? 16 : 0;
    const gapY = layout === 4 ? 18 : 22;

    const usableW = PAGE_WIDTH - MARGIN_X * 2;
    const usableH = PAGE_HEIGHT - MARGIN_Y * 2;
    const cardW = (usableW - gapX * (cols - 1)) / cols;
    const cardH = (usableH - gapY * (rows - 1)) / rows;

    const totalPages = Math.ceil(greetings.length / layout);
    const exportedLabel = formatSubmissionDate(options.exportedAt || new Date().toISOString());

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      doc.addPage({ size: 'A4', margin: 0 });
      // Subtle warm white page background
      doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT).fill('#f8faf9');

      const startIdx = pageIdx * layout;
      const pageItems = greetings.slice(startIdx, startIdx + layout);

      for (let slotIdx = 0; slotIdx < pageItems.length; slotIdx++) {
        const col = slotIdx % cols;
        const row = Math.floor(slotIdx / cols);
        const cardX = MARGIN_X + col * (cardW + gapX);
        const cardY = MARGIN_Y + row * (cardH + gapY);
        drawGreetingCard(
          doc,
          pageItems[slotIdx],
          cardX,
          cardY,
          cardW,
          cardH,
          layout,
          startIdx + slotIdx + 1,
          logoBuffer
        );
      }

      // Subtle print page footer
      doc.fillColor('#6b7280')
        .font('Helvetica')
        .fontSize(6.5)
        .text(
          `PMC'26 Digital Greetings  •  Exported ${exportedLabel}  •  Page ${pageIdx + 1} of ${totalPages}`,
          MARGIN_X,
          PAGE_HEIGHT - 16,
          { width: usableW, align: 'center', lineBreak: false }
        );
    }

    doc.end();
  });
}
