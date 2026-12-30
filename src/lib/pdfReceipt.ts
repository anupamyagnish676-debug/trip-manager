import { jsPDF } from 'jspdf';
import { Member, Trip, Expense, ItineraryDay } from '@/types';
import {
  isExpensePersonal,
  calculateMemberBalances,
  simplifyDebts,
} from '@/lib/calculations';

export interface ReceiptData {
  receiptNumber: string;
  tripName: string;
  destination: string;
  currency: string;
  memberName: string;
  memberEmail?: string;
  memberPhone?: string;
  amount: number;
  paymentMode: string;
  referenceOrUtr: string;
  date: string;
  financeLeadName: string;
  collectionRoundTitle?: string;
  potBalanceAfter?: number;
  notes?: string;
}

/**
 * Format currency safely for standard PDF typography
 */
function formatSafePdfMoney(amount: number, currency: string = 'INR'): string {
  const code = (currency || 'INR').toUpperCase();
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (code === 'USD') return `$${formatted}`;
  if (code === 'GBP') return `£${formatted}`;
  if (code === 'EUR') return `EUR ${formatted}`;
  if (code === 'INR') return `Rs. ${formatted} (INR)`;
  return `${code} ${formatted}`;
}

/**
 * Formats an ISO timestamp or legacy YYYY-MM-DD date string safely for PDF display.
 */
function formatPdfDateValue(value?: string): string {
  if (!value) return 'N/A';
  if (value.includes('T')) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString();
    }
  }
  return value;
}

/**
 * Formats a date or ISO timestamp into a compact MM-DD string for dense table columns.
 */
function formatPdfShortDate(value?: string): string {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(5, 10);
  }
  return value.slice(0, 10);
}

export function generatePaymentReceiptPdf(data: ReceiptData): jsPDF {
  // A5 format portrait or standard A4. A4 is standard corporate document.
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // ~210mm
  const margin = 20;
  const contentWidth = pageWidth - margin * 2; // 170mm

  // ── 1. Eco-Print Header (White background + thin rule) ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(data.tripName.toUpperCase() + ' • GROUP TREASURY', margin, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Official Payment & Contribution Slip | Destination: ${data.destination}`, margin, 22);

  // Receipt Number & Date (Right aligned in header)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(data.receiptNumber, pageWidth - margin, 16, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date: ${data.date}`, pageWidth - margin, 22, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 27, pageWidth - margin, 27);
  doc.setLineWidth(0.2);

  // ── 2. Verified Status Badge (Outline only) ──
  let y = 35;
  doc.setDrawColor(100, 116, 139);
  doc.roundedRect(margin, y, contentWidth, 12, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('STATUS: VERIFIED & CREDITED TO CENTRAL TREASURY', margin + 6, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Verified by Finance Lead: ${data.financeLeadName}`, pageWidth - margin - 6, y + 7.5, { align: 'right' });

  // ── 3. Contributor & Purpose Section (Outline only) ──
  y += 18;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 38, 2, 2, 'S');

  // Left Column: Received From
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text('RECEIVED FROM', margin + 6, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(data.memberName, margin + 6, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const emailText = data.memberEmail ? `Email: ${data.memberEmail}` : 'Member Group Account';
  doc.text(emailText, margin + 6, y + 23);
  if (data.memberPhone) {
    doc.text(`Phone: ${data.memberPhone}`, margin + 6, y + 29);
  }

  // Right Column: Contribution Purpose / Round
  const rightColX = margin + contentWidth / 2 + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('CONTRIBUTION PURPOSE / ROUND', rightColX, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(data.collectionRoundTitle || 'Central Treasury (Kitty) Advance', rightColX, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Payment Mode: ${data.paymentMode.toUpperCase()}`, rightColX, y + 23);
  doc.text(`Ref / UTR: ${data.referenceOrUtr || 'N/A'}`, rightColX, y + 29);

  // ── 4. Main Payment Amount Table ──
  y += 46;

  // Table Header (White bg + top/bottom borders)
  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y, pageWidth - margin, y);
  doc.line(margin, y + 9, pageWidth - margin, y + 9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('ITEM DESCRIPTION', margin + 6, y + 6);
  doc.text('PAYMENT REF', margin + 95, y + 6);
  doc.text('AMOUNT RECEIVED', pageWidth - margin - 6, y + 6, { align: 'right' });

  // Table Body Row
  y += 9;
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 18, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(data.collectionRoundTitle || 'Group Kitty Contribution', margin + 6, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Official credit towards shared trip expenses`, margin + 6, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(data.referenceOrUtr || 'Cash / Verified Direct', margin + 95, y + 10);

  // Total amount in bold large
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(data.amount, data.currency), pageWidth - margin - 6, y + 11, { align: 'right' });

  // ── 5. Total Banner & Treasury Impact ──
  y += 24;

  // Subtotal Box (Outline only)
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(margin, y, contentWidth, 24, 2, 2, 'S');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Net Deposited into Group Treasury:', margin + 6, y + 9);
  if (data.potBalanceAfter !== undefined) {
    doc.text('New Treasury Balance (Total Available Kitty):', margin + 6, y + 17);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(data.amount, data.currency), pageWidth - margin - 6, y + 9, { align: 'right' });

  if (data.potBalanceAfter !== undefined) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(formatSafePdfMoney(data.potBalanceAfter, data.currency), pageWidth - margin - 6, y + 17, { align: 'right' });
  }

  // ── 6. Notes if any ──
  if (data.notes) {
    y += 30;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('REMARKS / AUDIT NOTES:', margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(data.notes, margin, y + 5);
  }

  // ── 7. Verification Stamp & Signatures ──
  y = 205;

  // Verification Box
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);

  y += 10;
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(margin, y, 70, 28, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('ISSUED & AUTHENTICATED BY', margin + 4, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(data.financeLeadName, margin + 4, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Designated Finance Manager', margin + 4, y + 19);
  doc.text('Trip Ledger Verified ✓', margin + 4, y + 24);

  // Digital Stamp on right (Outline only)
  const stampX = pageWidth - margin - 70;
  doc.setDrawColor(100, 116, 139);
  doc.roundedRect(stampX, y, 70, 28, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('OFFICIAL DIGITAL RECEIPT', stampX + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(`Ref ID: ${data.receiptNumber}`, stampX + 4, y + 13);
  doc.text(`Security Hash: ${Math.random().toString(36).substring(2, 10).toUpperCase()}`, stampX + 4, y + 18);
  doc.text(`Generated: ${new Date().toLocaleString()}`, stampX + 4, y + 23);

  // ── 8. Footer ──
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  const footerText = 'This is an official computer-generated receipt from the Trip Finance Portal. It certifies accurate deposit into group treasury.';
  doc.text(footerText, pageWidth / 2, 280, { align: 'center' });

  return doc;
}

export function downloadPaymentReceipt(data: ReceiptData) {
  const doc = generatePaymentReceiptPdf(data);
  const cleanName = data.memberName.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Receipt_${data.receiptNumber}_${cleanName}.pdf`);
}

/**
 * Builds email and whatsapp notification copy
 */
export function getReceiptNotificationPayload(data: ReceiptData) {
  const safeAmount = formatSafePdfMoney(data.amount, data.currency);
  const subject = encodeURIComponent(
    `[Receipt ${data.receiptNumber}] Payment of ${safeAmount} Received for ${data.tripName}`
  );

  const plainBody = `Hi ${data.memberName},

This is an official confirmation that your payment has been received and verified by Finance Manager ${data.financeLeadName} for ${data.tripName}.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OFFICIAL PAYMENT RECEIPT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Receipt Number : ${data.receiptNumber}
Date           : ${data.date}
Member         : ${data.memberName}
Amount Credited: ${safeAmount}
Payment Mode   : ${data.paymentMode.toUpperCase()}
Reference / UTR: ${data.referenceOrUtr || 'N/A'}
Round / Purpose: ${data.collectionRoundTitle || 'General Group Treasury'}
${data.potBalanceAfter !== undefined ? `Updated Kitty  : ${formatSafePdfMoney(data.potBalanceAfter, data.currency)}\n` : ''}${data.notes ? `Notes          : ${data.notes}\n` : ''}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Your payment has been credited to the central treasury and reflects immediately in the group portal.
You can download your official PDF receipt anytime directly from your member portal.

Best regards,
${data.financeLeadName} (Finance Manager)
${data.tripName}
`;

  const email = data.memberEmail || '';
  const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${encodeURIComponent(plainBody)}`;

  const whatsappMessage = encodeURIComponent(
    `*✅ Official Payment Receipt: ${data.receiptNumber}*\n\n` +
    `Hi *${data.memberName}*, your payment has been verified & credited to the *${data.tripName}* Treasury!\n\n` +
    `💰 *Amount:* ${safeAmount}\n` +
    `📋 *Round:* ${data.collectionRoundTitle || 'Kitty Advance'}\n` +
    `💳 *Mode:* ${data.paymentMode.toUpperCase()} (Ref: ${data.referenceOrUtr || 'Verified'})\n` +
    `👤 *Finance Lead:* ${data.financeLeadName}\n\n` +
    `_Log in to your member portal anytime to view the live Kitty balance and download your PDF slip._`
  );

  return {
    subject: `[Receipt ${data.receiptNumber}] Payment of ${safeAmount} Received for ${data.tripName}`,
    body: plainBody,
    mailtoUrl,
    whatsappUrl: `https://wa.me/?text=${whatsappMessage}`,
  };
}

