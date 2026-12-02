import crypto from 'crypto';
import { Trip } from '@/types';
import { isExpensePersonal } from '@/lib/calculations';
import { RagChunk, RagDocumentInput } from './types';

const DEFAULT_MAX_CHUNK_CHARS = 650;
const DEFAULT_OVERLAP_CHARS = 100;

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Structure-aware text splitter:
 * Splits along headings/paragraphs first, then sentences, then whitespace,
 * preserving logical boundaries and adding smart trailing overlap.
 */
export function splitTextStructureAware(
  text: string,
  maxChars: number = DEFAULT_MAX_CHUNK_CHARS,
  overlapChars: number = DEFAULT_OVERLAP_CHARS
): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  // Split by paragraph / section boundaries first
  const paragraphs = cleaned.split(/\n{2,}/);
  const rawUnits: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      rawUnits.push(para);
    } else {
      // Split long paragraph by sentence or newline boundaries
      const sentences = para.split(/(?<=[.!?])\s+|\n/);
      let current = '';
      for (const s of sentences) {
        if (!s.trim()) continue;
        if ((current + ' ' + s).trim().length <= maxChars) {
          current = (current ? current + ' ' : '') + s.trim();
        } else {
          if (current) rawUnits.push(current);
          if (s.length <= maxChars) {
            current = s.trim();
          } else {
            // Hard split extremely long unbroken token
            for (let i = 0; i < s.length; i += maxChars - overlapChars) {
              rawUnits.push(s.slice(i, i + maxChars).trim());
            }
            current = '';
          }
        }
      }
      if (current) rawUnits.push(current);
    }
  }

  // Merge small adjacent units up to maxChars and add overlap
  const chunks: string[] = [];
  let buffer = '';

  for (const unit of rawUnits) {
    if (!buffer) {
      buffer = unit;
    } else if (buffer.length + 2 + unit.length <= maxChars) {
      buffer = `${buffer}\n${unit}`;
    } else {
      chunks.push(buffer);
      const overlap = buffer.slice(-overlapChars).trim();
      buffer = overlap && unit.length + overlap.length + 2 <= maxChars ? `${overlap}\n${unit}` : unit;
    }
  }
  if (buffer) chunks.push(buffer);

  return chunks;
}

/**
 * Contextual Retrieval Enrichment:
 * Prepends a concise structural context header to every chunk before embedding
 * so the vector & full-text index never lose document/trip/privacy context.
 */
export function chunkDocumentWithContext(doc: RagDocumentInput): RagChunk[] {
  const slices = splitTextStructureAware(doc.rawText);
  if (slices.length === 0) return [];

  const contextHeader = `[Trip: ${doc.tripName} | Destination: ${doc.destination} | Source: ${doc.sourceType.toUpperCase()} | Title: ${doc.title}]`;

  return slices.map((slice, idx) => {
    const enrichedContent = `${contextHeader}\n${slice}`;
    const id = `${doc.tripId}::${doc.sourceType}::${doc.sourceId}::${idx}`;
    return {
      id,
      tripId: doc.tripId,
      sourceType: doc.sourceType,
      sourceId: doc.sourceId,
      chunkIndex: idx,
      title: doc.title,
      content: enrichedContent,
      contentHash: sha256(enrichedContent),
      metadata: {
        ...(doc.metadata || {}),
        chunkIndex: idx,
        totalChunks: slices.length,
        sourceType: doc.sourceType,
        title: doc.title,
      },
      isPrivate: Boolean(doc.isPrivate),
      ownerMemberId: doc.isPrivate ? doc.ownerMemberId : undefined,
    };
  });
}

/**
 * Converts an entire Trip object into structured RagDocumentInputs ready for chunking & indexing.
 */
