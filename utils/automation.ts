import { AppNotification, MaintenanceFrequency, MaintenanceTask, Ticket, TicketStatus } from '../types';
import { getSlaDueDate } from './sla';

/**
 * Returns the number of calendar days from local today to `dateStr` (YYYY-MM-DD).
 */
export const getDaysUntilDate = (dateStr: string): number => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(target.getTime())) return 9999;
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

export const getNextMaintenanceDueDate = (fromDateStr: string, frequency: MaintenanceFrequency): string => {
    const base = new Date(`${fromDateStr.slice(0, 10)}T00:00:00`);
    const valid = Number.isNaN(base.getTime()) ? new Date() : base;
    const monthsToAdd =
        frequency === 'Monthly' ? 1 : frequency === 'Quarterly' ? 3 : frequency === 'Half-Yearly' ? 6 : 12;
    valid.setMonth(valid.getMonth() + monthsToAdd);
    return valid.toISOString().split('T')[0];
};

export const buildMaintenanceAdminNotifications = (
    tasks: MaintenanceTask[],
    existingNotifications: AppNotification[]
): AppNotification[] => {
    const existingIds = new Set(existingNotifications.map(n => n.id));
    const alerts: AppNotification[] = [];

    for (const task of tasks) {
        const days = getDaysUntilDate(task.nextDueDate);
        const windowDays = task.remindDaysBefore || 7;
        if (days > windowDays) continue;

        const bucket = days < 0 ? 'overdue' : days === 0 ? 'today' : `d${windowDays}`;
        const id = `pm-${task.id}-${task.nextDueDate}-${bucket}`;
        if (existingIds.has(id)) continue;

        const title =
            days < 0
                ? `Maintenance Overdue: ${task.assetType}`
                : days === 0
                  ? `Maintenance Due Today: ${task.assetType}`
                  : `Maintenance Upcoming (${days}d): ${task.assetType}`;

        const message =
            days < 0
                ? `${task.title} was due ${Math.abs(days)} day(s) ago (${task.nextDueDate}).${task.branch ? ` [${task.branch}]` : ''}`
                : `${task.title} (${task.frequency}) is scheduled for ${task.nextDueDate}.${task.branch ? ` [${task.branch}]` : ''}`;

        alerts.push({
            id,
            title,
            message,
            timestamp: new Date().toISOString(),
            isRead: false,
            type: 'alert',
        });
    }

    return alerts;
};

/**
 * Computes automatic SLA escalation updates for non-resolved tickets.
 * Level 1: breached 0–4h | Level 2: breached 4–12h | Level 3: breached 12h+
 */
export const computeAutoEscalations = (
    tickets: Ticket[],
    existingNotifications: AppNotification[]
): { updatedTickets: Ticket[]; changedCount: number; newAlerts: AppNotification[] } => {
    const now = Date.now();
    const existingIds = new Set(existingNotifications.map(n => n.id));
    let changedCount = 0;
    const newAlerts: AppNotification[] = [];

    const updatedTickets = tickets.map(ticket => {
        if (ticket.status === TicketStatus.RESOLVED) return ticket;

        const dueMs = new Date(getSlaDueDate(ticket)).getTime();
        if (Number.isNaN(dueMs) || now <= dueMs) return ticket;

        const overdueHours = (now - dueMs) / (1000 * 60 * 60);
        const targetLevel = overdueHours >= 12 ? 3 : overdueHours >= 4 ? 2 : 1;
        const currentLevel = ticket.escalationLevel || 0;

        if (targetLevel <= currentLevel) return ticket;

        changedCount++;
        const nowIso = new Date().toISOString();
        const alertId = `esc-${ticket.id}-L${targetLevel}`;

        if (!existingIds.has(alertId)) {
            newAlerts.push({
                id: alertId,
                title: `Auto-Escalated to L${targetLevel}: Ticket #${ticket.id}`,
                message: `SLA breached by ${Math.max(1, Math.round(overdueHours))} hr(s) in ${ticket.department}. Immediate action required.`,
                timestamp: nowIso,
                isRead: false,
                type: 'alert',
            });
        }

        const nextHistory = [
            ...(ticket.history || []),
            {
                id: `HIS-ESC-${ticket.id}-L${targetLevel}-${Date.now()}`,
                ticketId: ticket.id,
                timestamp: nowIso,
                userId: 'SYSTEM',
                change: `Auto-escalated to Level ${targetLevel} (SLA breached by ${Math.max(1, Math.round(overdueHours))} hr(s))`,
            },
        ];

        return {
            ...ticket,
            escalationLevel: targetLevel,
            history: nextHistory,
        };
    });

    return { updatedTickets, changedCount, newAlerts };
};
