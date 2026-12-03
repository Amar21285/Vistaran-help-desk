import React, { useMemo, useRef, useState } from 'react';
import { AttendanceRecord, AttendanceStatus, User } from '../../types';
import {
    combineDateAndTimeISO,
    downloadSampleWorkbook,
    getCellValue,
    normalizeAttendanceStatus,
    parseExcelDate,
    parseSpreadsheetFile
} from '../../utils/excelImport';

interface AttendanceImportModalProps {
    onClose: () => void;
    users: User[];
    attendance: AttendanceRecord[];
    onApplyImport: (recordsToUpsert: AttendanceRecord[], mode: 'all' | 'new_only') => void;
    defaultMonth: number;
    defaultYear: number;
}

type TallyStatus = 'MATCH' | 'MISMATCH' | 'NEW' | 'UNMATCHED_STAFF';

interface ParsedTallyRow {
    key: string;
    rawStaff: string;
    matchedUser?: User;
    date: string;
    excelStatus: AttendanceStatus;
    inTime?: string;
    outTime?: string;
    notes?: string;
    existingRecord?: AttendanceRecord;
    tallyStatus: TallyStatus;
}

const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

const AttendanceImportModal: React.FC<AttendanceImportModalProps> = ({
    onClose,
    users,
    attendance,
    onApplyImport,
    defaultMonth,
    defaultYear
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [matrixMonth, setMatrixMonth] = useState<number>(defaultMonth);
    const [matrixYear, setMatrixYear] = useState<number>(defaultYear);
    const [fileName, setFileName] = useState<string>('');
    const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
    const [detectedFormat, setDetectedFormat] = useState<'daily' | 'matrix' | null>(null);
    const [filterTab, setFilterTab] = useState<'ALL' | TallyStatus>('ALL');

    const findMatchingUser = (rawNameOrId: string, rawEmail = '', rawEmpId = ''): User | undefined => {
        const cleanName = rawNameOrId.trim().toLowerCase();
        const cleanEmail = rawEmail.trim().toLowerCase();
        const cleanEmpId = rawEmpId.trim().toLowerCase();

        return users.find(u =>
            (cleanEmpId && u.employeeId?.trim().toLowerCase() === cleanEmpId) ||
            (cleanEmail && u.email?.trim().toLowerCase() === cleanEmail) ||
            (cleanName && (
                u.id.toLowerCase() === cleanName ||
                u.employeeId?.trim().toLowerCase() === cleanName ||
                u.email?.trim().toLowerCase() === cleanName ||
                u.name.trim().toLowerCase() === cleanName
            ))
        );
    };

    const tallyRows: ParsedTallyRow[] = useMemo(() => {
        if (rawRows.length === 0) return [];

        const results: ParsedTallyRow[] = [];
        const firstRowKeys = Object.keys(rawRows[0] || {});
        const dayColumns = firstRowKeys.filter(k => /^\d{1,2}$/.test(k.trim()) && Number(k.trim()) >= 1 && Number(k.trim()) <= 31);
        const isMatrix = dayColumns.length >= 5;

        if (isMatrix) {
            rawRows.forEach((row, rIdx) => {
                const staffName = getCellValue(row, ['Employee Name', 'Employee', 'Staff Name', 'Staff', 'Name', 'User Name']);
                const empId = getCellValue(row, ['Employee ID', 'Emp ID', 'ID', 'Code']);
                const email = getCellValue(row, ['Email']);
                if (!staffName && !empId && !email) return;

                const matchedUser = findMatchingUser(staffName, email, empId);

                dayColumns.forEach(dayCol => {
                    const dayNum = parseInt(dayCol.trim(), 10);
                    const daysInMonth = new Date(matrixYear, matrixMonth + 1, 0).getDate();
                    if (dayNum > daysInMonth) return;

                    const status = normalizeAttendanceStatus(row[dayCol]);
                    if (!status) return;

                    const dateStr = `${matrixYear}-${String(matrixMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                    const existingRecord = matchedUser
                        ? attendance.find(a => a.userId === matchedUser.id && a.date === dateStr)
                        : undefined;

                    let tallyStatus: TallyStatus = 'NEW';
                    if (!matchedUser) tallyStatus = 'UNMATCHED_STAFF';
                    else if (!existingRecord) tallyStatus = 'NEW';
                    else if (existingRecord.status === status) tallyStatus = 'MATCH';
                    else tallyStatus = 'MISMATCH';

                    results.push({
                        key: `${rIdx}-${dayNum}`,
                        rawStaff: staffName || empId || email,
                        matchedUser,
                        date: dateStr,
                        excelStatus: status,
                        notes: 'Excel Matrix Import',
                        existingRecord,
                        tallyStatus
                    });
                });
            });
            return results;
        }

        // Daily Log Format
        rawRows.forEach((row, rIdx) => {
            const staffName = getCellValue(row, ['Employee Name', 'Employee', 'Staff Name', 'Staff', 'Name', 'User Name']);
            const empId = getCellValue(row, ['Employee ID', 'Emp ID', 'User ID', 'ID']);
            const email = getCellValue(row, ['Email', 'Staff Email']);
            if (!staffName && !empId && !email) return;

            const rawDate = Object.entries(row).find(([k]) =>
                ['date', 'attendancedate', 'punchdate', 'day'].includes(k.toLowerCase().replace(/[^a-z0-9]/g, ''))
            )?.[1];
            const dateStr = parseExcelDate(rawDate);
            if (!dateStr) return;

            const rawStatus = getCellValue(row, ['Status', 'Attendance', 'Attendance Status', 'Mark']);
            const status = normalizeAttendanceStatus(rawStatus) || AttendanceStatus.PRESENT;

            const rawIn = Object.entries(row).find(([k]) =>
                ['intime', 'checkin', 'in', 'punchin', 'arrival'].includes(k.toLowerCase().replace(/[^a-z0-9]/g, ''))
            )?.[1];
            const rawOut = Object.entries(row).find(([k]) =>
                ['outtime', 'checkout', 'out', 'punchout', 'departure'].includes(k.toLowerCase().replace(/[^a-z0-9]/g, ''))
            )?.[1];
            const notes = getCellValue(row, ['Notes', 'Remarks', 'Note', 'Reason']);

            const matchedUser = findMatchingUser(staffName, email, empId);
            const existingRecord = matchedUser
                ? attendance.find(a => a.userId === matchedUser.id && a.date === dateStr)
                : undefined;

            let tallyStatus: TallyStatus = 'NEW';
            if (!matchedUser) tallyStatus = 'UNMATCHED_STAFF';
            else if (!existingRecord) tallyStatus = 'NEW';
            else if (existingRecord.status === status) tallyStatus = 'MATCH';
            else tallyStatus = 'MISMATCH';

            results.push({
                key: `${rIdx}-${dateStr}`,
                rawStaff: staffName || empId || email,
                matchedUser,
                date: dateStr,
                excelStatus: status,
                inTime: rawIn ? String(rawIn) : undefined,
                outTime: rawOut ? String(rawOut) : undefined,
                notes: notes || 'Excel Sheet Import',
                existingRecord,
                tallyStatus
            });
        });

        return results;
    }, [rawRows, users, attendance, matrixMonth, matrixYear]);

    const summary = useMemo(() => {
        return {
            total: tallyRows.length,
            match: tallyRows.filter(r => r.tallyStatus === 'MATCH').length,
            mismatch: tallyRows.filter(r => r.tallyStatus === 'MISMATCH').length,
            newCount: tallyRows.filter(r => r.tallyStatus === 'NEW').length,
            unmatched: tallyRows.filter(r => r.tallyStatus === 'UNMATCHED_STAFF').length,
        };
    }, [tallyRows]);

    const visibleRows = useMemo(() => {
        if (filterTab === 'ALL') return tallyRows;
        return tallyRows.filter(r => r.tallyStatus === filterTab);
    }, [tallyRows, filterTab]);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        try {
            const parsed = await parseSpreadsheetFile(file);
            if (parsed.length === 0) {
                alert('Uploaded sheet is empty.');
                return;
            }
            const firstKeys = Object.keys(parsed[0] || {});
            const hasMatrixDays = firstKeys.filter(k => /^\d{1,2}$/.test(k.trim())).length >= 5;
            setDetectedFormat(hasMatrixDays ? 'matrix' : 'daily');
            setFileName(file.name);
            setRawRows(parsed);
            setFilterTab('ALL');
        } catch (err) {
            console.error('Attendance Excel import failed:', err);
            alert('Unable to parse file. Please upload a valid .xlsx, .xls, or .csv sheet.');
        }
    };

    const handleDownloadSample = () => {
        const today = new Date().toISOString().split('T')[0];
        const sampleStaff = users.filter(u => u.role !== 'User').slice(0, 4);
        const rows = (sampleStaff.length > 0 ? sampleStaff : [{ name: 'Amarjeet Yadav', email: '', employeeId: '' }]).map(s => ({
            'Employee Name': s.name,
            'Employee ID': s.employeeId || '',
            Date: today,
            Status: 'Present',
            'In Time': '09:30',
            'Out Time': '18:30',
            Notes: 'Office Duty'
        }));
        downloadSampleWorkbook('Vistaran_Attendance_Import_Sample.xlsx', 'Attendance', rows);
    };

    const handleExportTallyCSV = () => {
        if (tallyRows.length === 0) return;
        const headers = ['Employee (Excel)', 'Matched System Staff', 'Date', 'Excel Status', 'Website Status', 'Tally Result', 'Notes'];
        const rows = tallyRows.map(r => [
            r.rawStaff,
            r.matchedUser?.name || 'NOT FOUND',
            r.date,
            r.excelStatus,
            r.existingRecord?.status || 'NO ENTRY',
            r.tallyStatus,
            r.notes || ''
        ]);
        const csv = [headers.join(','), ...rows.map(row => row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `Attendance_Tally_Report_${new Date().toISOString().split('T')[0]}.csv`;
        link.click();
    };

    const buildRecordsForApply = (mode: 'all' | 'new_only'): AttendanceRecord[] => {
        const eligible = tallyRows.filter(r => {
            if (!r.matchedUser) return false;
            if (mode === 'new_only') return r.tallyStatus === 'NEW';
            return r.tallyStatus === 'NEW' || r.tallyStatus === 'MISMATCH';
        });

        return eligible.map((r, idx) => {
            const checkInISO = combineDateAndTimeISO(r.date, r.inTime, '09:30');
            const checkOutISO = r.outTime ? combineDateAndTimeISO(r.date, r.outTime, '18:30') : r.existingRecord?.checkOut;
            return {
                id: r.existingRecord?.id || `ATT-XLS-${Date.now()}-${idx}`,
                userId: r.matchedUser!.id,
                userName: r.matchedUser!.name,
                date: r.date,
                checkIn: r.existingRecord?.checkIn || checkInISO,
                checkOut: checkOutISO,
                status: r.excelStatus,
                photo: r.existingRecord?.photo,
                checkOutPhoto: r.existingRecord?.checkOutPhoto,
                location: r.existingRecord?.location,
                locationName: r.existingRecord?.locationName,
                lastUpdated: new Date().toISOString(),
                notes: r.notes || 'Excel Import & Tally'
            };
        });
    };

    const handleApply = (mode: 'all' | 'new_only') => {
        const records = buildRecordsForApply(mode);
        if (records.length === 0) {
            alert('No new or mismatched records to apply.');
            return;
        }
        onApplyImport(records, mode);
    };

    return (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex justify-center items-center z-[220] p-4 overflow-y-auto">
            <div className="bg-white dark:bg-slate-900 rounded-[40px] shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden border border-white/10 my-auto">
                <header className="p-6 md:p-8 border-b dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50/70 dark:bg-slate-950/50">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center text-xl shadow-lg shadow-emerald-600/20">
                            <i className="fas fa-file-excel"></i>
                        </div>
                        <div>
                            <h3 className="text-xl md:text-2xl font-black uppercase tracking-tighter text-slate-800 dark:text-white">
                                Excel Attendance Import & Tally
                            </h3>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                                Supports Daily Logs & Monthly Day-Matrix Sheets (.xlsx, .xls, .csv)
                            </p>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-rose-500 text-3xl leading-none">&times;</button>
                </header>

                <div className="p-6 md:p-8 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
                    {/* Upload & Month/Year Settings */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-slate-50 dark:bg-slate-800/50 p-5 rounded-3xl border dark:border-slate-700">
                        <div className="md:col-span-5">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest block mb-2">Upload Attendance Sheet</label>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".xlsx,.xls,.csv"
                                onChange={handleFileUpload}
                                className="hidden"
                            />
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3.5 px-5 rounded-2xl shadow-lg transition text-xs uppercase tracking-widest flex items-center justify-center gap-2"
                            >
                                <i className="fas fa-upload"></i>
                                {fileName ? `Loaded: ${fileName}` : 'Choose Excel / CSV File'}
                            </button>
                        </div>

                        <div className="md:col-span-2">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest block mb-2">Matrix Month</label>
                            <select
                                value={matrixMonth}
                                onChange={e => setMatrixMonth(parseInt(e.target.value, 10))}
                                className="w-full p-3.5 border-2 border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 font-bold text-xs outline-none"
                            >
                                {MONTHS.map((m, idx) => <option key={m} value={idx}>{m}</option>)}
                            </select>
                        </div>

                        <div className="md:col-span-2">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest block mb-2">Matrix Year</label>
                            <select
                                value={matrixYear}
                                onChange={e => setMatrixYear(parseInt(e.target.value, 10))}
                                className="w-full p-3.5 border-2 border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 font-bold text-xs outline-none"
                            >
                                {[2023, 2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                        </div>

                        <div className="md:col-span-3">
                            <button
                                type="button"
                                onClick={handleDownloadSample}
                                className="w-full bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 hover:border-primary text-slate-700 dark:text-slate-200 font-black py-3.5 px-4 rounded-2xl transition text-[10px] uppercase tracking-widest flex items-center justify-center gap-2"
                            >
                                <i className="fas fa-download text-primary"></i>
                                Sample Excel
                            </button>
                        </div>
                    </div>

                    {tallyRows.length > 0 ? (
                        <>
                            {/* Tally Summary Cards */}
                            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                                <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-center">
                                    <p className="text-2xl font-black text-slate-800 dark:text-white">{summary.total}</p>
                                    <p className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Total Rows ({detectedFormat})</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center">
                                    <p className="text-2xl font-black text-emerald-600">{summary.match}</p>
                                    <p className="text-[9px] font-black uppercase text-emerald-600 tracking-widest">Matched (Same)</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center">
                                    <p className="text-2xl font-black text-amber-600">{summary.mismatch}</p>
                                    <p className="text-[9px] font-black uppercase text-amber-600 tracking-widest">Mismatches</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-center">
                                    <p className="text-2xl font-black text-blue-600">{summary.newCount}</p>
                                    <p className="text-[9px] font-black uppercase text-blue-600 tracking-widest">New in Excel</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-center">
                                    <p className="text-2xl font-black text-rose-600">{summary.unmatched}</p>
                                    <p className="text-[9px] font-black uppercase text-rose-600 tracking-widest">Staff Not Found</p>
                                </div>
                            </div>

                            {/* Filter Pills & Tally Export */}
                            <div className="flex flex-wrap justify-between items-center gap-3">
                                <div className="flex flex-wrap gap-2">
                                    {[
                                        { id: 'ALL', label: `All (${summary.total})` },
                                        { id: 'MISMATCH', label: `Mismatches (${summary.mismatch})` },
                                        { id: 'NEW', label: `New (${summary.newCount})` },
                                        { id: 'MATCH', label: `Matched (${summary.match})` },
                                        { id: 'UNMATCHED_STAFF', label: `Unmatched (${summary.unmatched})` },
                                    ].map(tab => (
                                        <button
                                            key={tab.id}
                                            onClick={() => setFilterTab(tab.id as any)}
                                            className={`px-3.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition ${
                                                filterTab === tab.id
                                                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200'
                                            }`}
                                        >
                                            {tab.label}
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleExportTallyCSV}
                                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow"
                                >
                                    <i className="fas fa-file-csv"></i> Download Tally Report
                                </button>
                            </div>

                            {/* Preview Table */}
                            <div className="border dark:border-slate-800 rounded-3xl overflow-hidden max-h-[320px] overflow-y-auto">
                                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-950 sticky top-0">
                                        <tr>
                                            <th className="px-4 py-3 text-left text-[9px] font-black uppercase text-slate-400">Staff (Excel)</th>
                                            <th className="px-4 py-3 text-left text-[9px] font-black uppercase text-slate-400">System Match</th>
                                            <th className="px-4 py-3 text-left text-[9px] font-black uppercase text-slate-400">Date</th>
                                            <th className="px-4 py-3 text-center text-[9px] font-black uppercase text-slate-400">Excel Status</th>
                                            <th className="px-4 py-3 text-center text-[9px] font-black uppercase text-slate-400">Website Status</th>
                                            <th className="px-4 py-3 text-right text-[9px] font-black uppercase text-slate-400">Tally</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {visibleRows.slice(0, 250).map(r => (
                                            <tr key={r.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                <td className="px-4 py-2.5 font-bold text-slate-700 dark:text-slate-200">{r.rawStaff}</td>
                                                <td className="px-4 py-2.5 font-semibold text-slate-500">
                                                    {r.matchedUser ? r.matchedUser.name : <span className="text-rose-500 font-black">Not Found</span>}
                                                </td>
                                                <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{r.date}</td>
                                                <td className="px-4 py-2.5 text-center font-black">{r.excelStatus}</td>
                                                <td className="px-4 py-2.5 text-center text-slate-500">{r.existingRecord?.status || '—'}</td>
                                                <td className="px-4 py-2.5 text-right">
                                                    <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase ${
                                                        r.tallyStatus === 'MATCH' ? 'bg-emerald-100 text-emerald-700' :
                                                        r.tallyStatus === 'MISMATCH' ? 'bg-amber-100 text-amber-700' :
                                                        r.tallyStatus === 'NEW' ? 'bg-blue-100 text-blue-700' :
                                                        'bg-rose-100 text-rose-700'
                                                    }`}>
                                                        {r.tallyStatus.replace('_', ' ')}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    ) : (
                        <div className="p-10 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-3xl space-y-2">
                            <i className="fas fa-file-spreadsheet text-4xl text-slate-300"></i>
                            <p className="text-sm font-black text-slate-600 dark:text-slate-300 uppercase">Select an Excel or CSV file to start Tally</p>
                            <p className="text-xs text-slate-400">
                                Columns: <span className="font-mono">Employee Name, Date, Status (P/A/L/OL/H), In Time, Out Time</span> — OR upload your exported Monthly Matrix sheet.
                            </p>
                        </div>
                    )}
                </div>

                <footer className="p-6 border-t dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/70 dark:bg-slate-950/50">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-6 py-3 rounded-2xl text-slate-500 font-black uppercase text-[10px] tracking-widest hover:bg-slate-200/50 transition"
                    >
                        Close
                    </button>
                    {tallyRows.length > 0 && (
                        <div className="flex flex-wrap gap-3">
                            <button
                                type="button"
                                onClick={() => handleApply('new_only')}
                                disabled={summary.newCount === 0}
                                className="px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black uppercase text-[10px] tracking-widest shadow-lg disabled:opacity-40 transition"
                            >
                                Import New Only ({summary.newCount})
                            </button>
                            <button
                                type="button"
                                onClick={() => handleApply('all')}
                                disabled={summary.newCount + summary.mismatch === 0}
                                className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black uppercase text-[10px] tracking-widest shadow-lg disabled:opacity-40 transition"
                            >
                                Sync New & Update Mismatches ({summary.newCount + summary.mismatch})
                            </button>
                        </div>
                    )}
                </footer>
            </div>
        </div>
    );
};

export default AttendanceImportModal;