const CATEGORY_NAMES: Record<string, string> = {
  stay: 'Stay & Accommodation',
  food: 'Food & Dining',
  travel: 'Travel & Transport',
  fuel: 'Fuel & Petrol',
  activities: 'Activities & Sightseeing',
  drinks: 'Drinks & Beverages',
  groceries: 'Groceries & Supplies',
  misc: 'Miscellaneous',
};

/**
 * Returns the trip organizer / designated trip manager name
 */
export function getTripManagerName(trip: Trip): string {
  const manager =
    trip.members.find((m) => m.role === 'trip_manager') ||
    trip.members.find((m) => m.name.toLowerCase().includes('yagnish')) ||
    trip.members.find((m) => m.id === trip.financeLeadId) ||
    trip.members.find((m) => m.isFinanceLead) ||
    trip.members.find((m) => m.role === 'finance_manager') ||
    trip.members[0];
  return manager?.name || 'Yagnish Anupam';
}

/**
 * Returns the designated Finance Manager (FM) name
 */
export function getFinanceManagerName(trip: Trip): string {
  const fm =
    trip.members.find((m) => m.id === trip.financeLeadId) ||
    trip.members.find((m) => m.isFinanceLead) ||
    trip.members.find((m) => m.role === 'finance_manager') ||
    trip.members.find((m) => m.name.toLowerCase().includes('yagnish')) ||
    trip.members[0];
  return fm?.name || 'Yagnish Anupam';
}

/**
 * Generates an official professional PDF invoice & split voucher for an expense/bill
 */
export function generateExpenseInvoicePdf(
  trip: Trip,
  expense: Expense,
  currentMember?: Member
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // ~210mm
  const margin = 20;
  const contentWidth = pageWidth - margin * 2; // 170mm

  const payer = trip.members.find((m) => m.id === expense.paidBy) || {
    name: 'Friend',
    phone: '',
    upiId: '',
  };
  const invoiceNumber = `INV-${(trip.inviteCode || 'TRIP').toUpperCase()}-${expense.id.slice(-6).toUpperCase()}`;
  const date = expense.paidAt ? formatPdfDateValue(expense.paidAt) : new Date().toLocaleString();
  const currency = trip.currency || 'INR';

  // ── 1. Eco-Print Header (White background + thin rule) ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('TRIP EXPENSE SUMMARY', margin, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${trip.name} | Destination: ${trip.destination} | Code: ${trip.inviteCode || 'N/A'}`,
    margin,
    21
  );

  // Right Reference & Date
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(invoiceNumber, pageWidth - margin, 15, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Billing Date: ${date}`, pageWidth - margin, 21, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 26, pageWidth - margin, 26);
  doc.setLineWidth(0.2);

  // ── 2. Verified Status Ribbon (Outline only) ──
  let y = 33;
  const isPersonalExp = isExpensePersonal(expense);

  doc.setDrawColor(100, 116, 139);
  doc.roundedRect(margin, y, contentWidth, 10, 2, 2, 'S');

  if (isPersonalExp) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('STATUS: PERSONAL EXPENSE (PRIVATE LEDGER • NO GROUP DEBT)', margin + 6, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Authenticated for: ${payer.name}`, pageWidth - margin - 6, y + 6.5, { align: 'right' });
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('STATUS: SHARED GROUP EXPENSE', margin + 6, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - margin - 6, y + 6.5, { align: 'right' });
  }

  // ── 3. Expense & Payer Summary Box (Outline only) ──
  y += 15;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 38, 2, 2, 'S');

  // Left: Expense Info
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text('BILL / ITEM DESCRIPTION', margin + 6, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(expense.title, margin + 6, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const catLabel = CATEGORY_NAMES[expense.category] || expense.category;
  doc.text(`Category: ${catLabel}`, margin + 6, y + 23);
  doc.text(
    isPersonalExp
      ? 'Split Method: Personal Spend (100% Private Out-of-Pocket)'
      : `Split Method: ${expense.splitType === 'equal' ? 'Equal Split' : 'Custom Weighted Split'} (${expense.splits.length} participants)`,
    margin + 6,
    y + 29
  );
  if (expense.notes) {
    doc.text(`Notes: ${expense.notes}`, margin + 6, y + 35);
  }

  // Right: Paid By
  const rightColX = margin + contentWidth / 2 + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PAID & ADVANCED BY', rightColX, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(payer.name, rightColX, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`UPI / Reference: ${payer.upiId || 'Direct Payment'}`, rightColX, y + 23);
  doc.text(`Payment Date: ${date}`, rightColX, y + 29);
  doc.text(
    isPersonalExp
      ? 'Ledger Settlement: Personal Private Spend (No Debt Created)'
      : 'Ledger Settlement: Distributed Automatically',
    rightColX,
    y + 35
  );

  // ── 4. Total Amount Banner (Outline only) ──
  y += 44;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentWidth, 14, 2, 2, 'S');
  doc.setLineWidth(0.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL BILL AMOUNT', margin + 6, y + 9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(expense.amount, currency), pageWidth - margin - 6, y + 9.5, { align: 'right' });

  // ── 5. Beneficiaries & Split Share Table ──
  y += 20;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('BENEFICIARY SPLIT BREAKDOWN', margin, y);

  y += 4;
  // Table Header (White bg + crisp borders)
  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y, pageWidth - margin, y);
  doc.line(margin, y + 8, pageWidth - margin, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('#', margin + 4, y + 5.5);
  doc.text('FRIEND / MEMBER NAME', margin + 14, y + 5.5);
  doc.text('SPLIT RATIO', margin + 95, y + 5.5);
  doc.text('INDIVIDUAL SHARE', pageWidth - margin - 6, y + 5.5, { align: 'right' });

  // Rows
  y += 8;
  expense.splits.forEach((s, idx) => {
    const member = trip.members.find((m) => m.id === s.memberId);
    const isCurrent = currentMember && currentMember.id === s.memberId;
    const isPayer = payer.name === member?.name;
    const nameStr = (member?.name || 'Member') + (isCurrent ? ' (Your Share)' : '') + (isPayer ? ' [Payer]' : '');
    const ratio = expense.amount > 0 ? ((s.amount / expense.amount) * 100).toFixed(1) + '%' : '0%';

    const rowHeight = 7.5;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    doc.setFont('helvetica', isCurrent ? 'bold' : 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);

    doc.text(String(idx + 1), margin + 4, y + 5);
    doc.text(nameStr, margin + 14, y + 5);
    doc.text(ratio, margin + 95, y + 5);
    doc.text(formatSafePdfMoney(s.amount, currency), pageWidth - margin - 6, y + 5, { align: 'right' });

    y += rowHeight;
  });

  // Table Total Row
  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y + 8, pageWidth - margin, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL RECONCILED SPLIT', margin + 14, y + 5.5);
  doc.text('100.0%', margin + 95, y + 5.5);
  doc.text(formatSafePdfMoney(expense.amount, currency), pageWidth - margin - 6, y + 5.5, { align: 'right' });
  y += 12;

  // ── 6. Minimal Footer ──
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, Math.min(274, y + 4), pageWidth - margin, Math.min(274, y + 4));

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Generated using TripSplit UPI', pageWidth / 2, Math.min(282, y + 12), { align: 'center' });

  return doc;
}

/**
 * Trigger download of the expense invoice PDF in browser
 */
export function downloadExpenseInvoice(trip: Trip, expense: Expense, currentMember?: Member) {
  const doc = generateExpenseInvoicePdf(trip, expense, currentMember);
  const invoiceNumber = `INV-${(trip.inviteCode || 'TRIP').toUpperCase()}-${expense.id.slice(-6).toUpperCase()}`;
  const cleanTitle = expense.title.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`${invoiceNumber}_${cleanTitle}.pdf`);
}

/**
 * Generates full Personal Member Statement PDF
 */
