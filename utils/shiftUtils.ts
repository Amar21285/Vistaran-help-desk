import { AttendanceStatus, User } from '../types';

export const DEFAULT_SHIFT_START = '09:30';
export const DEFAULT_SHIFT_END = '18:30';
export const DEFAULT_SHIFT_HOURS = 9;
export const DEFAULT_GRACE_MINUTES = 15;

const parseTimeToMinutes = (hhmm?: string): number | null => {
    if (!hhmm || !hhmm.includes(':')) return null;
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
};

/**
 * Automatically determines whether a check-in is on-time (Present / Full Time)
 * or Late based on the user's configured shiftStart + graceMinutes.
 */
export const evaluateCheckInStatus = (
    user: Partial<User> | undefined,
    checkInIso: string
): { status: AttendanceStatus; lateMinutes: number; note: string } => {
    const startStr = user?.shiftStart || DEFAULT_SHIFT_START;
    const grace = typeof user?.graceMinutes === 'number' ? user.graceMinutes : DEFAULT_GRACE_MINUTES;
    const shiftStartMin = parseTimeToMinutes(startStr);

    const dt = new Date(checkInIso);
    if (shiftStartMin === null || Number.isNaN(dt.getTime())) {
        return { status: AttendanceStatus.PRESENT, lateMinutes: 0, note: 'On Time' };
    }

    const actualMin = dt.getHours() * 60 + dt.getMinutes();
    let diff = actualMin - shiftStartMin;

    // Handle night shift starting late (e.g. 21:00) with early morning punch-in (e.g. 00:15)
    if (diff < -720) diff += 1440;
    // Handle early punch-in before midnight for a 00:xx shift
    if (diff > 720) diff -= 1440;

    if (diff > grace) {
        return {
            status: AttendanceStatus.LATE,
            lateMinutes: diff,
            note: `Late by ${diff} min (Shift ${startStr})`,
        };
    }

    return {
        status: AttendanceStatus.PRESENT,
        lateMinutes: 0,
        note: `On Time / Full Time (Shift ${startStr})`,
    };
};

/**
 * Computes total worked hours and overtime/shortfall relative to user's shiftHours.
 * Handles overnight (Day/Night) shifts cleanly when checkOut < checkIn.
 */
export const calculateWorkedHours = (
    checkInIso: string | undefined,
    checkOutIso: string | undefined,
    shiftHours = DEFAULT_SHIFT_HOURS
): {
    workedHours: number;
    overtimeHours: number;
    shortfallHours: number;
    label: string;
} => {
    if (!checkInIso || !checkOutIso) {
        return { workedHours: 0, overtimeHours: 0, shortfallHours: 0, label: '—' };
    }
    const inMs = new Date(checkInIso).getTime();
    let outMs = new Date(checkOutIso).getTime();
    if (Number.isNaN(inMs) || Number.isNaN(outMs)) {
        return { workedHours: 0, overtimeHours: 0, shortfallHours: 0, label: '—' };
    }
    // Overnight / Day-Night shift rollover
    if (outMs < inMs) {
        outMs += 24 * 60 * 60 * 1000;
    }
    const worked = Math.max(0, (outMs - inMs) / (1000 * 60 * 60));
    const rounded = Math.round(worked * 100) / 100;
    const overtime = rounded > shiftHours + 0.08 ? Math.round((rounded - shiftHours) * 100) / 100 : 0;
    const shortfall = rounded < shiftHours - 0.08 ? Math.round((shiftHours - rounded) * 100) / 100 : 0;

    let label = `${rounded.toFixed(1)}h`;
    if (overtime > 0) label += ` (+${overtime.toFixed(1)}h OT)`;
    else if (shortfall > 0) label += ` (-${shortfall.toFixed(1)}h)`;
    else label += ` (Full Time)`;

    return { workedHours: rounded, overtimeHours: overtime, shortfallHours: shortfall, label };
};

export const formatShiftBadge = (user: Partial<User> | undefined): string => {
    const start = user?.shiftStart || DEFAULT_SHIFT_START;
    const end = user?.shiftEnd || DEFAULT_SHIFT_END;
    const hours = user?.shiftHours || DEFAULT_SHIFT_HOURS;
    const type = user?.shiftType ? ` · ${user.shiftType}` : '';
    return `${start}–${end} (${hours}h${type})`;
};
