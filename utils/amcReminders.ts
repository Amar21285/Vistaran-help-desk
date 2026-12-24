import { AmcCategory, AmcWarrantyReminder, AppNotification } from '../types';

export type AmcHealthStatus = 'expired' | 'critical' | 'warning' | 'healthy';

export const AMC_CATEGORIES: {
    value: AmcCategory;
    shortLabel: string;
    icon: string;
    color: string;
    bg: string;
    ring: string;
}[] = [
    {
        value: AmcCategory.CCTV_AMC,
        shortLabel: 'CCTV AMC',
        icon: 'fas fa-video',
        color: 'text-blue-600 dark:text-blue-400',
        bg: 'bg-blue-50 dark:bg-blue-900/30',
        ring: 'border-blue-200 dark:border-blue-800',
    },
    {
        value: AmcCategory.COMPUTER_WARRANTY,
        shortLabel: 'Computer',
        icon: 'fas fa-desktop',
        color: 'text-indigo-600 dark:text-indigo-400',
        bg: 'bg-indigo-50 dark:bg-indigo-900/30',
        ring: 'border-indigo-200 dark:border-indigo-800',
    },
    {
        value: AmcCategory.PRINTER_WARRANTY,
        shortLabel: 'Printer',
        icon: 'fas fa-print',
        color: 'text-teal-600 dark:text-teal-400',
        bg: 'bg-teal-50 dark:bg-teal-900/30',
        ring: 'border-teal-200 dark:border-teal-800',
    },
    {
        value: AmcCategory.SERVER_WARRANTY,
        shortLabel: 'Server',
        icon: 'fas fa-server',
        color: 'text-purple-600 dark:text-purple-400',
        bg: 'bg-purple-50 dark:bg-purple-900/30',
        ring: 'border-purple-200 dark:border-purple-800',
    },
    {
        value: AmcCategory.ANTIVIRUS,
        shortLabel: 'Antivirus',
        icon: 'fas fa-shield-virus',
        color: 'text-emerald-600 dark:text-emerald-400',
        bg: 'bg-emerald-50 dark:bg-emerald-900/30',
        ring: 'border-emerald-200 dark:border-emerald-800',
    },
    {
        value: AmcCategory.DOMAIN_SSL,
        shortLabel: 'Domain & SSL',
        icon: 'fas fa-globe',
        color: 'text-amber-600 dark:text-amber-400',
        bg: 'bg-amber-50 dark:bg-amber-900/30',
        ring: 'border-amber-200 dark:border-amber-800',
    },
];

export const getAmcCategoryMeta = (category: AmcCategory | string) =>
    AMC_CATEGORIES.find(c => c.value === category) || {
        value: category as AmcCategory,
        shortLabel: category || 'Custom',
        icon: 'fas fa-tag',
        color: 'text-slate-600 dark:text-slate-300',
        bg: 'bg-slate-100 dark:bg-slate-700/60',
        ring: 'border-slate-200 dark:border-slate-600',
    };

/**
 * Returns integer days from today (local midnight) to expiryDate.
 * Negative values mean already expired.
 */
export const getDaysUntilExpiry = (expiryDate: string): number => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(`${expiryDate.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(target.getTime())) return 9999;
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

export const getAmcStatus = (reminder: AmcWarrantyReminder): AmcHealthStatus => {
    const days = getDaysUntilExpiry(reminder.expiryDate);
    if (days < 0) return 'expired';
    if (days <= 7) return 'critical';
    if (days <= (reminder.remindDaysBefore || 30)) return 'warning';
    return 'healthy';
};

export const buildAmcReminderMessage = (reminder: AmcWarrantyReminder): string => {
    const days = getDaysUntilExpiry(reminder.expiryDate);
    const statusText =
        days < 0
            ? `EXPIRED (${Math.abs(days)} days ago)`
            : days === 0
              ? 'EXPIRES TODAY'
              : `Expiring in ${days} days`;

    return [
        `*Vistaran IT Help Desk - AMC / Warranty Reminder*`,
        `Category: ${reminder.category}`,
        `Item: ${reminder.title}`,
        reminder.referenceId ? `Ref / Serial / Domain: ${reminder.referenceId}` : '',
        reminder.branch ? `Branch: ${reminder.branch}` : '',
        `Expiry Date: ${reminder.expiryDate} (${statusText})`,
        reminder.vendorName ? `Vendor: ${reminder.vendorName}` : '',
        reminder.cost ? `Est. Renewal Cost: Rs.${reminder.cost.toLocaleString('en-IN')}` : '',
        reminder.notes ? `Notes: ${reminder.notes}` : '',
    ]
        .filter(Boolean)
        .join('\n');
};

/**
 * Generates deduplicated AppNotification entries for Admin whenever an item is
 * expired or within its `remindDaysBefore` window.
 * Keyed by `amc-${id}-${expiryDate}-${bucket}` so the bell never spams duplicates.
 */
export const buildAdminExpiryNotifications = (
    reminders: AmcWarrantyReminder[],
    existingNotifications: AppNotification[],
    forceFresh = false
): AppNotification[] => {
    const existingIds = new Set(existingNotifications.map(n => n.id));
    const created: AppNotification[] = [];

    for (const item of reminders) {
        const days = getDaysUntilExpiry(item.expiryDate);
        const windowDays = item.remindDaysBefore || 30;
        if (days > windowDays) continue;

        let bucket: string;
        let titlePrefix: string;
        let detail: string;

        if (days < 0) {
            bucket = 'expired';
            titlePrefix = 'EXPIRED';
            detail = `${item.title} expired ${Math.abs(days)} day(s) ago (${item.expiryDate}).`;
        } else if (days === 0) {
            bucket = 'd0';
            titlePrefix = 'EXPIRES TODAY';
            detail = `${item.title} expires today (${item.expiryDate}). Renew immediately!`;
        } else if (days <= 7) {
            bucket = 'd7';
            titlePrefix = `Expires in ${days}d`;
            detail = `${item.title} will expire in ${days} day(s) on ${item.expiryDate}.`;
        } else {
            bucket = `d${windowDays}`;
            titlePrefix = `Renewal Due (${days}d)`;
            detail = `${item.title} (${item.category}) expires on ${item.expiryDate}.`;
        }

        const notifId = forceFresh
            ? `amc-manual-${item.id}-${Date.now()}`
            : `amc-${item.id}-${item.expiryDate}-${bucket}`;

        if (!forceFresh && existingIds.has(notifId)) continue;

        created.push({
            id: notifId,
            title: `${titlePrefix}: ${item.category}`,
            message: `${detail}${item.branch ? ` [${item.branch}]` : ''}`,
            timestamp: new Date().toISOString(),
            isRead: false,
            type: 'alert',
        });
    }

    return created;
};