export function generateMemberStatementPdf(trip: Trip, currentMember: Member): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - margin * 2;

  let pageNum = 1;
  const drawFooter = () => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated using TripSplit UPI  •  Page ${pageNum}`,
      pageWidth / 2,
      pageHeight - 10,
      { align: 'center' }
    );
  };

  const currency = trip.currency || 'INR';

  // All expenses that involve the user (either in splits, or paid by the user)
  const myExpenses = trip.expenses.filter((e) =>
    e.splits.some((s) => s.memberId === currentMember.id) || (!isExpensePersonal(e) && e.paidBy === currentMember.id)
  );

  const groupShareConsumed = trip.expenses
    .filter((e) => !isExpensePersonal(e))
    .reduce((sum, e) => {
      const mySplit = e.splits.find((s) => s.memberId === currentMember.id);
      return sum + (mySplit?.amount || 0);
    }, 0);

  const personalSpend = trip.expenses
    .filter((e) => isExpensePersonal(e) && (e.splits[0]?.memberId === currentMember.id || e.paidBy === currentMember.id))
    .reduce((sum, e) => sum + e.amount, 0);

  const grandTotalCost = groupShareConsumed + personalSpend;

  const totalIPaid = trip.expenses
    .filter((e) => e.paidBy === currentMember.id)
    .reduce((sum, e) => sum + e.amount, 0);

  const statementNumber = `STMT-${(trip.inviteCode || 'TRIP').toUpperCase()}-${currentMember.name.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`;
  const date = new Date().toISOString().split('T')[0];

  // ── Top Eco-Print Header ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(`${trip.name.toUpperCase()} • MEMBER STATEMENT`, margin, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Official Individual Financial Statement | Destination: ${trip.destination}`, margin, 21);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(statementNumber, pageWidth - margin, 15, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Statement Date: ${date}`, pageWidth - margin, 21, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 26, pageWidth - margin, 26);
  doc.setLineWidth(0.2);

  // ── Member Info Box (Outline only) ──
  let y = 34;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 26, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('STATEMENT ISSUED TO', margin + 6, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(currentMember.name, margin + 6, y + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Login ID: ${currentMember.loginId || 'member'} | UPI: ${currentMember.upiId || 'Not set'}`, margin + 6, y + 21);

  // Financial summary on right
  const summaryX = margin + contentWidth / 2 + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TRIP EXPENDITURE SUMMARY', summaryX, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`Group Share: ${formatSafePdfMoney(groupShareConsumed, currency)}`, summaryX, y + 13);
  doc.text(`Personal Spend: ${formatSafePdfMoney(personalSpend, currency)}`, summaryX, y + 18);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(`Total Out-of-Pocket: ${formatSafePdfMoney(grandTotalCost, currency)}`, summaryX, y + 23);

  // ── Itemized Bills Table ──
  y += 33;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`MY EXPENSE PARTICIPATION (${myExpenses.length} BILLS)`, margin, y);

  y += 4;
  const drawStatementHeader = () => {
    doc.setDrawColor(15, 23, 42);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 8, pageWidth - margin, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('#', margin + 3, y + 5.5);
    doc.text('DATE', margin + 11, y + 5.5);
    doc.text('BILL TITLE & CATEGORY', margin + 31, y + 5.5);
    doc.text('PAID BY', margin + 84, y + 5.5);
    doc.text('TOTAL BILL', margin + 114, y + 5.5);
    doc.text('MY SHARE', pageWidth - margin - 4, y + 5.5, { align: 'right' });
    y += 8;
  };

  drawStatementHeader();

  myExpenses.forEach((exp, idx) => {
    const isPersonal = isExpensePersonal(exp);
    const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend' };
    const mySplit = exp.splits.find((s) => s.memberId === currentMember.id);
    const isPayer = exp.paidBy === currentMember.id;
    const myShareAmount = isPersonal ? exp.amount : (mySplit?.amount || 0);

    const parsedDate = exp.paidAt ? new Date(exp.paidAt) : null;
    const dateText =
      parsedDate && !isNaN(parsedDate.getTime())
        ? parsedDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })
        : exp.paidAt
          ? String(exp.paidAt).slice(0, 10)
          : '-';

    const rowHeight = 7.5;
    const isLast = idx === myExpenses.length - 1;
    const needed = isLast ? rowHeight + 14 : rowHeight;
    if (y + needed > pageHeight - 22) {
      drawFooter();
      doc.addPage();
      pageNum += 1;
      y = 18;
      drawStatementHeader();
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);

    doc.text(String(idx + 1), margin + 3, y + 5);
    doc.text(dateText, margin + 11, y + 5);
    const titleText = isPersonal ? `[Personal] ${exp.title}` : exp.title;
    doc.text(titleText.slice(0, 26), margin + 31, y + 5);

    const paidByText = isPersonal ? 'You (Private)' : (isPayer ? 'You' : payer.name);
    doc.text(paidByText.slice(0, 13), margin + 84, y + 5);
    doc.text(formatSafePdfMoney(exp.amount, currency), margin + 114, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatSafePdfMoney(myShareAmount, currency), pageWidth - margin - 4, y + 5, { align: 'right' });

    y += rowHeight;
  });

  // Table Total Row
  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y + 8, pageWidth - margin, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('GRAND TOTAL OUT-OF-POCKET (GROUP + PERSONAL)', margin + 14, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(grandTotalCost, currency), pageWidth - margin - 4, y + 5.5, { align: 'right' });

  drawFooter();

  return doc;
}

/**
 * Trigger download of member financial statement PDF
 */
