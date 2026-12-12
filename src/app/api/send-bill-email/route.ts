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
        <tr>
          <td style="padding: 4px 0; color: #111827; font-size: 12px;">${s.name}</td>
          <td style="padding: 4px 0; text-align: right; font-weight: 700; color: #111827; font-size: 12px;">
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
        const payeeRows = payees
          .map(
            (p) =>
              `<div style="font-size: 11px; color: #374151; margin-top: 3px;">PAY ${fmtCurrency(p.amount)} -> ${p.toName.toUpperCase()}</div>`
          )
          .join('');

        return {
          subjectSuffix: ` — Pending Dues: ${dueFormatted}`,
          html: `
            <div style="margin: 14px 0; padding: 10px 12px; border: 1px dashed #111827; background: #fafafa; text-align: center;">
              <div style="font-size: 10px; font-weight: 700; letter-spacing: 1px; color: #4b5563;">
                ** PAYMENT REMINDER (${firstName.toUpperCase()}) **
              </div>
              <div style="font-size: 16px; font-weight: 900; color: #111827; margin-top: 4px;">
                TOTAL PENDING DUES: ${dueFormatted}
              </div>
              ${payeeRows}
            </div>
          `,
        };
      }

      const owedToYou = summary.netBalance > 0.01 ? fmtCurrency(summary.netBalance) : null;
      return {
        subjectSuffix: '',
        html: `
          <div style="margin: 14px 0; padding: 10px 12px; border: 1px dashed #9ca3af; background: #fafafa; text-align: center;">
            <div style="font-size: 13px; font-weight: 800; color: #111827;">
              TOTAL PENDING DUES: ${fmtCurrency(0)}
            </div>
            <div style="font-size: 11px; color: #4b5563; margin-top: 3px;">
              ${owedToYou ? `${firstName.toUpperCase()}: NO DUES (OWED ${owedToYou})` : `${firstName.toUpperCase()}: ALL SETTLED`}
            </div>
          </div>
        `,
      };
    };

    const buildZigzagRow = (direction: 'top' | 'bottom') => {
      const borderProp =
        direction === 'top'
          ? 'border-bottom: 8px solid #ffffff;'
          : 'border-top: 8px solid #ffffff;';
      const teeth = Array.from({ length: 19 })
        .map(
          () =>
            `<td style="width: 20px; height: 8px; padding: 0; line-height: 0; font-size: 0;"><div style="width: 0; height: 0; border-left: 10px solid transparent; border-right: 10px solid transparent; ${borderProp}"></div></td>`
        )
        .join('');
      return `<table role="presentation" style="width: 100%; max-width: 380px; margin: 0 auto; border-collapse: collapse; table-layout: fixed;"><tr>${teeth}</tr></table>`;
    };

    const buildHtml = (personalCalloutHtml: string) => `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
    </head>
    <body style="margin: 0; padding: 24px 12px; font-family: 'Courier New', Courier, monospace; background-color: #e5e7eb; color: #111827;">
      <div style="max-width: 380px; margin: 0 auto;">
        ${buildZigzagRow('top')}
        <div style="background: #ffffff; border-left: 1px solid #d1d5db; border-right: 1px solid #d1d5db; padding: 18px 20px 18px 20px;">

        <!-- Thermal Receipt Header -->
        <div style="text-align: center; border-bottom: 1px dashed #9ca3af; padding-bottom: 12px;">
          <div style="font-size: 11px; letter-spacing: 2px; color: #6b7280; margin-bottom: 4px;">TRIPSPLIT UPI RECEIPT</div>
          <div style="font-size: 17px; font-weight: 900; color: #111827; text-transform: uppercase;">${tripName}</div>
          <div style="font-size: 11px; color: #4b5563; margin-top: 2px;">${destination}</div>
        </div>

        <!-- Bill Metadata -->
        <table style="width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px;">
          <tr>
            <td style="padding: 2px 0; color: #6b7280;">BILL</td>
            <td style="padding: 2px 0; text-align: right; font-weight: 700; color: #111827;">${billTitle}</td>
          </tr>
          <tr>
            <td style="padding: 2px 0; color: #6b7280;">DATE</td>
            <td style="padding: 2px 0; text-align: right; color: #111827;">${formattedDate}</td>
          </tr>
          <tr>
            <td style="padding: 2px 0; color: #6b7280;">PAID BY</td>
            <td style="padding: 2px 0; text-align: right; font-weight: 700; color: #111827;">${paidByName}</td>
          </tr>
          <tr>
            <td style="padding: 2px 0; color: #6b7280;">TYPE</td>
            <td style="padding: 2px 0; text-align: right; color: #111827;">${isResend ? 'RESENT COPY' : isPersonal ? 'PERSONAL' : 'GROUP SPLIT'}</td>
          </tr>
        </table>
        ${notes ? `<div style="margin-top: 6px; font-size: 11px; color: #4b5563;">NOTE: "${notes}"</div>` : ''}

        <!-- Total Amount -->
        <div style="margin-top: 12px; padding: 10px 0; border-top: 1px dashed #9ca3af; border-bottom: 1px dashed #9ca3af;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="font-size: 13px; font-weight: 800; color: #111827;">TOTAL BILL</td>
              <td style="text-align: right; font-size: 18px; font-weight: 900; color: #111827;">${formattedAmount}</td>
            </tr>
          </table>
        </div>

        <!-- Split Breakdown -->
        ${
          !isPersonal && splits && splits.length > 0
            ? `
          <div style="margin-top: 12px; padding-bottom: 10px; border-bottom: 1px dashed #9ca3af;">
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 4px;">
              <tr>
                <td style="font-size: 11px; font-weight: 700; color: #6b7280;">MEMBER (${splits.length})</td>
                <td style="font-size: 11px; font-weight: 700; color: #6b7280; text-align: right;">SHARE</td>
              </tr>
            </table>
            <table style="width: 100%; border-collapse: collapse;">
              ${splitsHtml}
            </table>
          </div>
        `
            : ''
        }

        ${personalCalloutHtml}

        ${
          pdfBase64
            ? `
          <div style="margin-top: 10px; font-size: 11px; text-align: center; color: #4b5563;">
            [PDF ATTACHED: ${pdfFileName || 'Invoice.pdf'}]
          </div>
        `
            : ''
        }

        <!-- Portal Link -->
        <div style="margin-top: 16px; text-align: center;">
          <a href="${portalUrl || 'https://trip-manager.vercel.app'}" style="display: inline-block; border: 1px solid #111827; color: #111827; background: #ffffff; text-decoration: none; font-weight: 800; font-size: 12px; padding: 8px 18px; letter-spacing: 0.5px;">
            OPEN TRIP PORTAL &rarr;
          </a>
        </div>

        <!-- Receipt Footer -->
        <div style="margin-top: 16px; padding-top: 10px; border-top: 1px dashed #9ca3af; text-align: center; font-size: 10px; color: #6b7280;">
          *** THANK YOU • TRIPSPLIT UPI ***
        </div>
        </div>
        ${buildZigzagRow('bottom')}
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
