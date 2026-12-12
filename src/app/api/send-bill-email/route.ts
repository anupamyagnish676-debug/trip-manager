import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

interface SplitRecipient {
  name: string;
  email?: string;
  amount: number;
}

interface PendingPayee {
  toName: string;
  amount: number;
}

interface MemberEmailSummary {
  name: string;
  email: string;
  totalPendingDue: number;
  pendingPayees?: PendingPayee[];
  netBalance: number;
}

interface BillEmailPayload {
  tripName: string;
  destination: string;
  billTitle: string;
  category: string;
  amount: number;
  currency?: string;
  paidByName: string;
  paidAt: string;
  notes?: string;
  isPersonal?: boolean;
  recipients: string[];
  splits: SplitRecipient[];
  memberSummaries?: MemberEmailSummary[];
  portalUrl?: string;
  isResend?: boolean;
  pdfBase64?: string;
  pdfFileName?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body: BillEmailPayload = await req.json();
    const {
      tripName,
      destination,
      billTitle,
      amount,
      currency = 'INR',
      paidByName,
      paidAt,
      notes,
      isPersonal,
      recipients,
      splits,
      memberSummaries,
      portalUrl,
      isResend = false,
      pdfBase64,
      pdfFileName,
    } = body;

    const gmailUser = process.env.GMAIL_USER;
    const gmailPass = process.env.GMAIL_APP_PASSWORD;

    if (!gmailUser || !gmailPass) {
      console.warn('GMAIL_USER or GMAIL_APP_PASSWORD is not set. Skipping email dispatch.');
      return NextResponse.json({
        success: false,
        skipped: true,
        message: 'Gmail credentials not configured in environment variables (GMAIL_USER / GMAIL_APP_PASSWORD).',
      });
    }

    const rawRecipients = Array.isArray(recipients) ? [...recipients] : [];
    // Ensure the manager treasury gmail also receives a copy if not already in list
    if (gmailUser && !rawRecipients.includes(gmailUser)) {
      rawRecipients.push(gmailUser);
    }

    const validRecipients = rawRecipients.filter(
      (email) => typeof email === 'string' && email.includes('@') && email.trim().length > 3
    );