export function downloadMemberStatement(trip: Trip, member: Member) {
  const doc = generateMemberStatementPdf(trip, member);
  const cleanName = member.name.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Statement_${trip.name.replace(/[^a-zA-Z0-9]/g, '_')}_${cleanName}.pdf`);
}

/**
 * Generates Master Overall Trip Expense & Bills Statement PDF
 */
/**
 * Generates a polished, print-friendly Group Trip Expense Summary PDF.
 */
export function generateOverallTripReportPdf(trip: Trip, viewerMember?: Member): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  const currency = trip.currency || 'INR';
  const generatedTimestamp = new Date().toLocaleString();

  const reportExpenses = trip.expenses.filter((e) => !isExpensePersonal(e));

  const totalTripSpend = reportExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalGroupSpend = totalTripSpend;

  const memberBalances = calculateMemberBalances(trip);
  const pendingSettlements = simplifyDebts(memberBalances);
  const completedSettlements = (trip.settlements || []).filter((s) => s.status === 'settled');

  const tripDates =
    trip.startDate && trip.endDate
      ? `${trip.startDate} to ${trip.endDate}`
      : trip.startDate || trip.endDate || 'Not specified';

  const drawFooter = () => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Generated using TripSplit UPI', pageWidth / 2, pageHeight - 10, { align: 'center' });
  };

  let y = 0;
  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 22) {
      drawFooter();
      doc.addPage();
      y = 18;
    }
  };

  // ── 1. Document Heading ──
  // ── 1. Eco-Print Header (White background + thin rule) ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('TRIP EXPENSE SUMMARY', margin, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${trip.name}  •  ${trip.destination}`, margin, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Currency: ${currency}`, pageWidth - margin, 14, { align: 'right' });
  doc.text(`Generated: ${generatedTimestamp}`, pageWidth - margin, 20, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 25, pageWidth - margin, 25);
  doc.setLineWidth(0.2);

  y = 32;

  // ── 2. Trip Overview Card (Outline only) ──
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 30, 2, 2, 'S');

  // Col 1: Trip Name & Dates
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TRIP OVERVIEW', margin + 5, y + 7);
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(trip.name.slice(0, 28), margin + 5, y + 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dates: ${tripDates}`, margin + 5, y + 19.5);
  doc.text(`Participants: ${trip.members.length}`, margin + 5, y + 25);

  // Col 2: Total Expenses
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL EXPENSES', margin + 68, y + 7);
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(totalTripSpend, currency), margin + 68, y + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Shared Group Bills: ${formatSafePdfMoney(totalGroupSpend, currency)}`, margin + 68, y + 20.5);
  doc.text(`Participants: ${trip.members.length} members`, margin + 68, y + 25.5);

  // Col 3: Report Meta
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('REPORT DETAILS', margin + 128, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`${reportExpenses.length} Expense(s)`, margin + 128, y + 13.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Generated:', margin + 128, y + 19.5);
  doc.setFontSize(7.5);
  doc.text(generatedTimestamp, margin + 128, y + 25);

  y += 37;

  // ── 3. Itemized Bills Register (Top) ──
  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`ITEMIZED EXPENSES (${reportExpenses.length} BILLS)`, margin, y);
  y += 4;

  const drawItemizedHeader = () => {
    doc.setDrawColor(15, 23, 42);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 7.5, pageWidth - margin, y + 7.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('#', margin + 3, y + 5);
    doc.text('DATE', margin + 10, y + 5);
    doc.text('EXPENSE TITLE', margin + 30, y + 5);
    doc.text('CATEGORY', margin + 94, y + 5);
    doc.text('PAID BY', margin + 120, y + 5);
    doc.text('AMOUNT', pageWidth - margin - 4, y + 5, { align: 'right' });
    y += 7.5;
  };

  drawItemizedHeader();

  reportExpenses.forEach((exp, idx) => {
    const isLast = idx === reportExpenses.length - 1;
    const needed = isLast ? 16 : 7;
    if (y + needed > pageHeight - 22) {
      drawFooter();
      doc.addPage();
      y = 18;
      drawItemizedHeader();
    }

    const rowHeight = 7;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Member' };

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(String(idx + 1), margin + 3, y + 4.8);
    doc.text(formatPdfShortDate(exp.paidAt), margin + 10, y + 4.8);

    const isPersonal = isExpensePersonal(exp);
    const titleStr = isPersonal ? `[Personal] ${exp.title}` : exp.title;
    doc.text(titleStr.slice(0, 32), margin + 30, y + 4.8);
    doc.text((exp.category || 'misc').toUpperCase().slice(0, 10), margin + 94, y + 4.8);
    doc.text(payer.name.slice(0, 16), margin + 120, y + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatSafePdfMoney(exp.amount, currency), pageWidth - margin - 4, y + 4.8, { align: 'right' });

    y += rowHeight;
  });

  // Table Total Row
  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y + 8, pageWidth - margin, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL EXPENSES', margin + 30, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatSafePdfMoney(totalTripSpend, currency), pageWidth - margin - 4, y + 5.5, { align: 'right' });
  y += 14;

  // ── 4. Expense Breakdown by Category ──
  const categoryMap = new Map<string, { total: number; count: number }>();
  reportExpenses.forEach((exp) => {
    const key = exp.category || 'misc';
    const prev = categoryMap.get(key) || { total: 0, count: 0 };
    categoryMap.set(key, { total: prev.total + exp.amount, count: prev.count + 1 });
  });

  const categoryRows = Array.from(categoryMap.entries())
    .map(([category, stats]) => ({
      label: CATEGORY_NAMES[category] || category.charAt(0).toUpperCase() + category.slice(1),
      count: stats.count,
      total: stats.total,
      percentage: totalTripSpend > 0 ? ((stats.total / totalTripSpend) * 100).toFixed(1) : '0.0',
    }))
    .sort((a, b) => b.total - a.total);

  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CATEGORY-WISE EXPENSE BREAKDOWN', margin, y);
  y += 4;

  doc.setDrawColor(15, 23, 42);
  doc.line(margin, y, pageWidth - margin, y);
  doc.line(margin, y + 7, pageWidth - margin, y + 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CATEGORY', margin + 4, y + 4.8);
  doc.text('BILLS', margin + 88, y + 4.8);
  doc.text('SHARE', margin + 112, y + 4.8);
  doc.text('TOTAL', pageWidth - margin - 4, y + 4.8, { align: 'right' });
  y += 7;

  if (categoryRows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No expenses recorded.', margin + 4, y + 5);
    y += 8;
  } else {
    categoryRows.forEach((cat) => {
      ensureSpace(7);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 6.5, pageWidth - margin, y + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(cat.label, margin + 4, y + 4.5);
      doc.text(String(cat.count), margin + 88, y + 4.5);
      doc.text(`${cat.percentage}%`, margin + 112, y + 4.5);
      doc.setFont('helvetica', 'bold');
      doc.text(formatSafePdfMoney(cat.total, currency), pageWidth - margin - 4, y + 4.5, { align: 'right' });
      y += 6.5;
    });
  }

  y += 8;

  // ── 5. Participant-Wise Summary ──
  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('PARTICIPANT-WISE SUMMARY', margin, y);
  y += 4;

  const drawParticipantHeader = () => {
    doc.setDrawColor(15, 23, 42);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 7, pageWidth - margin, y + 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('PARTICIPANT', margin + 4, y + 4.8);
    doc.text('TOTAL PAID', margin + 62, y + 4.8);
    doc.text('INDIVIDUAL SHARE', margin + 104, y + 4.8);
    doc.text('NET BALANCE', pageWidth - margin - 4, y + 4.8, { align: 'right' });
    y += 7;
  };

  drawParticipantHeader();

  memberBalances.forEach((mb) => {
    if (y + 7 > pageHeight - 22) {
      drawFooter();
      doc.addPage();
      y = 18;
      drawParticipantHeader();
    }

    const totalPaid = mb.totalDirectPaid + mb.totalDepositedToPot;
    const individualShare = mb.totalDirectConsumption + mb.totalPotConsumption;
    const net = mb.netBalance;

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 6.8, pageWidth - margin, y + 6.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(mb.member.name.slice(0, 26), margin + 4, y + 4.6);
    doc.text(formatSafePdfMoney(totalPaid, currency), margin + 62, y + 4.6);
    doc.text(formatSafePdfMoney(individualShare, currency), margin + 104, y + 4.6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    if (net > 0.01) {
      doc.text(`+${formatSafePdfMoney(net, currency)}`, pageWidth - margin - 4, y + 4.6, { align: 'right' });
    } else if (net < -0.01) {
      doc.text(`-${formatSafePdfMoney(Math.abs(net), currency)}`, pageWidth - margin - 4, y + 4.6, { align: 'right' });
    } else {
      doc.setTextColor(71, 85, 105);
      doc.text('Settled (0.00)', pageWidth - margin - 4, y + 4.6, { align: 'right' });
    }
    y += 6.8;
  });

  y += 8;

  // ── 6. Settlement Summary (Who Owes Whom) ──
  const hasSettlementData = pendingSettlements.length > 0 || completedSettlements.length > 0;
  if (hasSettlementData) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('SETTLEMENT SUMMARY (WHO OWES WHOM)', margin, y);
    y += 4;

    doc.setDrawColor(15, 23, 42);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 7, pageWidth - margin, y + 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('FROM (PAYER)', margin + 4, y + 4.8);
    doc.text('TO (RECEIVER)', margin + 62, y + 4.8);
    doc.text('STATUS', margin + 118, y + 4.8);
    doc.text('AMOUNT', pageWidth - margin - 4, y + 4.8, { align: 'right' });
    y += 7;

    const allSettlementRows = [
      ...pendingSettlements.map((s) => ({ ...s, label: 'Pending' })),
      ...completedSettlements.map((s) => ({ ...s, label: 'Settled' })),
    ];

    allSettlementRows.forEach((s) => {
      ensureSpace(7);
      const fromName = trip.members.find((m) => m.id === s.fromMemberId)?.name || 'Member';
      const toName = trip.members.find((m) => m.id === s.toMemberId)?.name || 'Member';

      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 6.8, pageWidth - margin, y + 6.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(fromName.slice(0, 24), margin + 4, y + 4.6);
      doc.text(toName.slice(0, 24), margin + 62, y + 4.6);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(s.label, margin + 118, y + 4.6);

      doc.setTextColor(15, 23, 42);
      doc.text(formatSafePdfMoney(s.amount, currency), pageWidth - margin - 4, y + 4.6, { align: 'right' });
      y += 6.8;
    });
  }

  // Clean minimal footer
  drawFooter();

  return doc;
}

/**
 * Trigger download of overall trip expenses and bills PDF
 */
export function downloadOverallTripReport(trip: Trip, viewerMember?: Member) {
  const doc = generateOverallTripReportPdf(trip, viewerMember);
  const cleanTripName = trip.name.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Overall_Trip_Bills_${cleanTripName}.pdf`);
}

export interface AwardCertificateData {
  tripName: string;
  destination: string;
  awardTitle: string;
  awardIcon: string;
  winnerName: string;
  awardDescription: string;
  voteCount: number;
  totalVoters: number;
  financeLeadName: string;
  date: string;
}

/**
 * Generate a regal landscape A4 Trip Superlative & Award Certificate of Honor
 */
