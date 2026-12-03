import { InventoryItem, InternetVendor, Invoice, Ticket } from '../types';

/**
 * Normalizes a phone/WhatsApp number to international digits (defaults 10-digit numbers to +91).
 */
export const normalizePhoneNumber = (rawPhone?: string): string => {
    if (!rawPhone) return '';
    const digits = rawPhone.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return `91${digits}`;
    if (digits.startsWith('0') && digits.length === 11) return `91${digits.slice(1)}`;
    return digits;
};

/**
 * Generates a free WhatsApp Click-to-Chat URL (wa.me) with pre-filled text.
 * If no phone is provided, opens WhatsApp contact picker with the message ready.
 */
export const getWhatsAppUrl = (phone: string | undefined, message: string): string => {
    const normalized = normalizePhoneNumber(phone);
    const encoded = encodeURIComponent(message);
    return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
};

/**
 * Generates a native device SMS intent URL (sms:) with pre-filled body.
 */
export const getSmsUrl = (phone: string | undefined, message: string): string => {
    const normalized = normalizePhoneNumber(phone);
    const encoded = encodeURIComponent(message);
    return normalized ? `sms:+${normalized}?body=${encoded}` : `sms:?body=${encoded}`;
};

export const buildTicketMessage = (
    ticket: Ticket,
    symptomName: string,
    techName?: string,
    reporterName?: string
): string => {
    return [
        `*Vistaran Help Desk - Ticket #${ticket.id}*`,
        `Issue: ${symptomName}`,
        `Status: ${ticket.status} | Priority: ${ticket.priority}`,
        reporterName ? `Reporter: ${reporterName} (${ticket.department})` : `Department: ${ticket.department}`,
        `Assigned Tech: ${techName || 'Unassigned'}`,
        `Details: ${ticket.description.slice(0, 180)}`,
        ticket.notes ? `Notes: ${ticket.notes}` : ''
    ]
        .filter(Boolean)
        .join('\n');
};

export const buildIspAlertMessage = (vendor: InternetVendor, statusLabel: string): string => {
    return [
        `*Vistaran Network ISP Alert (${statusLabel})*`,
        `ISP: ${vendor.name}`,
        `Plan: ${vendor.planName}`,
        `Customer ID: ${vendor.customerID || 'N/A'}`,
        `Amount: Rs.${vendor.amount.toLocaleString('en-IN')} (${vendor.billingCycle})`,
        `Expiry Date: ${vendor.expiryDate}`
    ].join('\n');
};

export const buildIspBatchAlertMessage = (vendors: InternetVendor[], heading: string): string => {
    const lines = vendors.slice(0, 12).map(
        (v, idx) => `${idx + 1}. ${v.name} | CID: ${v.customerID || 'N/A'} | Rs.${v.amount} | Exp: ${v.expiryDate}`
    );
    const extra = vendors.length > 12 ? `\n...and ${vendors.length - 12} more.` : '';
    return [`*${heading}*`, ...lines].join('\n') + extra;
};

export const buildInvoiceMessage = (
    invoice: Invoice,
    vendorName: string,
    grandTotal: number,
    companyName: string
): string => {
    return [
        `*${companyName} - Invoice #${invoice.id}*`,
        `Buyer / Entity: ${vendorName}`,
        `Date: ${new Date(invoice.dateIssued).toLocaleDateString('en-IN')}`,
        `Purpose: ${invoice.purpose || 'Material Issue'}`,
        `Items: ${invoice.items.length} | Total Amount: Rs.${grandTotal.toLocaleString('en-IN')}`,
        invoice.notes ? `Note: ${invoice.notes}` : ''
    ]
        .filter(Boolean)
        .join('\n');
};

export const buildSoldAssetMessage = (item: InventoryItem): string => {
    return [
        `*Vistaran Asset Sale Receipt*`,
        `Asset: ${item.brand || ''} ${item.name} (${item.category})`.trim(),
        `Tag ID: ${item.id}`,
        `Branch / Location: ${item.location || 'N/A'}`,
        `Sale Price: Rs.${Number(item.salePrice || 0).toLocaleString('en-IN')}`,
        item.saleDate ? `Sale Date: ${item.saleDate}` : '',
        item.soldTo ? `Buyer: ${item.soldTo}` : '',
        item.saleRemarks ? `Remarks: ${item.saleRemarks}` : ''
    ]
        .filter(Boolean)
        .join('\n');
};