    if (validRecipients.length === 0) {
      return NextResponse.json({
        success: false,
        skipped: true,
        message: 'No recipient emails provided for notifications.',
      });
    }

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    });

    const fmtCurrency = (val: number) =>
      `${currency === 'INR' ? '₹' : currency + ' '}${Math.abs(val).toLocaleString('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      })}`;

    const formattedAmount = fmtCurrency(amount);
    const formattedDate = new Date(paidAt).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const splitsHtml = (splits || [])
      .map(
        (s) => `
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 12px; font-weight: 600; color: #1e293b;">${s.name}</td>
          <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #0f172a;">
            ${fmtCurrency(s.amount)}
          </td>
        </tr>
      `
      )
      .join('');

    const summaryByEmail = new Map<string, MemberEmailSummary>();
    (memberSummaries || []).forEach((ms) => {
      if (ms.email) summaryByEmail.set(ms.email.trim().toLowerCase(), ms);
    });

    const buildPersonalCallout = (recipientEmail: string): { html: string; subjectSuffix: string } => {
      if (isPersonal) return { html: '', subjectSuffix: '' };
      const summary = summaryByEmail.get(recipientEmail.trim().toLowerCase());
      if (!summary) return { html: '', subjectSuffix: '' };

      const firstName = summary.name.split(' ')[0];
      const totalDue = summary.totalPendingDue || 0;
      const payees = summary.pendingPayees || [];

      if (totalDue > 0.01) {
        const dueFormatted = fmtCurrency(totalDue);
        const payeeDetails = payees
          .map((p) => `Pay <strong>${fmtCurrency(p.amount)}</strong> to <strong>${p.toName}</strong>`)
          .join(' &bull; ');

        return {
          subjectSuffix: ` — Pending Dues: ${dueFormatted}`,
          html: `
            <div style="margin-top: 18px; padding: 14px 16px; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 12px; text-align: center;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #9f1239;">
                ⏰ Payment Reminder (${firstName})
              </div>
              <div style="font-size: 20px; font-weight: 900; color: #be123c; margin-top: 4px;">
                Total Pending Dues: ${dueFormatted}
              </div>
              ${
                payeeDetails
                  ? `<p style="margin: 6px 0 0 0; font-size: 12px; color: #475569;">${payeeDetails}</p>`
                  : ''
              }
            </div>
          `,
        };
      }

      const owedToYou = summary.netBalance > 0.01 ? fmtCurrency(summary.netBalance) : null;
      return {
        subjectSuffix: '',
        html: `
          <div style="margin-top: 18px; padding: 12px 16px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; text-align: center;">
            <div style="font-size: 14px; font-weight: 800; color: #065f46;">
              Total Pending Dues: ${fmtCurrency(0)}
            </div>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #047857;">
              ${owedToYou ? `Hi ${firstName}, you have no pending dues (others owe you ${owedToYou}).` : `Hi ${firstName}, your trip balance is completely settled.`}
            </p>
          </div>
        `,
      };
    };

    const buildHtml = (personalCalloutHtml: string) => `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
    </head>
    <body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #0f172a;">
      <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
        
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #059669 0%, #0d9488 100%); padding: 24px 28px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">✈️ ${tripName}</h1>
          <p style="margin: 4px 0 0 0; font-size: 13px; color: #d1fae5;">📍 ${destination} • Expense Notification</p>
        </div>

        <!-- Bill Details Card -->
        <div style="padding: 24px 28px;">
          <div style="text-align: center; padding-bottom: 20px; border-bottom: 1px dashed #cbd5e1;">
            <span style="display: inline-block; padding: 4px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; background: ${isResend ? '#eff6ff' : '#ecfdf5'}; color: ${isResend ? '#1d4ed8' : '#047857'}; border-radius: 999px; margin-bottom: 8px;">
              ${isResend ? '🔄 Resent Bill Statement' : isPersonal ? '👤 Personal Bill' : '🍽️ Group Bill Added'}
            </span>
            <h2 style="margin: 0; font-size: 26px; font-weight: 900; color: #0f172a;">${billTitle}</h2>
            <div style="font-size: 32px; font-weight: 900; color: #059669; margin-top: 8px;">
              ${formattedAmount}
            </div>
            <p style="margin: 6px 0 0 0; font-size: 13px; color: #64748b;">
              Paid by <strong>${paidByName}</strong> on ${formattedDate}
            </p>
            ${notes ? `<p style="margin: 8px 0 0 0; font-size: 12px; font-style: italic; color: #475569; background: #f8fafc; padding: 8px; border-radius: 8px;">"${notes}"</p>` : ''}
          </div>

          ${personalCalloutHtml}

          <!-- Split Breakdown -->
          ${
            !isPersonal && splits && splits.length > 0
              ? `
            <div style="margin-top: 20px;">
              <h3 style="margin: 0 0 12px 0; font-size: 13px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.5px;">
                Split Breakdown (${splits.length} Members)
              </h3>
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                ${splitsHtml}
              </table>
            </div>
          `
              : ''
          }

          ${
            pdfBase64
              ? `
            <div style="margin-top: 20px; padding: 12px 16px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; text-align: center;">
              <span style="font-size: 13px; font-weight: 700; color: #065f46;">
                📎 Official PDF Invoice & Split Voucher Attached (${pdfFileName || 'Invoice.pdf'})
              </span>
              <p style="margin: 4px 0 0 0; font-size: 11px; color: #047857;">
                Download the attached PDF directly from this email for legal & accounts records.
              </p>
            </div>
          `
              : ''
          }

          <!-- Call to Action -->
          <div style="margin-top: 28px; text-align: center;">
            <a href="${portalUrl || 'https://trip-manager.vercel.app'}" style="display: inline-block; background: #059669; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 28px; border-radius: 12px; box-shadow: 0 4px 10px rgba(5, 150, 105, 0.25);">
              Open Trip Portal →
            </a>
            <p style="margin: 12px 0 0 0; font-size: 11px; color: #94a3b8;">
              Log in to view complete statements, PDF receipts, and settle dues.
            </p>
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #f8fafc; padding: 16px 28px; text-align: center; border-top: 1px solid #f1f5f9; font-size: 11px; color: #94a3b8;">
          ${tripName} • TripSplit UPI Automated Finance System
        </div>
      </div>
    </body>
    </html>
    `;

    const subjectPrefix = isResend ? `[Resent - ${tripName}] 🧾 Bill:` : `[${tripName}] 🧾 New Bill:`;

    // Process PDF attachment if supplied
    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
    if (pdfBase64 && typeof pdfBase64 === 'string' && pdfBase64.trim().length > 0) {
      const cleanBase64 = pdfBase64.includes('base64,') ? pdfBase64.split('base64,')[1] : pdfBase64;
      attachments.push({
        filename: pdfFileName || `Bill_Invoice_${billTitle.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
        content: Buffer.from(cleanBase64, 'base64'),
        contentType: 'application/pdf',
      });
    }

    const uniqueValidRecipients = Array.from(new Set(validRecipients.map((e) => e.trim())));
    const results = await Promise.allSettled(
      uniqueValidRecipients.map((recipientEmail) => {
        const { html: personalCalloutHtml, subjectSuffix } = buildPersonalCallout(recipientEmail);
        return transporter.sendMail({
          from: `"Trip Manager - ${tripName}" <${gmailUser}>`,
          to: recipientEmail,
          subject: `${subjectPrefix} ${billTitle} (${formattedAmount})${subjectSuffix}`,
          html: buildHtml(personalCalloutHtml),
          attachments,
        });
      })
    );

    const sentTo: string[] = [];
    results.forEach((r, idx) => {
      if (r.status === 'fulfilled') {
        sentTo.push(uniqueValidRecipients[idx]);
      } else {
        console.warn(`Failed to send bill email to ${uniqueValidRecipients[idx]}:`, r.reason);
      }
    });

    if (sentTo.length === 0) {
      throw new Error('Failed to deliver bill email to any recipient.');
    }

    return NextResponse.json({
      success: true,
      sentTo,
    });
  } catch (error: any) {
    console.error('Failed to send bill email:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Unknown error while sending email',
      },
      { status: 500 }
    );
  }
}