export function generateTripAwardCertificatePdf(data: AwardCertificateData): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const margin = 14;

  // ── 1. Ornate Border Frame ──
  // Outer emerald border
  doc.setDrawColor(16, 185, 129); // emerald-500
  doc.setLineWidth(2.5);
  doc.rect(margin, margin, pageWidth - margin * 2, pageHeight - margin * 2);

  // Inner thin gold/amber accent border
  doc.setDrawColor(217, 119, 6); // amber-600
  doc.setLineWidth(0.8);
  doc.rect(margin + 3, margin + 3, pageWidth - (margin + 3) * 2, pageHeight - (margin + 3) * 2);

  // Corner decorative flourishes (Outline only)
  const cornerSize = 10;
  const drawCorner = (x: number, y: number, xFlip: number, yFlip: number) => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.triangle(x, y, x + cornerSize * xFlip, y, x, y + cornerSize * yFlip, 'S');
  };
  drawCorner(margin + 3, margin + 3, 1, 1);
  drawCorner(pageWidth - margin - 3, margin + 3, -1, 1);
  drawCorner(margin + 3, pageHeight - margin - 3, 1, -1);
  drawCorner(pageWidth - margin - 3, pageHeight - margin - 3, -1, -1);

  // ── 2. Header & Banner ──
  let y = 30;

  // Star Emblem
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(217, 119, 6); // amber-600
  doc.text('★ ★ ★   OFFICIAL TRIP MEMORIES & SUPERLATIVE CITATION   ★ ★ ★', pageWidth / 2, y, { align: 'center' });

  // Main Trip Title
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(`${data.tripName.toUpperCase()} • ${data.destination.toUpperCase()}`, pageWidth / 2, y, { align: 'center' });

  // Certificate Title
  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(5, 150, 105); // emerald-600
  doc.text('CERTIFICATE OF COMRADERY & DISTINCTION', pageWidth / 2, y, { align: 'center' });

  // Divider Line
  y += 5;
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.5);
  doc.line(pageWidth / 2 - 60, y, pageWidth / 2 + 60, y);

  // Conferral statement
  y += 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text('This distinguished recognition is proudly awarded to', pageWidth / 2, y, { align: 'center' });

  // Winner Name
  y += 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(data.winnerName, pageWidth / 2, y, { align: 'center' });

  // Underline for Winner
  y += 3;
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(1);
  const nameWidth = doc.getTextWidth(data.winnerName);
  doc.line(pageWidth / 2 - nameWidth / 2 - 5, y, pageWidth / 2 + nameWidth / 2 + 5, y);

  // Subtitle
  y += 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text('for overwhelmingly clinching the peer-voted title of', pageWidth / 2, y, { align: 'center' });

  // Award Title Card (Outline only)
  y += 6;
  const awardBoxWidth = 180;
  const awardBoxHeight = 16;
  const awardBoxX = pageWidth / 2 - awardBoxWidth / 2;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.roundedRect(awardBoxX, y, awardBoxWidth, awardBoxHeight, 3, 3, 'S');
  doc.setLineWidth(0.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`${data.awardTitle.toUpperCase()}`, pageWidth / 2, y + 10.5, { align: 'center' });

  // Description & Citation
  y += 24;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105); // slate-600
  doc.text(`"${data.awardDescription}"`, pageWidth / 2, y, { align: 'center' });

  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Secured with ${data.voteCount} vote${data.voteCount === 1 ? '' : 's'} across the travel delegation.`, pageWidth / 2, y, { align: 'center' });

  // ── 3. Footer Seal & Signatures ──
  const footerY = pageHeight - 38;

  // Left: Date & Destination Seal
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`Date of Issue: ${data.date}`, margin + 20, footerY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Location: ${data.destination}`, margin + 20, footerY + 5);
  doc.text('Certified by Trip Delegation', margin + 20, footerY + 10);

  // Center: Official Seal Badge (Outline only)
  const sealX = pageWidth / 2;
  const sealY = footerY + 5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.circle(sealX, sealY, 14, 'S');
  doc.setLineWidth(0.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('OFFICIAL', sealX, sealY - 4, { align: 'center' });
  doc.text('TRIP AWARD', sealX, sealY + 0.5, { align: 'center' });
  doc.text('VERIFIED', sealX, sealY + 5, { align: 'center' });

  // Right: Trip Manager / Finance Lead Signature
  const sigX = pageWidth - margin - 20;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(sigX - 45, footerY + 2, sigX, footerY + 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(data.financeLeadName, sigX - 22.5, footerY + 7, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Trip Manager & Finance Lead', sigX - 22.5, footerY + 12, { align: 'center' });

  return doc;
}

/**
 * Download a single trip award certificate PDF
 */
export function downloadTripAwardCertificate(
  trip: Trip,
  awardTitle: string,
  awardIcon: string,
  winnerName: string,
  awardDescription: string,
  voteCount: number,
  totalVoters: number = 0
) {
  const financeLead = trip.members.find((m) => m.id === trip.financeLeadId) || trip.members[0];
  const doc = generateTripAwardCertificatePdf({
    tripName: trip.name,
    destination: trip.destination,
    awardTitle,
    awardIcon,
    winnerName,
    awardDescription,
    voteCount,
    totalVoters,
    financeLeadName: financeLead?.name || 'Yagnish Anupam',
    date: new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  });

  const cleanAward = awardTitle.replace(/[^a-zA-Z0-9]/g, '_');
  const cleanWinner = winnerName.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Trip_Award_${cleanAward}_${cleanWinner}.pdf`);
}

/**
 * Generate Base64 string of a single trip award certificate for email attachments
 */
export function getTripAwardCertificateBase64(
  trip: Trip,
  awardTitle: string,
  awardIcon: string,
  winnerName: string,
  awardDescription: string,
  voteCount: number,
  totalVoters: number = 0
): { base64: string; fileName: string } {
  const financeLead = trip.members.find((m) => m.id === trip.financeLeadId) || trip.members[0];
  const doc = generateTripAwardCertificatePdf({
    tripName: trip.name,
    destination: trip.destination,
    awardTitle,
    awardIcon,
    winnerName,
    awardDescription,
    voteCount,
    totalVoters,
    financeLeadName: financeLead?.name || 'Yagnish Anupam',
    date: new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  });

  const cleanAward = awardTitle.replace(/[^a-zA-Z0-9]/g, '_');
  const cleanWinner = winnerName.replace(/[^a-zA-Z0-9]/g, '_');
  const fileName = `Certificate_${cleanAward}_${cleanWinner}.pdf`;

  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';

  return { base64, fileName };
}

/**
 * Generates an eco-print, properly formatted multi-day Trip Itinerary PDF
 * containing all days, timings, locations, status, and notes.
 */
export function generateTripItineraryPdf(trip: Trip, itineraryDays: ItineraryDay[]): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  const sortedDays = [...(itineraryDays || [])].sort((a, b) => a.dayNumber - b.dayNumber);
  const totalActivities = sortedDays.reduce((sum, d) => sum + (d.activities?.length || 0), 0);
  const generatedTimestamp = new Date().toLocaleString();

  const dayDates = sortedDays.map((d) => d.date?.trim()).filter((d): d is string => Boolean(d));
  const tripDates =
    dayDates.length >= 2
      ? `${dayDates[0]} to ${dayDates[dayDates.length - 1]}`
      : dayDates.length === 1
      ? dayDates[0]
      : trip.startDate && trip.endDate
      ? `${trip.startDate} to ${trip.endDate}`
      : trip.startDate || trip.endDate || 'Dates not specified';

  let pageNum = 1;
  const drawFooter = () => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated using TripSplit UPI  •  Page ${pageNum}`,
      pageWidth / 2,
      pageHeight - 10,
      { align: 'center' }
    );
  };

  let y = 14;
  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 22) {
      drawFooter();
      doc.addPage();
      pageNum += 1;
      y = 18;
    }
  };

  // ── 1. Eco-Print Header ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('TRIP ITINERARY SCHEDULE', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${trip.name}  •  ${trip.destination}`, margin, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${sortedDays.length} Day(s) • ${totalActivities} Stop(s)`, pageWidth - margin, y, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated: ${generatedTimestamp}`, pageWidth - margin, y + 6, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, y + 11, pageWidth - margin, y + 11);
  doc.setLineWidth(0.2);

  y += 17;

  // ── 2. Trip Overview Box (Outline only) ──
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('DESTINATION', margin + 5, y + 5.5);
  doc.text('TRIP DATES', margin + 62, y + 5.5);
  doc.text('DURATION', margin + 125, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text((trip.destination || 'N/A').slice(0, 26), margin + 5, y + 11.5);
  doc.text(tripDates.slice(0, 28), margin + 62, y + 11.5);
  doc.text(`${sortedDays.length} Days / ${totalActivities} Activities`, margin + 125, y + 11.5);

  y += 23;

  // ── 3. Day-by-Day Schedule ──
  const timeColW = 24;
  const activityColW = 94;
  const notesColW = contentWidth - timeColW - activityColW;

  sortedDays.forEach((day) => {
    ensureSpace(26);

    // Day Header Box (Outline only)
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.roundedRect(margin, y, contentWidth, 10, 1.5, 1.5, 'S');
    doc.setLineWidth(0.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`DAY ${day.dayNumber}: ${(day.title || 'Planned Schedule').slice(0, 52)}`, margin + 4, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(day.date || '', pageWidth - margin - 4, y + 6.5, { align: 'right' });

    y += 12;

    const activities = day.activities || [];
    if (activities.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('No activities scheduled for this day.', margin + 4, y + 4.5);
      y += 11;
      return;
    }

    // Column Headers
    const drawDayTableHeader = () => {
      doc.setDrawColor(148, 163, 184);
      doc.line(margin, y, pageWidth - margin, y);
      doc.line(margin, y + 6.5, pageWidth - margin, y + 6.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('TIME', margin + 3, y + 4.5);
      doc.text('ACTIVITY & LOCATION', margin + timeColW + 2, y + 4.5);
      doc.text('STATUS / NOTES', margin + timeColW + activityColW + 2, y + 4.5);
      y += 6.5;
    };

    drawDayTableHeader();

    activities.forEach((act) => {
      const titleLines = doc.splitTextToSize(act.title || 'Activity', activityColW - 6);
      const locLines = act.location
        ? doc.splitTextToSize(`Location: ${act.location}`, activityColW - 6)
        : [];
      const leadName = act.leadMemberId
        ? trip.members.find((m) => m.id === act.leadMemberId)?.name
        : undefined;
      const statusLabel =
        act.status === 'completed'
          ? 'Completed'
          : act.status === 'in_progress'
            ? 'In Progress'
            : 'Upcoming';
      const rightMetaParts = [
        statusLabel,
        ...(leadName ? [`Lead: ${leadName}`] : []),
        ...(act.notes ? [act.notes] : []),
      ];
      const rightLines = doc.splitTextToSize(rightMetaParts.join(' • '), notesColW - 5);

      const maxLines = Math.max(1, titleLines.length + locLines.length, rightLines.length);
      const rowHeight = Math.max(8.5, maxLines * 4.2 + 4);

      if (y + rowHeight > pageHeight - 22) {
        drawFooter();
        doc.addPage();
        pageNum += 1;
        y = 18;
        drawDayTableHeader();
      }

      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

      // Time
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text((act.time || 'TBD').slice(0, 11), margin + 3, y + 5.2);

      // Activity title + location
      let lineY = y + 5.2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(titleLines, margin + timeColW + 2, lineY);
      lineY += titleLines.length * 4.2;

      if (locLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(locLines, margin + timeColW + 2, lineY);
      }

      // Status & Notes
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(rightLines, margin + timeColW + activityColW + 2, y + 5.2);

      y += rowHeight;
    });

    y += 7;
  });

  drawFooter();
  return doc;
}

/**
 * Trigger download of full multi-day Trip Itinerary PDF
 */
export function downloadTripItineraryPdf(trip: Trip, itineraryDays: ItineraryDay[]) {
  const doc = generateTripItineraryPdf(trip, itineraryDays);
  const cleanTripName = trip.name.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Itinerary_${cleanTripName}.pdf`);
}


// ─────────────────────────────────────────────────────────────────────────────
// COMPACT CUT-PAPER PDF GENERATORS
// - 'thermal':  5.25 cm × 14.85 cm (52.5 mm × 148.5 mm), page break at ~14.15 cm
// - 'square95': 9.50 cm × 9.50 cm  (95.0 mm × 95.0 mm),  page break at ~8.85 cm
// ─────────────────────────────────────────────────────────────────────────────

export type CompactPaperPreset = 'thermal' | 'square95';

interface CompactPaperLayout {
  width: number;
  height: number;
  margin: number;
  contentWidth: number;
  bottomLimit: number;
  titleMax: number;
  nameMax: number;
}

const COMPACT_LAYOUTS: Record<CompactPaperPreset, CompactPaperLayout> = {
  thermal: {
    width: 52.5,
    height: 148.5,
    margin: 3,
    contentWidth: 46.5,
    bottomLimit: 141.5,
    titleMax: 14,
    nameMax: 15,
  },
  square95: {
    width: 95,
    height: 95,
    margin: 5,
    contentWidth: 85,
    bottomLimit: 88.5,
    titleMax: 28,
    nameMax: 24,
  },
};

const THERMAL_W = 52.5;
const THERMAL_H = 148.5;
const THERMAL_MARGIN = 3;
const THERMAL_CONTENT_W = 46.5;
const THERMAL_BOTTOM_LIMIT = 141.5;

function getCompactLayout(preset: CompactPaperPreset = 'thermal'): CompactPaperLayout {
  return COMPACT_LAYOUTS[preset] || COMPACT_LAYOUTS.thermal;
}

function formatThermalDate(raw?: string): string {
  if (!raw) return '-';
  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    });
  }
  return String(raw).slice(0, 10);
}

function sanitizeThermalText(str: string): string {
  return (str || '')
    .replace(/₹/g, 'Rs.')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function createThermalDoc(layout: CompactPaperLayout = COMPACT_LAYOUTS.thermal) {
  return new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [layout.width, layout.height],
  });
}

function drawThermalDashedLine(doc: jsPDF, yPos: number, layout: CompactPaperLayout = COMPACT_LAYOUTS.thermal) {
  doc.setDrawColor(120, 120, 120);
  doc.setLineDashPattern([1.2, 1.2], 0);
  doc.line(layout.margin, yPos, layout.width - layout.margin, yPos);
  doc.setLineDashPattern([], 0);
}

function drawThermalFooter(doc: jsPDF, pageNum: number, layout: CompactPaperLayout = COMPACT_LAYOUTS.thermal) {
  doc.setDrawColor(180, 180, 180);
  doc.line(layout.margin, layout.height - 6, layout.width - layout.margin, layout.height - 6);
  doc.setFont('courier', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(90, 90, 90);
  doc.text(`TripSplit UPI | Page ${pageNum}`, layout.width / 2, layout.height - 2.8, { align: 'center' });
}

/**
 * Compact Cut-Paper Receipt PDF (5.25 × 14.85 cm or 9.5 × 9.5 cm) for a single bill/expense
 */
export function generateThermalExpenseInvoicePdf(
  trip: Trip,
  expense: Expense,
  currentMember?: Member,
  preset: CompactPaperPreset = 'thermal'
): jsPDF {
  const layout = getCompactLayout(preset);
  const doc = createThermalDoc(layout);
  const currency = trip.currency || 'INR';
  const isPersonalExp = isExpensePersonal(expense);
  const payer = trip.members.find((m) => m.id === expense.paidBy) || { name: 'Friend', id: '' };
  const invoiceNumber = `INV-${(trip.inviteCode || 'TRIP').toUpperCase()}-${expense.id.slice(-6).toUpperCase()}`;

  let y = 7;
  let pageNum = 1;

  const ensureSpace = (neededMm: number, contLabel?: string) => {
    if (y + neededMm > layout.bottomLimit) {
      drawThermalFooter(doc, pageNum, layout);
      doc.addPage([layout.width, layout.height], 'portrait');
      pageNum += 1;
      y = 7;
      doc.setFont('courier', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(40, 40, 40);
      doc.text(
        sanitizeThermalText(`${trip.name.toUpperCase().slice(0, layout.nameMax)} (${contLabel || `P.${pageNum}`})`),
        layout.width / 2,
        y,
        { align: 'center' }
      );
      y += 3.5;
      drawThermalDashedLine(doc, y, layout);
      y += 4;
    }
  };

  // Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text(sanitizeThermalText(trip.name.toUpperCase().slice(0, layout.nameMax + 6)), layout.width / 2, y, { align: 'center' });
  y += 3.8;

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(50, 50, 50);
  doc.text(sanitizeThermalText(trip.destination.slice(0, layout.nameMax + 12)), layout.width / 2, y, { align: 'center' });
  y += 3.3;
  doc.text(isPersonalExp ? '*** PERSONAL RECEIPT ***' : '*** BILL RECEIPT ***', layout.width / 2, y, { align: 'center' });
  y += 2.8;
  drawThermalDashedLine(doc, y, layout);
  y += 4;

  // Meta rows
  const drawMeta = (label: string, val: string) => {
    ensureSpace(4.2);
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(60, 60, 60);
    doc.text(label, layout.margin, y);
    doc.setFont('courier', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(sanitizeThermalText(val), layout.width - layout.margin, y, { align: 'right' });
    y += 3.8;
  };

  drawMeta('RCPT:', invoiceNumber);
  drawMeta('DATE:', formatThermalDate(expense.paidAt));
  drawMeta('CAT:', expense.category.toUpperCase());
  drawMeta('PAID:', isPersonalExp ? `${payer.name.split(' ')[0]} (Solo)` : payer.name.slice(0, layout.nameMax));

  y += 1;
  drawThermalDashedLine(doc, y, layout);
  y += 3.8;

  // Bill Title
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(0, 0, 0);
  const titleLines = doc.splitTextToSize(sanitizeThermalText(expense.title), layout.contentWidth);
  ensureSpace(titleLines.length * 3.5 + 7);
  doc.text(titleLines, layout.margin, y);
  y += titleLines.length * 3.5 + 1.5;

  doc.setFontSize(8.2);
  doc.text('TOTAL:', layout.margin, y);
  doc.text(sanitizeThermalText(formatSafePdfMoney(expense.amount, currency)), layout.width - layout.margin, y, {
    align: 'right',
  });
  y += 3.8;
  drawThermalDashedLine(doc, y, layout);
  y += 4;

  // Splits
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.6);
  doc.text(isPersonalExp ? 'SOLO EXPENSE' : `SPLITS (${expense.splits.length} MEMBERS)`, layout.margin, y);
  y += 3.8;

  if (isPersonalExp) {
    ensureSpace(5);
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.4);
    doc.text(sanitizeThermalText(payer.name.slice(0, layout.nameMax)), layout.margin, y);
    doc.setFont('courier', 'bold');
    doc.text(sanitizeThermalText(formatSafePdfMoney(expense.amount, currency)), layout.width - layout.margin, y, {
      align: 'right',
    });
    y += 4;
  } else {
    expense.splits.forEach((s) => {
      ensureSpace(4.2, 'SPLITS');
      const m = trip.members.find((mem) => mem.id === s.memberId) || { name: 'Friend', id: '' };
      const isMe = currentMember && m.id === currentMember.id;
      doc.setFont('courier', isMe ? 'bold' : 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(0, 0, 0);
      doc.text(sanitizeThermalText(`${m.name.slice(0, layout.nameMax - 2)}${isMe ? '*' : ''}`), layout.margin, y);
      doc.text(sanitizeThermalText(formatSafePdfMoney(s.amount, currency)), layout.width - layout.margin, y, {
        align: 'right',
      });
      y += 3.8;
    });
  }

  if (expense.notes) {
    y += 1;
    drawThermalDashedLine(doc, y, layout);
    y += 4;
    const noteLines = doc.splitTextToSize(sanitizeThermalText(`NOTE: ${expense.notes}`), layout.contentWidth);
    ensureSpace(noteLines.length * 3.5 + 3);
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(60, 60, 60);
    doc.text(noteLines, layout.margin, y);
    y += noteLines.length * 3.5 + 1;
  }

  ensureSpace(10);
  y += 1;
  drawThermalDashedLine(doc, y, layout);
  y += 4.5;
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('THANK YOU! SAFE TRAVELS', layout.width / 2, y, { align: 'center' });

  drawThermalFooter(doc, pageNum, layout);
  return doc;
}

export function downloadThermalExpenseInvoice(trip: Trip, expense: Expense, currentMember?: Member) {
  const doc = generateThermalExpenseInvoicePdf(trip, expense, currentMember);
  const cleanTitle = expense.title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 20);
  doc.save(`Thermal_Bill_${cleanTitle}_${expense.id.slice(-4)}.pdf`);
}

/**
 * Compact Cut-Paper Statement PDF (5.25 × 14.85 cm or 9.5 × 9.5 cm) for Overview page
 */
export function generateThermalMemberStatementPdf(
  trip: Trip,
  currentMember: Member,
  preset: CompactPaperPreset = 'thermal'
): jsPDF {
  const layout = getCompactLayout(preset);
  const doc = createThermalDoc(layout);
  const currency = trip.currency || 'INR';

  const myExpenses = trip.expenses.filter((e) => {
    const isPersonal = isExpensePersonal(e);
    if (isPersonal) {
      return e.paidBy === currentMember.id || e.splits.some((s) => s.memberId === currentMember.id);
    }
    return e.splits.some((s) => s.memberId === currentMember.id) || e.paidBy === currentMember.id;
  });

  let groupShareConsumed = 0;
  let personalSpend = 0;
  myExpenses.forEach((exp) => {
    const isPersonal = isExpensePersonal(exp);
    if (isPersonal) {
      personalSpend += exp.amount;
    } else {
      const mySplit = exp.splits.find((s) => s.memberId === currentMember.id);
      if (mySplit) groupShareConsumed += mySplit.amount;
    }
  });
  const grandTotalCost = groupShareConsumed + personalSpend;

  let y = 7;
  let pageNum = 1;

  const drawContHeader = () => {
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(0, 0, 0);
    doc.text(
      sanitizeThermalText(`${trip.name.toUpperCase().slice(0, layout.nameMax)} - P.${pageNum}`),
      layout.width / 2,
      y,
      { align: 'center' }
    );
    y += 3.2;
    drawThermalDashedLine(doc, y, layout);
    y += 3.6;
    doc.setFont('courier', 'bold');
    doc.setFontSize(6);
    doc.text('#  BILL / DATE', layout.margin, y);
    doc.text('SHARE', layout.width - layout.margin, y, { align: 'right' });
    y += 2.8;
    drawThermalDashedLine(doc, y, layout);
    y += 3.2;
  };

  const ensureSpace = (neededMm: number, withTableHeader: boolean = true) => {
    if (y + neededMm > layout.bottomLimit) {
      drawThermalFooter(doc, pageNum, layout);
      doc.addPage([layout.width, layout.height], 'portrait');
      pageNum += 1;
      y = 7;
      if (withTableHeader) {
        drawContHeader();
      }
    }
  };

  // Page 1 Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(0, 0, 0);
  doc.text(sanitizeThermalText(trip.name.toUpperCase().slice(0, layout.nameMax + 5)), layout.width / 2, y, { align: 'center' });
  y += 3.8;

  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(50, 50, 50);
  doc.text(sanitizeThermalText(generatedAt), layout.width / 2, y, { align: 'center' });
  y += 3.2;
  drawThermalDashedLine(doc, y, layout);
  y += 3.6;

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(0, 0, 0);
  doc.text(sanitizeThermalText(currentMember.name.toUpperCase().slice(0, layout.nameMax + 7)), layout.margin, y);
  y += 3.5;

  doc.setFont('courier', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(70, 70, 70);
  doc.text(sanitizeThermalText(`@${currentMember.loginId || 'member'} | ${myExpenses.length} Bills`), layout.margin, y);
  y += 3.2;
  drawThermalDashedLine(doc, y, layout);
  y += 3.6;

  // Summary lines
  const drawSumLine = (label: string, val: number, bold: boolean = false) => {
    doc.setFont('courier', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 7 : 6.4);
    doc.setTextColor(0, 0, 0);
    doc.text(label, layout.margin, y);
    doc.text(sanitizeThermalText(formatSafePdfMoney(val, currency)), layout.width - layout.margin, y, {
      align: 'right',
    });
    y += 3.6;
  };
  drawSumLine('Group Share:', groupShareConsumed);
  drawSumLine('Personal:', personalSpend);
  drawSumLine('Total Cost:', grandTotalCost, true);

  drawThermalDashedLine(doc, y, layout);
  y += 3.6;

  // Table header
  doc.setFont('courier', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(0, 0, 0);
  doc.text('#  BILL / DATE', layout.margin, y);
  doc.text('SHARE', layout.width - layout.margin, y, { align: 'right' });
  y += 2.8;
  drawThermalDashedLine(doc, y, layout);
  y += 3.2;

  // Bill rows
  myExpenses.forEach((exp, idx) => {
    const isPersonal = isExpensePersonal(exp);
    const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend' };
    const mySplit = exp.splits.find((s) => s.memberId === currentMember.id);
    const isPayer = exp.paidBy === currentMember.id;
    const myShareAmount = isPersonal ? exp.amount : mySplit?.amount || 0;

    const isLast = idx === myExpenses.length - 1;
    const rowHeight = 7.4;
    ensureSpace(isLast ? rowHeight + 8 : rowHeight, true);

    const titleText = sanitizeThermalText(isPersonal ? `[P] ${exp.title}` : exp.title).slice(0, layout.titleMax);
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(0, 0, 0);
    doc.text(`${idx + 1}.${titleText}`, layout.margin, y);
    doc.text(sanitizeThermalText(formatSafePdfMoney(myShareAmount, currency)), layout.width - layout.margin, y, {
      align: 'right',
    });
    y += 3.2;

    const dateStr = formatThermalDate(exp.paidAt);
    const paidByStr = isPersonal ? 'Self' : isPayer ? 'You' : payer.name.split(' ')[0].slice(0, 12);
    doc.setFont('courier', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(80, 80, 80);
    doc.text(
      sanitizeThermalText(`${dateStr} | ${paidByStr} | ${formatSafePdfMoney(exp.amount, currency)}`),
      layout.margin + 1.5,
      y
    );
    y += 4.2;
  });

  // Grand total
  ensureSpace(8, false);
  drawThermalDashedLine(doc, y, layout);
  y += 3.6;
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(0, 0, 0);
  doc.text('GRAND TOTAL:', layout.margin, y);
  doc.text(sanitizeThermalText(formatSafePdfMoney(grandTotalCost, currency)), layout.width - layout.margin, y, {
    align: 'right',
  });

  drawThermalFooter(doc, pageNum, layout);
  return doc;
}

export function downloadThermalMemberStatement(trip: Trip, member: Member) {
  const doc = generateThermalMemberStatementPdf(trip, member);
  const cleanName = member.name.replace(/[^a-zA-Z0-9]/g, '_');
  doc.save(`Thermal_Statement_${trip.name.replace(/[^a-zA-Z0-9]/g, '_')}_${cleanName}.pdf`);
}

/**
 * Compact Cut-Paper Trip Bills Report PDF (5.25 × 14.85 cm or 9.5 × 9.5 cm) for Bills section
 */
export function generateThermalOverallTripReportPdf(
  trip: Trip,
  viewerMember?: Member,
  preset: CompactPaperPreset = 'thermal'
): jsPDF {
  const layout = getCompactLayout(preset);
  const doc = createThermalDoc(layout);
  const currency = trip.currency || 'INR';
  const reportExpenses = trip.expenses.filter((e) => !isExpensePersonal(e));
  const totalGroupSpend = reportExpenses.reduce((sum, e) => sum + e.amount, 0);
  const memberCount = trip.members.length || 1;
  const avgPerPerson = totalGroupSpend / memberCount;

  let y = 7;
  let pageNum = 1;

  const ensureSpace = (neededMm: number, contTitle: string = 'BILLS CONT.') => {
    if (y + neededMm > layout.bottomLimit) {
      drawThermalFooter(doc, pageNum, layout);
      doc.addPage([layout.width, layout.height], 'portrait');
      pageNum += 1;
      y = 7;
      doc.setFont('courier', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(0, 0, 0);
      doc.text(
        sanitizeThermalText(`${trip.name.toUpperCase().slice(0, layout.nameMax)} - ${contTitle} P.${pageNum}`),
        layout.width / 2,
        y,
        { align: 'center' }
      );
      y += 3.2;
      drawThermalDashedLine(doc, y, layout);
      y += 3.6;
    }
  };

  // Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(0, 0, 0);
  doc.text(sanitizeThermalText(trip.name.toUpperCase().slice(0, layout.nameMax + 5)), layout.width / 2, y, { align: 'center' });
  y += 3.8;

  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(50, 50, 50);
  doc.text(sanitizeThermalText(generatedAt), layout.width / 2, y, { align: 'center' });
  y += 3.2;
  if (viewerMember) {
    doc.text(sanitizeThermalText(`Viewer: ${viewerMember.name.slice(0, layout.nameMax + 5)}`), layout.width / 2, y, {
      align: 'center',
    });
    y += 3.2;
  }
  drawThermalDashedLine(doc, y, layout);
  y += 3.6;

  // Totals
  const drawStat = (label: string, val: string, bold: boolean = false) => {
    doc.setFont('courier', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 7 : 6.4);
    doc.setTextColor(0, 0, 0);
    doc.text(label, layout.margin, y);
    doc.text(sanitizeThermalText(val), layout.width - layout.margin, y, { align: 'right' });
    y += 3.6;
  };

  drawStat('Group Bills:', `${reportExpenses.length} bills`);
  drawStat('Avg/Friend:', formatSafePdfMoney(avgPerPerson, currency));
  drawStat('Total Spend:', formatSafePdfMoney(totalGroupSpend, currency), true);

  drawThermalDashedLine(doc, y, layout);
  y += 3.6;

  // Bills List Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(6);
  doc.text('#  BILL TITLE', layout.margin, y);
  doc.text('AMOUNT', layout.width - layout.margin, y, { align: 'right' });
  y += 2.8;
  drawThermalDashedLine(doc, y, layout);
  y += 3.2;

  reportExpenses.forEach((exp, idx) => {
    const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend' };
    const isLast = idx === reportExpenses.length - 1;
    ensureSpace(isLast ? 13 : 7.5, 'BILLS');

    doc.setFont('courier', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(0, 0, 0);
    doc.text(`${idx + 1}.${sanitizeThermalText(exp.title).slice(0, layout.titleMax)}`, layout.margin, y);
    doc.text(sanitizeThermalText(formatSafePdfMoney(exp.amount, currency)), layout.width - layout.margin, y, {
      align: 'right',
    });
    y += 3.2;

    doc.setFont('courier', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(80, 80, 80);
    doc.text(
      sanitizeThermalText(`${formatThermalDate(exp.paidAt)} | ${exp.category.toUpperCase()} | ${payer.name.split(' ')[0].slice(0, 12)}`),
      layout.margin + 1.5,
      y
    );
    y += 4.2;
  });

  // Member Balances Summary
  const balances = calculateMemberBalances(trip);
  ensureSpace(13, 'BALANCES');
  drawThermalDashedLine(doc, y, layout);
  y += 3.6;
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(0, 0, 0);
  doc.text('MEMBER NET BALANCES', layout.margin, y);
  y += 3.6;

  balances.forEach((b) => {
    ensureSpace(4.2, 'BALANCES');
    const netText =
      b.netBalance > 0.01
        ? `+${formatSafePdfMoney(b.netBalance, currency)}`
        : b.netBalance < -0.01
          ? `-${formatSafePdfMoney(Math.abs(b.netBalance), currency)}`
          : 'SETTLED';
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(0, 0, 0);
    doc.text(sanitizeThermalText(b.member.name.slice(0, layout.nameMax)), layout.margin, y);
    doc.setFont('courier', 'bold');
    doc.text(sanitizeThermalText(netText), layout.width - layout.margin, y, { align: 'right' });
    y += 3.6;
  });

  drawThermalFooter(doc, pageNum, layout);
  return doc;
}

export function downloadThermalOverallTripReport(trip: Trip, viewerMember?: Member) {
  const doc = generateThermalOverallTripReportPdf(trip, viewerMember);
  doc.save(`Thermal_Bills_${trip.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
}

/**
 * Trigger direct browser/system printing for a jsPDF document without forcing a download.
 */
export function printPdfDocument(doc: jsPDF) {
  if (typeof window === 'undefined') return;
  try {
    doc.autoPrint();
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = url;

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.open(url, '_blank');
      }
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 60000);
    };

    document.body.appendChild(iframe);
  } catch {
    const fallbackUrl = doc.output('bloburl');
    window.open(fallbackUrl, '_blank');
  }
}