export function buildTripRagDocuments(trip: Trip): RagDocumentInput[] {
  const docs: RagDocumentInput[] = [];
  const memberName = (id?: string) => {
    if (!id) return 'Unknown';
    if (id === 'POT') return 'Trip Pot (Common Pool)';
    return trip.members.find((m) => m.id === id)?.name || id;
  };

  // 1. Trip Overview document
  docs.push({
    tripId: trip.id,
    tripName: trip.name,
    destination: trip.destination,
    sourceType: 'trip_overview',
    sourceId: 'overview',
    title: `${trip.name} Overview & Members`,
    rawText: [
      `Trip Name: ${trip.name}`,
      `Destination: ${trip.destination}`,
      `Dates: ${trip.startDate} to ${trip.endDate}`,
      `Currency: ${trip.currency || 'INR'}`,
      `Trip Manager / Finance Lead: ${memberName(trip.financeLeadId)}`,
      `Members (${trip.members.length}): ${trip.members.map((m) => `${m.name} (${m.role || 'member'})`).join(', ')}`,
    ].join('\n'),
    metadata: { startDate: trip.startDate, endDate: trip.endDate },
  });

  // 2. Expenses (with strict personal privacy tagging)
  for (const exp of trip.expenses || []) {
    const isPersonal = isExpensePersonal(exp);
    const payer = memberName(exp.paidBy);
    const splitText = isPersonal
      ? `100% Private Personal Expense for ${payer}`
      : (exp.splits || []).map((s) => `${memberName(s.memberId)}: ${trip.currency || 'INR'} ${s.amount}`).join(', ');

    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'expense',
      sourceId: exp.id,
      title: exp.title,
      rawText: [
        `Bill Title: ${exp.title}`,
        `Amount: ${trip.currency || 'INR'} ${exp.amount}`,
        `Category: ${exp.category}`,
        `Paid By: ${payer}`,
        `Date: ${exp.paidAt}`,
        `Split Type: ${isPersonal ? 'Personal Solo Spend' : exp.splitType}`,
        `Splits: ${splitText}`,
        exp.notes ? `Notes: ${exp.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      metadata: {
        amount: exp.amount,
        category: exp.category,
        paidBy: payer,
        paidAt: exp.paidAt,
      },
      isPrivate: isPersonal,
      ownerMemberId: isPersonal ? (exp.splits?.[0]?.memberId || exp.paidBy) : undefined,
    });
  }

  // 3. Transport Tickets (Train/Flight/Bus + PNR + Berths)
  for (const tk of trip.transportTickets || []) {
    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'ticket_pdf',
      sourceId: tk.id,
      title: tk.title,
      rawText: [
        `Ticket Title: ${tk.title}`,
        `Mode: ${tk.mode}`,
        `PNR / Booking Ref: ${tk.pnr || 'N/A'}`,
        `Departure: ${tk.departureStation} at ${tk.departureTime}`,
        `Arrival: ${tk.arrivalStation} at ${tk.arrivalTime || 'N/A'}`,
        `Seat / Coach / Berth Info: ${tk.seatsOrBerths || 'N/A'}`,
        tk.ticketPdfName ? `Attached PDF File: ${tk.ticketPdfName}` : '',
        tk.extractedText ? `\n--- EXTRACTED TICKET DOCUMENT CONTENT ---\n${tk.extractedText}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      metadata: { mode: tk.mode, pnr: tk.pnr },
    });
  }

  // 4. Hotel & Homestay Bookings
  for (const h of trip.hotelBookings || []) {
    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'hotel_voucher',
      sourceId: h.id,
      title: h.hotelName,
      rawText: [
        `Hotel / Stay: ${h.hotelName}`,
        `Location: ${h.location || 'N/A'}`,
        `Check-in: ${h.checkInDate} at ${h.checkInTime || 'standard'}`,
        `Check-out: ${h.checkOutDate} at ${h.checkOutTime || 'standard'}`,
        `Room Type: ${h.roomType || 'N/A'}`,
        `Room Numbers: ${h.roomNumbers || 'N/A'}`,
        `Booking Reference: ${h.bookingReference || 'N/A'}`,
        `Reception Phone: ${h.contactPhone || 'N/A'}`,
        h.voucherPdfName ? `Voucher File: ${h.voucherPdfName}` : '',
        h.notes ? `Notes: ${h.notes}` : '',
        h.extractedText ? `\n--- EXTRACTED HOTEL VOUCHER CONTENT ---\n${h.extractedText}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      metadata: { location: h.location, bookingReference: h.bookingReference },
    });
  }

  // 5. Cab Logistics
  if (trip.cabLogistics) {
    const cab = trip.cabLogistics;
    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'cab',
      sourceId: 'cab-primary',
      title: `Cab: ${cab.vehicleModel || 'Trip Vehicle'}`,
      rawText: [
        `Driver Name: ${cab.driverName}`,
        `Driver Phone: ${cab.driverPhone}`,
        `Vehicle: ${cab.vehicleModel} (${cab.plateNumber || 'N/A'})`,
        `Pickup Location: ${cab.pickupLocation}`,
        `Pickup Time: ${cab.pickupTime}`,
        cab.notes ? `Notes: ${cab.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // 6. Daily Itinerary
  for (const day of trip.itineraryDays || []) {
    const activitiesText = (day.activities || [])
      .map((a) => `- ${a.time}: ${a.title} at ${a.location}${a.notes ? ` (${a.notes})` : ''}`)
      .join('\n');
    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'itinerary',
      sourceId: `day-${day.dayNumber}`,
      title: `Day ${day.dayNumber}: ${day.title}`,
      rawText: [
        `Day ${day.dayNumber}: ${day.title} (${day.date || ''})`,
        activitiesText || 'No activities listed yet.',
      ].join('\n'),
      metadata: { dayNumber: day.dayNumber, date: day.date },
    });
  }

  // 7. Past Trip FAQs (memory of verified answers)
  for (const faq of (trip.faqs || []).slice(0, 15)) {
    docs.push({
      tripId: trip.id,
      tripName: trip.name,
      destination: trip.destination,
      sourceType: 'faq',
      sourceId: faq.id,
      title: faq.question,
      rawText: `Q: ${faq.question}\nA: ${faq.answer}`,
    });
  }

  return docs;
}
