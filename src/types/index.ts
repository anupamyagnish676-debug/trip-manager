export type Category =
  | 'stay'
  | 'food'
  | 'travel'
  | 'fuel'
  | 'activities'
  | 'drinks'
  | 'groceries'
  | 'misc';

export type MemberRole = 'finance_manager' | 'trip_manager' | 'member';

export type TripSpecialty =
  | 'transport'
  | 'stay'
  | 'food'
  | 'activities'
  | 'photos'
  | 'none';

export interface Member {
  id: string;
  name: string;
  loginId: string; // Manually assigned by Trip Manager
  password: string; // Manually assigned by Trip Manager
  role: MemberRole; // finance_manager | trip_manager | member
  email?: string;
  specialty?: TripSpecialty; // Member duty: transport, stay, food, activities, photos
  upiId?: string;
  phone?: string;
  avatarColor: string;
  isFinanceLead?: boolean;
  joinCode?: string;
  pin?: string;
  hasChangedPassword?: boolean;
}

export type SplitType = 'equal' | 'exact' | 'shares';

export interface ExpenseSplit {
  memberId: string;
  amount: number;
  share?: number;
  isPersonal?: boolean;
}

export interface Expense {
  id: string;
  tripId: string;
  title: string;
  amount: number;
  category: Category;
  paidBy: string; // 'POT' or memberId
  paidAt: string; // ISO date
  splitType: SplitType;
  splits: ExpenseSplit[];
  notes?: string;
  receiptUrl?: string; // AI scanned receipt
  claimable?: boolean; // Bill self-claim mode
  isPersonal?: boolean; // Personal spend (100% self - does not affect group debt)
}

export interface PaymentCapture {
  id: string;
  tripId: string;
  senderName: string;
  amount: number;
  utr?: string;
  timestamp: string;
  rawText?: string;
  matchedMemberId?: string;
  status: 'verified' | 'unassigned' | 'rejected';
  addedToPot: boolean;
  collectionRoundId?: string; // which round this belongs to
  paymentMode?: 'upi' | 'cash' | 'bank_transfer' | 'paypal' | 'venmo' | 'other';
  receiptNumber?: string;
  memberEmail?: string;
  notes?: string;
  verifiedBy?: string;
}

export interface SettlementTransfer {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
  status: 'pending' | 'settled';
  settledAt?: string;
  utr?: string;
}

export interface MemberBalance {
  member: Member;
  totalDirectPaid: number;
  totalDepositedToPot: number;
  totalDirectConsumption: number;
  totalPotConsumption: number;
  totalPersonalPaid: number;
  netBalance: number;
}

export interface CollectionRound {
  id: string;
  tripId: string;
  title: string;
  targetPerPerson: number;
  dueDate?: string;
  createdAt: string;
  qrNote?: string;
  customQrAmount?: number;
  memberStatus: Record<string, 'paid' | 'pending' | 'partial'>;
}

export interface TripPaymentMethods {
  upiId?: string; // India UPI
  paypalUrl?: string; // PayPal.me link
  venmoHandle?: string; // US Venmo
  bankDetails?: string; // IBAN, Swift, Account number & IFSC / Routing
  note?: string; // Payment instructions
  customQrImage?: string; // Uploaded QR image
}

export interface Trip {
  id: string;
  name: string;
  destination: string;
  currency?: string; // 'INR', 'USD', 'EUR', 'GBP', etc.
  startDate: string;
  endDate: string;
  financeLeadId: string;
  financeLeadCustomQrImage?: string;
  paymentMethods?: TripPaymentMethods;
  members: Member[];
  expenses: Expense[];
  payments: PaymentCapture[];
  settlements: SettlementTransfer[];
  collectionRounds?: CollectionRound[];
  inviteCode?: string; // e.g. TOKYO26
  createdAt?: string;

  // ── Trip Hub Modules (Additive & Optional) ──
  itineraryDays?: ItineraryDay[];
  transportTickets?: TransportTicket[];
  cabLogistics?: CabRentalLogistics;
  hotelBookings?: HotelBooking[];
  faqs?: TripFaqItem[];
  awards?: TripAward[];
  awardCategories?: string[];
}

// ── Trip Hub Module 1: Day-by-Day Itinerary ──
export interface ItineraryActivity {
  id: string;
  time: string; // e.g. "07:00 AM"
  title: string;
  location: string;
  notes?: string;
  status: 'upcoming' | 'in_progress' | 'completed';
  leadMemberId?: string;
}

export interface ItineraryDay {
  dayNumber: number;
  date: string; // e.g. "2026-11-25"
  title: string; // e.g. "Puri Beach & Jagannath Temple"
  activities: ItineraryActivity[];
}

// ── Trip Hub Module 2: Transport & Logistics ──
export interface TransportTicket {
  id: string;
  mode: 'train' | 'flight' | 'bus' | 'cab';
  title: string; // e.g. "12801 Purushottam Express"
  pnr?: string;
  departureStation: string;
  arrivalStation: string;
  departureTime: string;
  arrivalTime?: string;
  seatsOrBerths: string; // e.g. "Coach B3, Berths 21, 22, 23"
  liveStatusUrl?: string;
  ticketPdfUrl?: string; // Base64 data URL or external link for ticket PDF
  ticketPdfName?: string; // e.g. "Train_Ticket_Talcher.pdf"
  extractedText?: string; // Full extracted PDF text for Modern RAG search
}

export interface CabRentalLogistics {
  vehicleModel: string; // e.g. "Toyota Innova Crysta"
  plateNumber: string; // e.g. "OD 02 AB 1234"
  driverName: string;
  driverPhone: string;
  pickupLocation: string;
  pickupTime: string;
  notes?: string;
}

// ── Trip Hub Module 2b: Hotel Stays & Accommodation Bills ──
export interface HotelBooking {
  id: string;
  hotelName: string;
  location?: string;
  checkInDate: string; // e.g. "2026-11-25"
  checkOutDate: string; // e.g. "2026-11-27"
  checkInTime?: string; // e.g. "12:00 PM"
  checkOutTime?: string; // e.g. "11:00 AM"
  roomType?: string; // e.g. "2x Deluxe Mountain Cottages"
  roomNumbers?: string; // e.g. "Rooms 204, 205"
  bookingReference?: string; // Booking ID / Agoda / MMT / OYO
  totalAmount?: number; // Total hotel bill (INR)
  paidStatus?: 'fully_paid' | 'pay_at_hotel' | 'partially_paid';
  contactPhone?: string; // Reception or manager contact
  notes?: string; // e.g. "Complimentary breakfast included, ID proof required"
  voucherPdfUrl?: string; // Base64 data URL or external link for booking voucher / bill PDF/image
  voucherPdfName?: string; // e.g. "Deomali_Resort_Voucher.pdf"
  extractedText?: string; // Full extracted voucher text for Modern RAG search
}

// ── Trip Hub Module 2c: Anonymous Group AI FAQ & Knowledge Board ──
export interface TripFaqItem {
  id: string;
  question: string;
  answer: string;
  askedAt: string; // ISO date
  category?: 'stay' | 'expenses' | 'itinerary' | 'travel' | 'general';
}

// ── Trip Hub Module 3: Post-Trip Awards & Superlatives ──
export interface TripAward {
  id: string;
  title: string;
  icon: string;
  description: string;
  category?: string; // e.g. "Trip Superlatives", "Beach Games", "Card Games", etc.
  votes: Record<string, string>; // key: voterMemberId, value: candidateMemberId
}

export interface AppSession {
  memberId: string;
  tripId: string;
  role: MemberRole;
  isFirstLogin?: boolean;
}