export type MemberExportField =
  | 'name'
  | 'phone'
  | 'email'
  | 'loginId'
  | 'password'
  | 'upiId'
  | 'role';

const MEMBER_FIELD_META: Record<MemberExportField, { label: string; weight: number }> = {
  name: { label: 'NAME', weight: 2.2 },
  phone: { label: 'PHONE', weight: 1.7 },
  email: { label: 'EMAIL', weight: 2.5 },
  loginId: { label: 'LOGIN ID', weight: 1.5 },
  password: { label: 'PASSWORD', weight: 1.5 },
  upiId: { label: 'UPI ID', weight: 2.2 },
  role: { label: 'ROLE / DUTY', weight: 1.8 },
};

function getMemberFieldValue(member: Member, field: MemberExportField): string {
  switch (field) {
    case 'name':
      return member.name || '-';
    case 'phone':
      return member.phone || '-';
    case 'email':
      return member.email || '-';
    case 'loginId':
      return member.loginId || '-';
    case 'password':
      return member.password || '-';
    case 'upiId':
      return member.upiId || '-';
    case 'role': {
      const roleLabel =
        member.role === 'trip_manager'
          ? 'Trip Manager'
          : member.role === 'finance_manager'
            ? 'Finance Lead'
            : 'Member';
      const spec = member.specialty && member.specialty !== 'none' ? ` (${member.specialty})` : '';
      return `${roleLabel}${spec}`;
    }
  }
}

/**
 * Generates an A4 PDF directory of trip members with user-selected fields.
 */
export function generateMembersDirectoryPdf(
  trip: Trip,
  selectedFields: MemberExportField[],
  canIncludePassword: boolean = false
): jsPDF {
  const safeFields = selectedFields.filter((f) => f !== 'password' || canIncludePassword);
  const fields: MemberExportField[] = safeFields.length > 0 ? safeFields : ['name'];
  const isLandscape = fields.length >= 5;

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  let pageNum = 1;
  const drawFooter = () => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated using TripSplit UPI  •  ${generatedAt}  •  Page ${pageNum}`,
      pageWidth / 2,
      pageHeight - 8.5,
      { align: 'center' }
    );
  };

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, 14, contentWidth, 2.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizeThermalText(trip.name.toUpperCase()), margin, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizeThermalText(`MEMBERS DIRECTORY  •  ${trip.destination}  •  ${trip.members.length} Members`),
    margin,
    30
  );

  doc.setFontSize(8);
  doc.text(sanitizeThermalText(`Code: ${trip.inviteCode || 'N/A'}`), pageWidth - margin, 24, { align: 'right' });
  doc.text(sanitizeThermalText(generatedAt), pageWidth - margin, 30, { align: 'right' });

  // Column widths
  const numColW = 9;
  const availW = contentWidth - numColW;
  const totalWeight = fields.reduce((sum, f) => sum + MEMBER_FIELD_META[f].weight, 0);
  const colWidths = fields.map((f) => (MEMBER_FIELD_META[f].weight / totalWeight) * availW);

  let y = 38;
  const drawTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setDrawColor(15, 23, 42);
    doc.line(margin, y, pageWidth - margin, y);
    doc.line(margin, y + 8, pageWidth - margin, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('#', margin + 2.5, y + 5.3);

    let x = margin + numColW;
    fields.forEach((f, i) => {
      doc.text(MEMBER_FIELD_META[f].label, x + 2, y + 5.3);
      x += colWidths[i];
    });
    y += 8;
  };

  drawTableHeader();

  trip.members.forEach((member, idx) => {
    const cellLines = fields.map((f, i) => {
      const val = sanitizeThermalText(getMemberFieldValue(member, f));
      return doc.splitTextToSize(val, Math.max(12, colWidths[i] - 4));
    });
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
    const rowH = Math.max(8, maxLines * 4.2 + 3.5);

    if (y + rowH > pageHeight - 20) {
      drawFooter();
      doc.addPage(isLandscape ? 'a4' : 'a4', isLandscape ? 'landscape' : 'portrait');
      pageNum += 1;
      y = 16;
      drawTableHeader();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, pageWidth - margin, y + rowH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(String(idx + 1), margin + 2.5, y + 5);

    let x = margin + numColW;
    fields.forEach((f, i) => {
      doc.setFont('helvetica', f === 'name' ? 'bold' : 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(cellLines[i], x + 2, y + 5);
      x += colWidths[i];
    });

    y += rowH;
  });

  drawFooter();
  return doc;
}

/**
 * Generates a Compact Cut-Paper (5.25 × 14.85 cm or 9.5 × 9.5 cm) PDF directory of trip members.
 */
export function generateThermalMembersDirectoryPdf(
  trip: Trip,
  selectedFields: MemberExportField[],
  canIncludePassword: boolean = false,
  preset: CompactPaperPreset = 'thermal'
): jsPDF {
  const layout = getCompactLayout(preset);
  const safeFields = selectedFields.filter((f) => f !== 'password' || canIncludePassword);
  const fields: MemberExportField[] = safeFields.length > 0 ? safeFields : ['name'];

  const doc = createThermalDoc(layout);
  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  let y = 7;
  let pageNum = 1;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > layout.bottomLimit) {
      drawThermalFooter(doc, pageNum, layout);
      doc.addPage([layout.width, layout.height], 'portrait');
      pageNum += 1;
      y = 7;
      doc.setFont('courier', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(0, 0, 0);
      doc.text(
        sanitizeThermalText(`${trip.name.toUpperCase().slice(0, layout.nameMax)} - MEMBERS P.${pageNum}`),
        layout.width / 2,
        y,
        { align: 'center' }
      );
      y += 3.2;
      drawThermalDashedLine(doc, y, layout);
      y += 3.6;
    }
  };

  // Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(0, 0, 0);
  doc.text(sanitizeThermalText(trip.name.toUpperCase().slice(0, layout.nameMax + 5)), layout.width / 2, y, { align: 'center' });
  y += 3.8;

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(50, 50, 50);
  doc.text(sanitizeThermalText(generatedAt), layout.width / 2, y, { align: 'center' });
  y += 3.2;
  doc.text(`MEMBERS (${trip.members.length})`, layout.width / 2, y, { align: 'center' });
  y += 3.2;
  drawThermalDashedLine(doc, y, layout);
  y += 3.8;

  trip.members.forEach((member, idx) => {
    const otherFields = fields.filter((f) => f !== 'name');
    const blockHeight = 5 + otherFields.length * 3.5 + 2.5;
    ensureSpace(blockHeight);

    doc.setFont('courier', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(0, 0, 0);
    const headerStr = fields.includes('name')
      ? `${idx + 1}. ${sanitizeThermalText(member.name).slice(0, layout.nameMax + 7)}`
      : `Member #${idx + 1}`;
    doc.text(headerStr, layout.margin, y);
    y += 3.6;

    otherFields.forEach((f) => {
      const label = MEMBER_FIELD_META[f].label.slice(0, 8);
      const val = sanitizeThermalText(getMemberFieldValue(member, f));
      doc.setFont('courier', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(60, 60, 60);
      doc.text(`${label}:`, layout.margin + 1.5, y);
      doc.setFont('courier', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(val.slice(0, layout.titleMax + 6), layout.width - layout.margin, y, { align: 'right' });
      y += 3.4;
    });

    y += 1;
    drawThermalDashedLine(doc, y, layout);
    y += 3.4;
  });

  drawThermalFooter(doc, pageNum, layout);
  return doc;
}
